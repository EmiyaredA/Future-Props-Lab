"""Isolated website fixture for Core-to-FPL public HTTP journeys."""

# ruff: noqa: E402, I001
import argparse
import asyncio
import os
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, required=True)
parser.add_argument("--port", type=int, required=True)
args = parser.parse_args()
args.root.mkdir(parents=True, exist_ok=True)
repository = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(repository), str(repository / "backend"), str(repository / "tests")]
os.environ.update(
    FPL_CONFIG_FILE=str(args.root / "config.toml"),
    FPL_DATABASE_PATH=str(args.root / "website.db"),
    FPL_SECRETS_KEY="Q3kT62dvbHHXXulO5XPCR84_yXK6t-6LXz7BcIYONys=",
    CORS_ORIGINS=f"http://127.0.0.1:{args.port}",
)
from db.migrations import apply_migrations
from studio.apps.identity.credentials.passwords import hash_password
from studio.apps.identity.storage.models.accounts import User

apply_migrations(args.root / "website.db")
from website_test_support import SessionLocal, app


async def seed():
    async with SessionLocal() as session:
        for name in ("fixture-alice", "fixture-bob"):
            session.add(
                User(
                    id=name,
                    username=name,
                    username_normalized=name,
                    display_name=name,
                    password_hash=hash_password("fixture-password-123"),
                    must_change_password=False,
                    platform_role="admin",
                    is_platform_admin=True,
                )
            )
        await session.commit()


asyncio.run(seed())
import uvicorn

uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning", access_log=False)
