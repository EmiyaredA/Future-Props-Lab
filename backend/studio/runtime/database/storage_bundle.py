"""Versioned offline dataset bundles, written by an explicitly selected data owner."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
from pathlib import Path


def checksum(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def private_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = path.with_name("." + path.name + ".incoming")
    with temporary.open("w") as stream:
        os.chmod(temporary, 0o600)
        json.dump(value, stream, ensure_ascii=False, sort_keys=True)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)


def safe_path(root: Path, relative: str) -> Path:
    value = Path(relative)
    if value.is_absolute() or ".." in value.parts:
        raise ValueError("storage_bundle_path_invalid")
    result = root / value
    if result.is_symlink() or not result.resolve().is_relative_to(root.resolve()):
        raise ValueError("storage_bundle_path_invalid")
    return result


def copy_original(source: Path, target: Path, expected=None) -> dict:
    if source.is_symlink() or not source.is_file():
        raise ValueError("storage_bundle_original_invalid")
    digest = expected["sha256"] if expected else checksum(source)
    if expected and source.stat().st_size != expected["bytes"]:
        raise ValueError("storage_bundle_original_size_changed")
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if target.exists():
        if target.is_symlink() or checksum(target) != digest:
            raise ValueError("storage_bundle_destination_conflict")
        return {"bytes": source.stat().st_size, "sha256": digest}
    temporary = target.with_name("." + target.name + ".incoming")
    temporary.unlink(missing_ok=True)
    clone = (
        os.uname().sysname == "Darwin"
        and subprocess.run(
            ["/bin/cp", "-c", str(source), str(temporary)], capture_output=True
        ).returncode
        == 0
    )
    if not clone:
        with source.open("rb") as incoming, temporary.open("wb") as outgoing:
            shutil.copyfileobj(incoming, outgoing, 1024 * 1024)
            outgoing.flush()
            os.fsync(outgoing.fileno())
    os.chmod(temporary, 0o600)
    if checksum(temporary) != digest:
        raise ValueError("storage_bundle_original_changed")
    os.replace(temporary, target)
    return {"bytes": target.stat().st_size, "sha256": digest}


def read_owned_rows(database: Path, models) -> dict[str, list[dict]]:
    """Table declarations come from this provider, never global ORM metadata."""
    tables = sorted({model.__tablename__ for model in models})
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        result = {}
        for name in tables:
            if not name.replace("_", "").isalnum():
                raise ValueError("storage_bundle_table_invalid")
            result[name] = [dict(row) for row in db.execute('SELECT * FROM "' + name + '"')]
    return result


def json_value(value):
    if isinstance(value, bytes):
        return {"$bytes": base64.b64encode(value).decode()}
    return value


def write_component(output: Path, name: str, state: Path, rows: dict, originals=None) -> dict:
    directory = output / name
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    datasets = {}
    for table, records in sorted(rows.items()):
        path = directory / (table + ".jsonl")
        with path.open("w") as stream:
            os.chmod(path, 0o600)
            for row in records:
                stream.write(
                    json.dumps(row, default=json_value, ensure_ascii=False, sort_keys=True) + "\n"
                )
        datasets[table] = {"count": len(records), "sha256": checksum(path)}
    files = {}
    if originals is None:
        originals = [path for path in state.rglob("*") if path.is_file()]
    for path in originals:
        relative = path.relative_to(state)
        if name == "local-downloads" and "uv-cache" in relative.parts:
            continue
        if path.name.startswith("service.db") or path.name.endswith((".lock", "-wal", "-shm")):
            continue
        if any(part in {"__pycache__", ".http-uploads", ".tmp"} for part in relative.parts):
            continue
        files[str(relative)] = copy_original(path, directory / "files" / relative)
    result = {"source_root": str(state.resolve()), "datasets": datasets, "files": files}
    private_json(directory / "manifest.json", result)
    return result


def foreign_closure(rows, selected, models):
    """Include only declared FK parents, including parents belonging to another caller service.

    The caller supplies its own explicit models; no global metadata discovery occurs.
    """
    tables = {model.__tablename__: model.__table__ for model in models}
    primary = {
        name: [column.name for column in table.primary_key] for name, table in tables.items()
    }
    seen = {
        name: {tuple(row.get(key) for key in primary[name]) for row in selected.get(name, [])}
        for name in tables
    }
    lookups = {}
    pending = [(name, row) for name, records in selected.items() for row in records]
    while pending:
        name, row = pending.pop()
        for constraint in tables[name].foreign_key_constraints:
            foreign = list(constraint.elements)
            target = foreign[0].column.table.name
            columns = tuple(item.column.name for item in foreign)
            values = tuple(row.get(item.parent.name) for item in foreign)
            if any(value is None for value in values):
                continue
            if target not in tables:
                raise ValueError("foreign_parent_not_owned:" + target)
            lookup = lookups.setdefault((target, columns), None)
            if lookup is None:
                lookup = {
                    tuple(parent.get(key) for key in columns): parent for parent in rows[target]
                }
                lookups[target, columns] = lookup
            parent = lookup.get(values)
            if parent is None:
                raise ValueError("source_foreign_parent_missing:" + name + ":" + target)
            identity = tuple(parent.get(key) for key in primary[target])
            if identity not in seen[target]:
                seen[target].add(identity)
                selected[target].append(parent)
                pending.append((target, parent))
    return selected
