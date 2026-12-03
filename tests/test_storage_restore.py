"""The return importer must not overwrite a live store or merge account identities implicitly."""

import sqlite3

import pytest
from sqlalchemy import String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from studio.runtime.database.storage_restore import restore_records, translate


class Base(DeclarativeBase):
    pass


class Item(Base):
    __tablename__ = "items"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    owner_user_id: Mapped[str] = mapped_column(String)
    title: Mapped[str] = mapped_column(String)
    updated_at: Mapped[str] = mapped_column(String)


def database(path, rows=()):
    with sqlite3.connect(path) as db:
        db.execute(
            "CREATE TABLE items (id TEXT PRIMARY KEY, owner_user_id TEXT, "
            "title TEXT, updated_at TEXT)"
        )
        db.executemany("INSERT INTO items VALUES (?,?,?,?)", rows)
    return path


def test_current_priority_wins_without_collapsing_another_account(tmp_path):
    old = database(tmp_path / "old.db", [("a", "old", "old", "2026-12-03")])
    new = database(
        tmp_path / "new.db",
        [("a", "desktop", "current", "2026-12-01"), ("b", "other", "private", "2026-12-01")],
    )
    target = database(tmp_path / "target.db")
    report = restore_records(
        target,
        [{"database": old, "priority": 0}, {"database": new, "priority": 1}],
        [Item],
        {"old": "owner", "desktop": "owner", "other": "other"},
        [],
    )
    with sqlite3.connect(target) as db:
        assert db.execute("SELECT id,owner_user_id,title FROM items ORDER BY id").fetchall() == [
            ("a", "owner", "current"),
            ("b", "other", "private"),
        ]
    assert report["items"]["conflicts"] == 1


@pytest.mark.parametrize("failure", ["unmapped", "tie", "owner_collision"])
def test_refusal_rolls_back_all_rows(tmp_path, failure):
    first = database(tmp_path / "one.db", [("a", "known", "first", "2026-12-01")])
    second = database(
        tmp_path / "two.db",
        [
            (
                "a",
                "unknown"
                if failure == "unmapped"
                else "another"
                if failure == "owner_collision"
                else "known",
                "second",
                "2026-12-01",
            )
        ],
    )
    target = database(tmp_path / "target.db")
    with pytest.raises(ValueError, match="unmapped|ambiguous|owner_collision"):
        restore_records(
            target,
            [{"database": first, "priority": 1}, {"database": second, "priority": 1}],
            [Item],
            {"known": "known", "another": "another"},
            [],
        )
    with sqlite3.connect(target) as db:
        assert db.execute("SELECT count(*) FROM items").fetchone()[0] == 0


def test_translation_preserves_prose_and_changes_structured_paths():
    value = {
        "owner_user_id": "source",
        "title": "source",
        "payload": '{"owner_user_id":"source","path":"/old/accounts/source/a","text":"source"}',
    }
    result = translate(value, {"source": "target"}, [("/old", "/new")])
    assert result["owner_user_id"] == "target"
    assert result["title"] == "source"
    import json

    assert json.loads(result["payload"]) == {
        "owner_user_id": "target",
        "path": "/new/accounts/target/a",
        "text": "source",
    }
