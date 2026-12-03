"""Offline restoration mechanics supplied with an explicit owner's table registry.

Only a new, isolated destination is accepted. Source databases remain read-only;
publication is a separate deployment step after application-level verification.
"""

import json
import sqlite3
from contextlib import closing
from pathlib import Path

from studio.runtime.database.storage_bundle import checksum, copy_original, private_json

PROSE = frozenset(
    {
        "text",
        "content",
        "title",
        "description",
        "name",
        "prompt",
        "system_prompt",
        "error_message",
        "display_name",
        "original_filename",
    }
)


def translate(value, identities, prefixes):
    if isinstance(value, dict):
        return {
            identities.get(key, key): item
            if key in PROSE and isinstance(item, str)
            else translate(item, identities, prefixes)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [translate(item, identities, prefixes) for item in value]
    if not isinstance(value, str):
        return value
    if value in identities:
        return identities[value]
    if value.startswith(("{", "[")) and any(key in value for key in (*identities, *dict(prefixes))):
        try:
            parsed = json.loads(value)
        except ValueError:
            pass
        else:
            return json.dumps(translate(parsed, identities, prefixes), ensure_ascii=False)
    for source, destination in prefixes:
        if value == source or value.startswith(source + "/"):
            return "/".join(
                identities.get(part, part)
                for part in (destination + value[len(source) :]).split("/")
            )
    return value


def readonly(path):
    path = Path(path).resolve(strict=True)
    uri = path.as_uri() + "?mode=ro"
    if not Path(str(path) + "-wal").exists():
        uri += "&immutable=1"
    return sqlite3.connect(uri, uri=True)


def validate_source(path, expected_digest, service, migrations):
    if path.is_symlink() or checksum(path) != expected_digest:
        raise ValueError("restore_source_changed")
    with closing(readonly(path)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("restore_source_corrupt")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("restore_source_foreign_keys")
        expected = [(i, service, m.id, m.checksum) for i, m in enumerate(migrations)]
        if db.execute("SELECT * FROM _fpl_service_schema ORDER BY position").fetchall() != expected:
            raise ValueError("restore_source_schema_mismatch")


def restore_records(database, sources, models, identities, prefixes):
    """Merge sealed records in one transaction, retaining distinct account IDs.

    Priority selects current stores ahead of archived fallback stores. Within a
    priority, the latest persisted timestamp/revision wins; conflicting ties fail.
    Existing destinations are never a merge input implicitly.
    """
    declarations = {model.__tablename__: model.__table__ for model in models}
    result = {name: {"input": 0, "conflicts": 0, "kept": 0} for name in declarations}
    winners = {}
    with closing(sqlite3.connect(database)) as target:
        target.row_factory = sqlite3.Row
        target.execute("PRAGMA foreign_keys=ON")
        target.execute("BEGIN IMMEDIATE")
        target.execute("PRAGMA defer_foreign_keys=ON")
        try:
            for source in sources:
                with closing(readonly(source["database"])) as incoming:
                    incoming.row_factory = sqlite3.Row
                    for name, table in declarations.items():
                        columns = {c.name for c in table.columns}
                        primary = [c.name for c in table.primary_key]
                        if not primary:
                            raise ValueError("restore_primary_key_missing:" + name)
                        for original in incoming.execute('SELECT * FROM "' + name + '"'):
                            row = dict(original)
                            if row.keys() - columns:
                                raise ValueError("restore_unknown_columns:" + name)
                            for key in ("owner_user_id", "user_id"):
                                if row.get(key) and row[key] not in identities:
                                    raise ValueError("restore_owner_unmapped:" + name)
                            row = translate(row, identities, prefixes)
                            key = tuple(row[k] for k in primary)
                            rank = (
                                source["priority"],
                                str(row.get("updated_at") or row.get("created_at") or ""),
                                int(row.get("revision") or 0),
                            )
                            where = " AND ".join('"' + k + '" IS ?' for k in primary)
                            previous = target.execute(
                                'SELECT * FROM "' + name + '" WHERE ' + where, key
                            ).fetchone()
                            result[name]["input"] += 1
                            if previous is not None:
                                if any(
                                    previous[k] != row[k]
                                    for k in ("owner_user_id", "user_id")
                                    if k in row
                                ):
                                    raise ValueError("restore_owner_collision:" + name)
                                if all(previous[k] == v for k, v in row.items()):
                                    winners[name, key] = max(winners[name, key], rank)
                                    continue
                                old_rank = winners[name, key]
                                result[name]["conflicts"] += 1
                                if rank < old_rank:
                                    continue
                                if rank == old_rank:
                                    raise ValueError("restore_ambiguous_conflict:" + name)
                                names = [k for k in row if k not in primary]
                                target.execute(
                                    'UPDATE "'
                                    + name
                                    + '" SET '
                                    + ",".join('"' + k + '"=?' for k in names)
                                    + " WHERE "
                                    + where,
                                    [row[k] for k in names] + list(key),
                                )
                            else:
                                names = list(row)
                                target.execute(
                                    'INSERT INTO "'
                                    + name
                                    + '" ('
                                    + ",".join('"' + k + '"' for k in names)
                                    + ") VALUES ("
                                    + ",".join("?" for _ in names)
                                    + ")",
                                    list(row.values()),
                                )
                            winners[name, key] = rank
            if target.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("restore_incomplete_references")
            for name in declarations:
                result[name]["kept"] = target.execute(
                    'SELECT COUNT(*) FROM "' + name + '"'
                ).fetchone()[0]
            target.commit()
        except BaseException:
            target.rollback()
            raise
    return result


def restore_files(sources, destination, identities, *, disposable_paths=()):
    """Preserve every provider-owned original; differing bytes never overwrite."""
    inventory = {}
    for source in sources:
        root = Path(source["database"]).parent
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise ValueError("restore_symlink")
            if not path.is_file():
                continue
            relative = path.relative_to(root)
            if any(relative.match(pattern) for pattern in disposable_paths):
                continue
            if path.name.startswith("service.db") or path.name.endswith((".lock", "-wal", "-shm")):
                continue
            if any(
                p in {"__pycache__", ".http-uploads", ".tmp", ".imports"} for p in relative.parts
            ):
                continue
            relative = Path(*[identities.get(p, p) for p in relative.parts])
            output = destination / relative
            if not output.resolve().is_relative_to(destination.resolve()):
                raise ValueError("restore_file_escape")
            record = copy_original(path, output)
            inventory[str(relative)] = record
    private_json(destination / "restored-files.json", inventory)
    return len(inventory)
