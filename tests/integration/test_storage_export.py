import json
import sqlite3
from types import SimpleNamespace
from uuid import uuid4

from studio.assembly.independent.storage_export import identifiers, select_assets, uuid_tokens
from studio.runtime.database.storage_bundle import read_owned_rows, write_component


def test_structural_identifiers_skip_embedded_originals_and_find_history_references():
    owner, asset, project = [str(uuid4()) for _ in range(3)]
    text = json.dumps(
        {"nodes": [{"asset_id": asset}], "thumbnail": "data:image/png;base64," + "A" * 1024**2}
    )
    rows = {"projects": [{"id": project, "owner_user_id": owner, "data": text}]}
    assert identifiers(rows) == {project, asset}
    assert uuid_tokens("image/" + asset + "/content") == {asset}


def test_asset_closure_keeps_parents_and_scopes_reference_records():
    owner, asset, project, parent, folder, reference = [str(uuid4()) for _ in range(6)]
    rows = {
        "visual_assets": [
            {"id": asset, "owner_user_id": owner, "project_id": project, "folder_id": folder}
        ],
        "visual_asset_folders": [
            {"id": parent, "parent_id": None},
            {"id": folder, "parent_id": parent},
        ],
        "pins": [
            {"id": reference, "service_id": "visual", "asset_id": asset},
            {"id": str(uuid4()), "service_id": "video", "asset_id": asset},
        ],
    }
    result = select_assets(rows, {"projects": [{"id": project, "owner_user_id": owner}]}, "visual")
    assert len(result["visual_assets"]) == 1
    assert len(result["visual_asset_folders"]) == 2
    assert len(result["pins"]) == 1


def test_provider_export_uses_explicit_tables_and_checksums(tmp_path):
    database = tmp_path / "source.db"
    with sqlite3.connect(database) as db:
        db.execute("CREATE TABLE own(id TEXT PRIMARY KEY)")
        db.execute("CREATE TABLE unrelated(secret TEXT)")
        db.execute("INSERT INTO own VALUES('example')")
    rows = read_owned_rows(database, [SimpleNamespace(__tablename__="own")])
    assert rows == {"own": [{"id": "example"}]}
    state = tmp_path / "state"
    state.mkdir()
    (state / "original.bin").write_bytes(b"source original")
    result = write_component(tmp_path / "bundle", "own", state, rows)
    assert result["datasets"]["own"]["count"] == 1
    assert result["files"]["original.bin"]["bytes"] == 15


def test_declared_foreign_parents_are_kept_across_service_scopes():
    from sqlalchemy import Column, ForeignKey, MetaData, String, Table

    from studio.runtime.database.storage_bundle import foreign_closure

    metadata = MetaData()
    parents = Table(
        "parents", metadata, Column("id", String, primary_key=True), Column("service_id", String)
    )
    children = Table(
        "children",
        metadata,
        Column("id", String, primary_key=True),
        Column("parent_id", ForeignKey("parents.id")),
    )
    rows = {
        "parents": [{"id": "old-parent", "service_id": "visual"}],
        "children": [{"id": "child", "parent_id": "old-parent"}],
    }
    selected = {"parents": [], "children": list(rows["children"])}
    models = [
        SimpleNamespace(__tablename__=table.name, __table__=table) for table in [parents, children]
    ]
    assert foreign_closure(rows, selected, models)["parents"] == rows["parents"]


def test_worker_model_root_is_verified_before_transfer(tmp_path):
    import hashlib

    import pytest
    from scripts.storage_transfer.models import validate_files

    data = b"verified model fixture"
    models = [
        {
            "id": "fixture",
            "files": [
                {
                    "path": "weights.bin",
                    "size": len(data),
                    "sha256": hashlib.sha256(data).hexdigest(),
                }
            ],
        }
    ]
    with pytest.raises(ValueError, match="来源目录"):
        validate_files(tmp_path, models)
    path = tmp_path / "models/fixture/weights.bin"
    path.parent.mkdir(parents=True)
    path.write_bytes(data)
    validate_files(tmp_path, models)
    path.write_bytes(b"incorrect weights")
    with pytest.raises(ValueError, match="来源目录"):
        validate_files(tmp_path, models)
