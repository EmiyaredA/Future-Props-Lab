"""Explicit offline export of independent FPL owners for the DSH migration protocol.

No target database is opened here. Source declarations are explicit per owner;
credentials are rewrapped with a one-migration destination transfer key.
"""

from __future__ import annotations

import argparse
import importlib
import json
import re
from contextlib import ExitStack
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from cryptography.fernet import Fernet

from studio.config import read_config
from studio.runtime.database.storage_bundle import (
    foreign_closure,
    private_json,
    read_owned_rows,
    write_component,
)
from studio.runtime.lifecycle.locking import service_lock
from studio.runtime.secrets import SecretCipher

OWNERS = {
    "visual": "visual_workshop",
    "video": "video_editor",
    "presentation": "presentation_workshop",
    "thought": "thought_workshop",
    "galgame": "galgame_workshop",
    "annotation": "audio_annotation",
    "assets": "asset_library",
    "rendering": "media_rendering",
    "models": "model_service",
    "integrations": "integrations",
}
IDS = re.compile(
    r"(?<![a-zA-Z0-9])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![a-zA-Z0-9])",
    re.I,
)


def models_for(service):
    if service == "identity":
        from studio.apps.identity.storage.models.accounts import User

        return (User,)
    if service == "video":
        from studio.apps.video_editor.storage.models import (
            VideoEditorAssetMetadata,
            VideoEditorOperationBatch,
            VideoEditorProject,
            VideoEditorTask,
            VideoEditorTimeline,
        )
        from studio.apps.video_editor.storage.service_models import (
            VideoAssetIntake,
            VideoImportBatch,
            VideoMediaDispatch,
            VideoMotionHandoff,
            VideoReferenceMutation,
            VideoRenderDispatch,
            VideoSegmentDelivery,
        )

        return (
            VideoEditorProject,
            VideoEditorTimeline,
            VideoEditorOperationBatch,
            VideoEditorAssetMetadata,
            VideoEditorTask,
            VideoReferenceMutation,
            VideoAssetIntake,
            VideoImportBatch,
            VideoMediaDispatch,
            VideoRenderDispatch,
            VideoSegmentDelivery,
            VideoMotionHandoff,
        )
    if service == "rendering":
        from studio.apps.media_rendering.storage.service_models import (
            GalgameExportJob,
            MotionRenderJob,
            RenderingHistoryManifest,
            RenderingMigrationReceipt,
            VideoExportJob,
            VideoMediaJob,
        )

        return (
            MotionRenderJob,
            VideoMediaJob,
            VideoExportJob,
            GalgameExportJob,
            RenderingHistoryManifest,
            RenderingMigrationReceipt,
        )
    module = importlib.import_module("studio.apps." + OWNERS[service] + ".storage.service_models")
    return module.MODELS


def uuid_tokens(value):
    """Jump between '-' in native string search instead of regex-scanning embedded media."""
    found = set()
    start = 0
    while True:
        hyphen = value.find("-", start)
        if hyphen < 0:
            return found
        candidate = value[max(0, hyphen - 8) : hyphen + 28]
        if len(candidate) == 36 and IDS.fullmatch(candidate):
            found.add(candidate)
            start = hyphen + 28
        else:
            start = hyphen + 1


def identifiers(rows):
    owners = {
        str(row[key])
        for records in rows.values()
        for row in records
        for key in ["owner_user_id", "user_id"]
        if row.get(key)
    }
    found = set()
    pending = [
        value
        for records in rows.values()
        for row in records
        for key, value in row.items()
        if key not in {"owner_user_id", "user_id"}
    ]
    while pending:
        value = pending.pop()
        if isinstance(value, dict):
            pending.extend(value.keys())
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, str):
            if value.startswith("data:") and ";base64," in value[:128]:
                continue
            if value.startswith(("{", "[")):
                try:
                    pending.append(json.loads(value))
                    continue
                except ValueError:
                    pass
            if value.count("-") >= 4:
                found.update(uuid_tokens(value))
    return found - owners


def select_assets(rows, business, service):
    known = identifiers(business)
    result = {name: [] for name in rows}
    candidates = []
    for name, records in rows.items():
        for row in records:
            if row.get("service_id") not in {None, service}:
                continue
            candidates.append((name, row, identifiers({name: [row]})))
    while candidates:
        remaining = []
        for name, row, refs in candidates:
            if name == "visual_assets":
                selected = row["id"] in known or any(
                    row.get(key) in known
                    for key in [
                        "project_id",
                        "galgame_project_id",
                        "video_editor_project_id",
                        "motion_compositor_project_id",
                    ]
                )
            elif name == "visual_asset_folders":
                selected = row["id"] in known or row.get("project_id") in known
            else:
                selected = bool(refs & known)
            if selected:
                result[name].append(row)
                known.update(refs)
            else:
                remaining.append((name, row, refs))
        if len(remaining) == len(candidates):
            break
        candidates = remaining
    return result


