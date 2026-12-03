"""Exercise returned desktop features through the real independent identity boundary."""

from types import SimpleNamespace
from urllib.parse import urlsplit

import httpx
import pytest

from studio.apps.identity.clients.authorization import LiveAuthorization
from studio.apps.visual_workshop.storage.migrations.registry import MIGRATIONS
from studio.assembly.independent.visual_workshop.application import create_app
from studio.runtime.database.migrations import apply
from tests.apps.creative_workshop.test_creative_project_certification import CREDENTIALS
from tests.apps.thought_workshop.test_community_asset_protocol import (  # noqa: F401
    ASSETS_SECRET,
    CATALOG,
    scenario,
)
from tests.integration.test_independent_project_catalog import authorize


class SignedClient:
    def __init__(self, case, http):
        self.case, self.http = case, http

    async def request(self, method, path, **kwargs):
        service = "assets" if path.startswith("/v1/files") else "visual"
        headers = await authorize(self.case, service, method, urlsplit(path).path)
        return await self.http.request(
            method, "http://" + service + path, headers=headers, **kwargs
        )

    def __getattr__(self, method):
        async def send(path, **kwargs):
            return await self.request(method.upper(), path, **kwargs)

        return send


@pytest.fixture
async def application(scenario, tmp_path):  # noqa: F811
    case = scenario
    case.identity.state.identity_options["service_credentials"]["visual"] = CREDENTIALS["visual"]
    live = LiveAuthorization(service="assets", credential=ASSETS_SECRET, transport=case.mesh)
    case.assets.state.identity = live
    from studio.runtime.http.capability_client import CapabilityClient

    files = CapabilityClient(
        service="assets", credential=ASSETS_SECRET, catalog=CATALOG, transport=case.mesh
    )
    case.assets.state.capabilities = files
    from studio.contracts.thought_workshop.thought_archives import ArchiveAuthenticator
    from studio.contracts.visual_workshop.visual_snapshot import ARCHIVE_DOMAIN

    case.assets.state.visual_archive_auth = ArchiveAuthenticator(
        "isolated-return-visual-archive-key-00000", domain=ARCHIVE_DOMAIN
    )
    root = tmp_path / "visual"
    apply(root / "service.db", "visual", MIGRATIONS)
    visual = create_app(
        state_root=root,
        public_key=case.key.public_key(),
        credential=CREDENTIALS["visual"],
        catalog=CATALOG,
        transport=case.mesh,
        run_worker=False,
        archive_key="isolated-return-visual-archive-key-00000",
    )
    case.mesh.apps["visual"] = visual
    async with (
        visual.router.lifespan_context(visual),
        httpx.AsyncClient(transport=case.mesh) as client,
    ):
        yield visual, SignedClient(case, client), root.parent
    await files.close()
    await live.close()


@pytest.fixture
async def paired_clients(application, scenario):  # noqa: F811
    from tests.apps.thought_workshop.test_community_asset_protocol import PASSWORD

    case = scenario
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=case.identity),
        base_url=case.browser.base_url,
        headers=case.browser.headers,
    ) as browser:
        response = await browser.post(
            "/v1/auth/login", json={"username": "source-owner", "password": PASSWORD}
        )
        assert response.is_success, response.text
        other = SimpleNamespace(browser=browser, csrf=browser.cookies["fpl_csrf"])
        async with httpx.AsyncClient(transport=case.mesh) as client:
            yield application[1], SignedClient(other, client)
