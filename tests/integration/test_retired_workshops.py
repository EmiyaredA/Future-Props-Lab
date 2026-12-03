"""Retired apps have no public or worker entry, while historical data stays attributable."""

from pathlib import Path

import httpx

from studio.assembly.website.http import create_http_app
from studio.contracts.gateway.catalog import RETIRED_SERVICE_IDS, SERVICES
from studio.contracts.gateway.routing import RouteCatalog
from studio.deployment.images import ENTRY_POINTS

ROOT = Path(__file__).resolve().parents[2]


async def test_retired_workshops_have_no_public_routes_or_service_entry_points():
    app = create_http_app()
    schema = app.openapi()
    catalog = RouteCatalog.read(ROOT / "deploy/contracts/ownership.json")
    assert RETIRED_SERVICE_IDS == {"motion", "interview"}
    assert not RETIRED_SERVICE_IDS.intersection(ENTRY_POINTS)
    assert not RETIRED_SERVICE_IDS.intersection(service.id for service in SERVICES)
    assert not RETIRED_SERVICE_IDS.intersection(op.service for op in catalog.operations)
    for prefix in ("/v1/motion-compositor", "/v1/interview-assistant"):
        assert not any(path.startswith(prefix) for path in schema["paths"])
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path in ("/v1/motion-compositor/projects", "/v1/interview-assistant/rooms"):
            assert (await client.get(path)).status_code == 404
            assert (await client.post(path, json={})).status_code == 404


def test_historical_tables_and_migration_ledgers_remain_available():
    from studio.apps.interview_assistant.storage.migrations.registry import MIGRATIONS as interview
    from studio.apps.motion_compositor.storage.migrations.registry import MIGRATIONS as motion
    from studio.deployment.contracts import model_tables

    assert interview and motion
    tables = {entry["table"]: entry["service"] for entry in model_tables(ROOT)}
    assert tables["interview_rooms"] == "interview"
    assert tables["motion_compositor_projects"] == "motion"


async def test_old_conversation_forks_drop_retired_project_references_without_requesting_them():
    from studio.apps.amadeus.fork_references import project_reader

    async def no_request(*_args):
        raise AssertionError("Retired project reads must not reach a service")

    can_read = project_reader(no_request)
    assert not await can_read("interview", "old-room")
    assert not await can_read("motion_compositor", "old-project")