def asset_originals(state, rows):
    from types import SimpleNamespace

    from studio.apps.asset_library.storage.file_paths import AssetStorage
    from studio.config.settings import Settings

    storage = AssetStorage(Settings(fpl_database_path=str(state / "service.db")))
    result = []
    seen = set()
    for row in rows["visual_assets"]:
        path = storage.path_for(SimpleNamespace(**row))
        if path.is_file():
            result.append(path)
            seen.add(path)
        else:
            raise ValueError("storage_asset_original_missing")
    # Preserve deletion recovery bytes and other provider-owned retention states.
    keys = {row["storage_key"] for row in rows["visual_assets"]}
    for path in state.rglob("*"):
        if path.is_file() and path.name in keys and path not in seen:
            result.append(path)
    return result


def rewrap(rows, cipher, transfer):
    for records in rows.values():
        for row in records:
            for field, value in list(row.items()):
                if field.endswith("ciphertext") and value:
                    row[field] = transfer.encrypt(cipher.decrypt(value).encode()).decode()


def export(root, service, output, config, key_file, models_root=None):
    root, output = Path(root).resolve(), Path(output).resolve()
    if output.exists() and any(output.iterdir()):
        raise ValueError("导出目标非空，请使用新的导出目录")
    if root == output or output.is_relative_to(root):
        raise ValueError("导出不能放入源目录内部")
    if key_file.is_symlink() or key_file.stat().st_mode & 0o077:
        raise ValueError("迁移密钥文件必须仅当前用户可读")
    transfer = Fernet(key_file.read_bytes())
    cipher = SecretCipher(read_config(config)["fpl_secrets_key"])
    selected = (
        ["identity", "assets", "models", "integrations"]
        if service == "core"
        else [service, "assets", "rendering"]
    )
    output.mkdir(parents=True, mode=0o700, exist_ok=True)
    result = {}
    with ExitStack() as stack:
        for name in sorted(selected):
            stack.enter_context(service_lock(root / name))
        datasets = {
            name: read_owned_rows(root / name / "service.db", models_for(name)) for name in selected
        }
        active = {
            "queued",
            "pending",
            "running",
            "processing",
            "in_progress",
            "cancelling",
            "recoverable",
            "retrying",
        }
        for component_rows in datasets.values():
            for table, records in component_rows.items():
                if any(term in table for term in ["tasks", "jobs", "dispatch"]):
                    if any(row.get("status") in active for row in records):
                        raise ValueError("来源还有未完成任务：" + table)
        if service != "core":
            full_assets = datasets["assets"]
            datasets["assets"] = foreign_closure(
                full_assets,
                select_assets(full_assets, datasets[service], service),
                models_for("assets"),
            )
            refs = identifiers(datasets[service])
            datasets["rendering"] = {
                name: [row for row in records if identifiers({name: [row]}) & refs]
                for name, records in datasets["rendering"].items()
            }
        for name in selected:
            rows = datasets[name]
            rewrap(rows, cipher, transfer)
            files = None
            if name == "assets":
                files = None if service == "core" else asset_originals(root / name, rows)
            if name == "identity":
                from studio.config.settings import Settings

                profiles = Settings(fpl_database_path=str(root / name / "service.db")).profiles_path
                files = [
                    profiles / row["avatar_relative_path"]
                    for row in rows["users"]
                    if row.get("avatar_relative_path")
                ]
            if name == "rendering":
                refs = identifiers(rows)
                files = [
                    path
                    for path in (root / name).rglob("*")
                    if path.is_file()
                    and set(IDS.findall(str(path.relative_to(root / name)))) & refs
                ]
            result[name] = write_component(output, name, root / name, rows, files)
            if name == "assets":
                from types import SimpleNamespace

                from studio.apps.asset_library.storage.file_paths import AssetStorage
                from studio.config.settings import Settings

                storage = AssetStorage(Settings(fpl_database_path=str(root / name / "service.db")))
                result[name]["originals_by_id"] = {
                    row["id"]: str(
                        storage.path_for(SimpleNamespace(**row)).relative_to(root / name)
                    )
                    for row in rows["visual_assets"]
                }
                private_json(output / name / "manifest.json", result[name])
        if service == "core" and models_root is not None:
            for directory in ["models", "downloads"]:
                source = models_root / directory
                if source.exists():
                    result["local-" + directory] = write_component(
                        output, "local-" + directory, source, {}, None
                    )
    manifest = {
        "version": 1,
        "source_id": str(uuid5(NAMESPACE_URL, str(root))),
        "service": service,
        "components": result,
    }
    private_json(output / "manifest.json", manifest)
    return {
        "exported": True,
        "service": service,
        "datasets": sum(len(c["datasets"]) for c in result.values()),
        "files": sum(len(c["files"]) for c in result.values()),
        "bytes": sum(f["bytes"] for c in result.values() for f in c["files"].values()),
    }


def main():
    parser = argparse.ArgumentParser(description="FPL 到 DSH 的显式离线导出")
    parser.add_argument("--state-root", type=Path, required=True)
    parser.add_argument(
        "--service",
        choices=["core", "visual", "video", "presentation", "thought", "galgame", "annotation"],
        required=True,
    )
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--transfer-key-file", type=Path, required=True)
    parser.add_argument("--models-root", type=Path)
    args = parser.parse_args()
    result = export(
        args.state_root,
        args.service,
        args.output,
        args.config,
        args.transfer_key_file,
        args.models_root,
    )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
