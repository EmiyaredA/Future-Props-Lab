"""Source-owned maintenance CLI; never opens a destination database."""

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def private_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = path.with_name("." + path.name + ".incoming")
    with temporary.open("w") as stream:
        os.chmod(temporary, 0o600)
        json.dump(value, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def pause(record_file):
    import plistlib

    if record_file.exists():
        previous = json.loads(record_file.read_text())
        if not previous.get("restored"):
            acquire_lease(record_file)
            return {"paused": True, "was_running": previous.get("was_running", False)}
    state = ROOT / ".runtime/native-development/process.json"
    if not state.exists():
        private_json(record_file, {"was_running": False})
        acquire_lease(record_file)
        return {"paused": True, "was_running": False}
    current = json.loads(state.read_text())
    if not alive(current["pid"]):
        private_json(record_file, {"was_running": False})
        acquire_lease(record_file)
        return {"paused": True, "was_running": False}
    definition = ROOT / ".runtime/native-development/launcher.plist"
    metadata = plistlib.loads(definition.read_bytes()) if definition.exists() else {}
    if metadata and metadata.get("WorkingDirectory") != str(ROOT):
        raise ValueError("原生启动登记属于其他项目")
    label = metadata.get("Label")
    service = f"gui/{os.getuid()}/" + label if label else None
    loaded = (
        subprocess.run(["launchctl", "print", service], capture_output=True, text=True)
        if service
        else None
    )
    mode = (
        "launchctl"
        if loaded and loaded.returncode == 0 and ("pid = " + str(current["pid"])) in loaded.stdout
        else "process"
    )
    if mode == "launchctl" and ("pid = " + str(current["pid"])) not in loaded.stdout:
        raise ValueError("原生启动登记与当前服务 PID 不一致")
    if mode == "process":
        command = subprocess.check_output(
            ["ps", "-p", str(current["pid"]), "-o", "command="], text=True
        )
        cwd = subprocess.check_output(
            ["lsof", "-a", "-p", str(current["pid"]), "-d", "cwd", "-Fn"], text=True
        )
        if str(ROOT) not in cwd or not any(
            name in command
            for name in [
                "scripts.website.development",
                "scripts/website/development.py",
                "scripts.website.native_development",
            ]
        ):
            raise ValueError("拒绝停止无法验证归属的进程")
    record = {
        "was_running": True,
        "mode": mode,
        "definition": str(definition),
        "pid": current["pid"],
        "public": current.get("public", False),
        "public_management": current.get("public_management", False),
    }
    private_json(record_file, record)
    if mode == "launchctl":
        subprocess.run(["launchctl", "bootout", service], check=True, capture_output=True)
    else:
        os.kill(current["pid"], signal.SIGTERM)
    for _ in range(900):
        if not alive(current["pid"]):
            acquire_lease(record_file)
            return {"paused": True, "was_running": True}
        time.sleep(0.1)
    raise ValueError("旧站仍在优雅退出，未强制中断")


def resume(record_file):
    import plistlib
    import urllib.request

    record = json.loads(record_file.read_text())
    if record.get("restored"):
        return {"restored": True, "was_running": record.get("was_running", False)}
    release_lease(record_file)
    if not record.get("was_running"):
        return {"restored": True, "was_running": False}
    current_file = ROOT / ".runtime/native-development/process.json"
    already_running = False
    if current_file.exists():
        current = json.loads(current_file.read_text())
        if alive(current["pid"]):
            command = subprocess.check_output(
                ["ps", "-p", str(current["pid"]), "-o", "command="], text=True
            )
            cwd = subprocess.check_output(
                ["lsof", "-a", "-p", str(current["pid"]), "-d", "cwd", "-Fn"], text=True
            )
            if str(ROOT) not in cwd or "scripts.website.development" not in command:
                raise ValueError("当前来源进程归属无法验证")
            already_running = True
    if already_running:
        pass
    elif record["mode"] == "launchctl":
        definition = Path(record["definition"])
        metadata = plistlib.loads(definition.read_bytes())
        if metadata.get("WorkingDirectory") != str(ROOT):
            raise ValueError("恢复启动登记不匹配")
        subprocess.run(
            ["launchctl", "bootstrap", f"gui/{os.getuid()}", str(definition)],
            check=True,
            capture_output=True,
        )
    else:
        directory = ROOT / ".runtime/storage-source"
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        args = [sys.executable, "-m", "scripts.website.development"]
        if record.get("public"):
            args.append("--public")
        if record.get("public_management"):
            args.append("--public-management")
        with (directory / "restore.log").open("ab") as log:
            os.chmod(log.name, 0o600)
            subprocess.Popen(
                args,
                cwd=ROOT,
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=log,
                start_new_session=True,
            )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(900):
        try:
            with opener.open(
                urllib.request.Request(
                    "http://127.0.0.1:9001/health", headers={"Host": "127.0.0.1:3000"}
                ),
                timeout=1,
            ) as response:
                if response.status == 200:
                    record["restored"] = True
                    private_json(record_file, record)
                    return {"restored": True, "was_running": True}
        except OSError:
            pass
        time.sleep(0.1)
    raise ValueError("旧站恢复未通过就绪检查")


def lease(record_file):
    import fcntl

    directory = ROOT / ".runtime/native-development"
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / ".service.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        private_json(record_file.with_suffix(".lease"), {"pid": os.getpid()})
        while not record_file.with_suffix(".release").exists():
            time.sleep(0.2)
        record_file.with_suffix(".lease").unlink(missing_ok=True)


def acquire_lease(record_file):
    ready = record_file.with_suffix(".lease")
    if ready.exists() and alive(json.loads(ready.read_text())["pid"]):
        return
    record_file.with_suffix(".release").unlink(missing_ok=True)
    directory = ROOT / ".runtime/storage-source"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (directory / "lease.log").open("ab") as log:
        os.chmod(log.name, 0o600)
        child = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "scripts.storage_transfer",
                "lease",
                "--lifecycle-file",
                str(record_file),
            ],
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
            start_new_session=True,
        )
    for _ in range(100):
        if ready.exists() and alive(json.loads(ready.read_text())["pid"]):
            return
        if child.poll() is not None:
            break
        time.sleep(0.1)
    raise ValueError("来源维护锁未取得，未开始导出")


