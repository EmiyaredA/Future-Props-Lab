"""Complete a published application snapshot using the matching full asset snapshot.

Inputs and outputs are public versioned bundles. No destination or source DB is opened.
"""

import json
from pathlib import Path

from studio.runtime.database.storage_bundle import (
    checksum,
    copy_original,
    foreign_closure,
    private_json,
    safe_path,
)

from .storage_export import models_for, select_assets


def read(directory, name):
    manifest = json.loads((directory / name / "manifest.json").read_text())
    allowed = {model.__tablename__ for model in models_for(name)}
    records = {}
    for table, metadata in manifest["datasets"].items():
        if table not in allowed:
            raise ValueError("来源快照含未声明的数据集")
        source = directory / name / (table + ".jsonl")
        if checksum(source) != metadata["sha256"]:
            raise ValueError("来源快照摘要不一致")
        with source.open() as stream:
            records[table] = [json.loads(line) for line in stream]
        if len(records[table]) != metadata["count"]:
            raise ValueError("来源快照记录数不一致")
    return manifest, records


def complete(bundle, core_bundle, output):
    bundle, core_bundle, output = map(lambda p: Path(p).resolve(), [bundle, core_bundle, output])
    header = json.loads((bundle / "manifest.json").read_text())
    core = json.loads((core_bundle / "manifest.json").read_text())
    if (
        header.get("version") != 1
        or core.get("version") != 1
        or core.get("service") != "core"
        or header.get("source_id") != core.get("source_id")
    ):
        raise ValueError("来源快照归属不一致")
    service = header["service"]
    if service not in {"visual", "video", "presentation", "thought", "galgame", "annotation"}:
        raise ValueError("不是工坊快照")
    if output.exists() and any(output.iterdir()):
        raise ValueError("补全输出必须为空目录")
    if (
        output == bundle
        or output.is_relative_to(bundle)
        or output == core_bundle
        or output.is_relative_to(core_bundle)
    ):
        raise ValueError("输出不能覆盖来源快照")
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    full, full_rows = read(core_bundle, "assets")
    old, old_rows = read(bundle, "assets")
    selected = foreign_closure(
        full_rows, select_assets(full_rows, old_rows, service), models_for("assets")
    )
    result = {}
    for component in [service, "rendering"]:
        manifest = json.loads((bundle / component / "manifest.json").read_text())
        allowed = {model.__tablename__ for model in models_for(component)}
        for table, info in manifest["datasets"].items():
            if table not in allowed:
                raise ValueError("工坊快照含未声明的数据集")
            source = bundle / component / (table + ".jsonl")
            copy_original(
                source,
                output / component / source.name,
                {"bytes": source.stat().st_size, "sha256": info["sha256"]},
            )
        for relative, info in manifest["files"].items():
            copy_original(
                safe_path(bundle / component / "files", relative),
                safe_path(output / component / "files", relative),
                info,
            )
        result[component] = manifest
        private_json(output / component / "manifest.json", manifest)
    files = dict(old["files"])
    for row in selected["visual_assets"]:
        relative = full["originals_by_id"][row["id"]]
        files[relative] = full["files"][relative]
    for relative, info in files.items():
        copy_original(
            safe_path(core_bundle / "assets/files", relative),
            safe_path(output / "assets/files", relative),
            info,
        )
    datasets = {}
    for table, records in selected.items():
        path = output / "assets" / (table + ".jsonl")
        with path.open("w") as stream:
            path.chmod(0o600)
            for row in records:
                stream.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")
        datasets[table] = {"count": len(records), "sha256": checksum(path)}
    result["assets"] = {
        "source_root": full["source_root"],
        "datasets": datasets,
        "files": files,
        "originals_by_id": {
            row["id"]: full["originals_by_id"][row["id"]] for row in selected["visual_assets"]
        },
    }
    private_json(output / "assets/manifest.json", result["assets"])
    private_json(output / "manifest.json", {**header, "components": result})
    return {
        "completed": True,
        "service": service,
        "assets": len(selected["visual_assets"]),
        "previous_assets": len(old_rows["visual_assets"]),
    }
