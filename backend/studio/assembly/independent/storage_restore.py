"""Explicit owner-maintenance entrypoint for returning sealed desktop stores.

This command only builds isolated candidates. It never stops services, publishes
directories, edits existing data, or deletes a source or recovery archive.
"""

import argparse
import importlib
import json
from contextlib import closing
from pathlib import Path
from uuid import UUID

from studio.assembly.independent.storage_export import OWNERS, models_for
from studio.runtime.database.migrations import apply, check
from studio.runtime.database.storage_bundle import checksum, private_json
from studio.runtime.database.storage_restore import (
    readonly,
    restore_files,
    restore_records,
    validate_source,
)
from studio.runtime.lifecycle.locking import service_lock

SERVICES = frozenset(
    {"visual", "video", "presentation", "thought", "galgame", "annotation", "assets", "rendering"}
)


def restore_models(service):
    from studio.apps.asset_library.migration_models import MIGRATION_MODELS
    from studio.apps.audio_annotation.storage.migration_records import AnnotationImportReceipt
    from studio.apps.presentation_workshop.storage.service_models import (
        PresentationMigrationReceipt,
    )
    from studio.apps.thought_workshop.storage.migration_receipts import ThoughtImportReceipt
    from studio.apps.video_editor.storage.service_models import VideoMigrationReceipt

    extra = {
        "assets": MIGRATION_MODELS,
        "annotation": (AnnotationImportReceipt,),
        "presentation": (PresentationMigrationReceipt,),
        "thought": (ThoughtImportReceipt,),
        "video": (VideoMigrationReceipt,),
    }
    # Files receive new inode/ctime metadata on restore. This owner-owned cache
    # is intentionally rebuilt by ContentFingerprints on first use.
    return tuple(
        model
        for model in (*models_for(service), *extra.get(service, ()))
        if model.__tablename__ != "asset_content_fingerprints"
    )


def restore(plan_path):
    if plan_path.is_symlink() or plan_path.stat().st_mode & 0o077:
        raise ValueError("restore_plan_must_be_private")
    plan = json.loads(plan_path.read_text())
    if plan["version"] != 1 or plan["policy"] != "current-with-archive":
        raise ValueError("restore_plan_version")
    identities = plan["owners"]
    for source, destination in identities.items():
        UUID(source)
        UUID(destination)
    with closing(readonly(plan["identity_database"])) as identity:
        known = {row[0] for row in identity.execute("SELECT id FROM users WHERE status='active'")}
    if not set(identities.values()) <= known:
        raise ValueError("restore_destination_owner_unknown")
    destination = Path(plan["destination"]).resolve()
    if destination.exists():
        raise ValueError("restore_destination_must_be_new")
    prefixes = [
        (row["origin"], row["published"]) for rows in plan["components"].values() for row in rows
    ]
    prefixes.extend((row["origin"], row["published"]) for row in plan.get("path_prefixes", []))
    prefixes.sort(key=lambda item: len(item[0]), reverse=True)
    registries = {}
    for service, sources in plan["components"].items():
        if service not in SERVICES or not sources:
            raise ValueError("restore_component_not_allowed")
        registry = importlib.import_module(
            "studio.apps." + OWNERS[service] + ".storage.migrations.registry"
        ).MIGRATIONS
        registries[service] = registry
        for source in sources:
            path = Path(source["database"]).resolve(strict=True)
            if destination == path.parent or destination.is_relative_to(path.parent):
                raise ValueError("restore_destination_inside_source")
            validate_source(path, source["sha256"], service, registry)
    destination.mkdir(parents=True, mode=0o700)
    receipt = {
        "version": 1,
        "plan_sha256": checksum(plan_path),
        "status": "building",
        "rebuild_caches": [
            cache
            for service, cache in (
                ("assets", "assets.asset_content_fingerprints"),
                ("rendering", "rendering.galgame-envelopes"),
            )
            if service in plan["components"]
        ],
        "components": {},
    }
    private_json(destination / "restore-receipt.json", receipt)
    for service, sources in plan["components"].items():
        root = destination / service
        root.mkdir(mode=0o700)
        with service_lock(root):
            database = root / "service.db"
            apply(database, service, registries[service])
            records = restore_records(
                database, sources, restore_models(service), identities, prefixes
            )
            files = restore_files(
                sources,
                root,
                identities,
                disposable_paths=("accounts/*/derived/galgame-envelopes/*",)
                if service == "rendering"
                else (),
            )
            check(database, service, registries[service])
            with closing(readonly(database)) as db:
                if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                    raise ValueError("restore_candidate_corrupt")
            for source in sources:
                if checksum(Path(source["database"])) != source["sha256"]:
                    raise ValueError("restore_source_changed_during_import")
            receipt["components"][service] = {
                "records": records,
                "files": files,
                "database_sha256": checksum(database),
            }
            private_json(destination / "restore-receipt.json", receipt)
            print(
                json.dumps({"service": service, "tables": len(records), "files": files}), flush=True
            )
    receipt["status"] = "awaiting-application-verification"
    private_json(destination / "restore-receipt.json", receipt)
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, required=True)
    options = parser.parse_args()
    restore(options.plan)


if __name__ == "__main__":
    main()