def release_lease(record_file):
    ready = record_file.with_suffix(".lease")
    private_json(record_file.with_suffix(".release"), {"release": True})
    for _ in range(100):
        if not ready.exists() or not alive(json.loads(ready.read_text())["pid"]):
            return
        time.sleep(0.1)
    raise ValueError("来源维护锁未释放")


def info(state, models):
    directories = [
        state / name
        for name in [
            "identity",
            "visual",
            "video",
            "presentation",
            "thought",
            "galgame",
            "annotation",
            "assets",
            "rendering",
            "models",
            "integrations",
        ]
    ]
    directories += [models / name for name in ["models", "downloads"]]
    count = size = 0
    for root in directories:
        if not root.is_dir():
            raise ValueError("来源目录缺失")
        for parent, dirs, names in os.walk(root, followlinks=False):
            dirs[:] = [
                name for name in dirs if name not in {"__pycache__", ".tmp", ".http-uploads"}
            ]
            for name in names:
                path = Path(parent) / name
                if path.is_symlink():
                    raise ValueError("来源包含未声明的符号链接")
                count += 1
                size += path.stat().st_size
    return {"bytes": size, "files": count, "source_roots": [str(path) for path in directories]}


def main():
    parser = argparse.ArgumentParser(description="FPL 独立数据迁移来源")
    parser.add_argument(
        "action",
        choices=["info", "pause", "resume", "export", "lease", "complete-bundle", "export-models"],
    )
    parser.add_argument("--state-root", type=Path)
    parser.add_argument("--bundle", type=Path)
    parser.add_argument("--core-bundle", type=Path)
    parser.add_argument("--models-root", type=Path)
    parser.add_argument("--lifecycle-file", type=Path)
    parser.add_argument("--service")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--config", type=Path)
    parser.add_argument("--transfer-key-file", type=Path)
    args = parser.parse_args()
    if args.action == "lease":
        lease(args.lifecycle_file)
        return
    if args.action in {"pause", "resume"}:
        if args.lifecycle_file is None:
            parser.error("需要明确的生命周期回执路径")
        result = (
            pause(args.lifecycle_file) if args.action == "pause" else resume(args.lifecycle_file)
        )
    elif args.action == "export-models":
        if not args.models_root or not args.output:
            parser.error("需要模型来源与输出目录")
        from .models import export as export_models

        result = export_models(args.models_root, args.output)
    elif args.action == "complete-bundle":
        if not all([args.bundle, args.core_bundle, args.output]):
            parser.error("需要工坊快照、完整素材快照和输出目录")
        from studio.assembly.independent.storage_completion import complete

        result = complete(args.bundle, args.core_bundle, args.output)
    elif args.action == "info":
        if args.state_root is None or args.models_root is None:
            parser.error("需要明确的状态与模型目录")
        from .models import validate_installed

        validate_installed(args.state_root, args.models_root)
        result = info(args.state_root, args.models_root)
    else:
        if any(
            value is None
            for value in [
                args.state_root,
                args.output,
                args.config,
                args.transfer_key_file,
                args.service,
            ]
        ):
            parser.error("需要完整的来源、输出、配置和传输密钥")
        if args.service == "core":
            if args.models_root is None:
                parser.error("Core 完整导出必须明确指定当前模型 Worker 的目录")
            from .models import validate_installed

            validate_installed(args.state_root, args.models_root)
        from studio.assembly.independent.storage_export import export

        result = export(
            args.state_root,
            args.service,
            args.output,
            args.config,
            args.transfer_key_file,
            args.models_root,
        )
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
