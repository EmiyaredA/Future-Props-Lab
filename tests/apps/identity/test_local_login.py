"""Local entry uses existing accounts through the real ingress and session checks."""

from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import FastAPI
from sqlalchemy import func, select

from studio.apps.identity.accounts import create_account
from studio.apps.identity.storage.migrations.registry import MIGRATIONS
from studio.apps.identity.storage.models.accounts import AuthSession, SecurityAuditEvent, User
from studio.apps.identity.transport.website import accounts
from studio.assembly.independent.identity import application
from studio.config.settings import get_settings
from studio.contracts.gateway.routing import RouteCatalog
from studio.runtime.database.migrations import apply
from studio.runtime.http.website import WebsiteTransport
from studio.runtime.time import utc_now

ROOT = Path(__file__).resolve().parents[3]
ORIGIN = "http://127.0.0.1:19000"
SECRET = "local-login-isolated-gateway-token-123456"
MANAGEMENT = "local-login-isolated-management-token-123456"
PASSWORD = "Local-Login-Test-Password-2026!"
PATH = "/v1/auth/local-login"


@pytest.fixture(params=["independent", "website"])
async def case(request, tmp_path, monkeypatch):
    settings = get_settings().model_copy(
        update={"fpl_database_path": str(tmp_path / "service.db"), "fpl_auth_cookie_secure": False}
    )
    monkeypatch.setattr(application, "get_settings", lambda: settings)
    apply(tmp_path / "service.db", "identity", MIGRATIONS)
    app = application.create_app(
        state_root=tmp_path,
        catalog=RouteCatalog.read(ROOT / "deploy/contracts/ownership.json"),
        gateway_token=SECRET,
        local_origin=ORIGIN,
        public_origin="https://studio.example.test",
        private_key=Ed25519PrivateKey.generate(),
        management_gateway_token=MANAGEMENT,
    )
    if request.param == "website":
        website = FastAPI()
        website.state = app.state
        website.include_router(accounts.router, prefix="/v1")
        website.exception_handlers.update(app.exception_handlers)
        website.add_middleware(WebsiteTransport, local_port=19000)
        app = website
    headers = {
        "X-Fpl-Gateway": SECRET,
        "X-Fpl-Ingress": "local",
        "X-Fpl-Client-Ip": "127.0.0.1",
        "Origin": ORIGIN,
    }
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=ORIGIN, headers=headers
    ) as client:
        try:
            yield SimpleNamespace(app=app, client=client, mode=request.param)
        finally:
            await app.state.database.close()


async def seed(case, username="owner", **options):
    async with case.app.state.database.sessions() as session:
        user, _ = await create_account(
            session,
            username=username,
            display_name=username,
            password=PASSWORD,
            platform_role=options.pop("platform_role", "admin"),
        )
        for name, value in options.items():
            setattr(user, name, value)
        await session.commit()
        return user.id


async def test_local_entry_session_csrf_logout_and_password_reauthentication(case):
    owner = await seed(case)
    await seed(case, "reader", platform_role="user")
    await seed(case, "pending-admin", must_change_password=True)
    signed_out = await case.client.get("/v1/auth/me")
    assert signed_out.status_code == 401
    assert signed_out.headers["X-Fpl-Local-Login"] == "allowed"
    entered = await case.client.post(PATH, json={})
    assert entered.status_code == 200, entered.text
    assert entered.json()["user"]["id"] == owner
    assert entered.headers["cache-control"] == "no-store"
    assert "HttpOnly" in entered.headers.get_list("set-cookie")[0]
    assert (await case.client.get("/v1/auth/me")).json()["user"]["id"] == owner
    async with case.app.state.database.sessions() as session:
        auth = await session.scalar(select(AuthSession))
        assert auth.reauthenticated_at < utc_now() - timedelta(days=1)
        audit = await session.scalar(
            select(SecurityAuditEvent).where(SecurityAuditEvent.event_type == "auth.login")
        )
        assert audit.metadata_json == {"method": "local"}
    assert (await case.client.post("/v1/auth/logout")).status_code == 403
    unsafe = {"X-CSRF-Token": case.client.cookies["fpl_csrf"]}
    assert (
        await case.client.post("/v1/auth/reauth", json={"password": PASSWORD}, headers=unsafe)
    ).status_code == 204
    assert (await case.client.post("/v1/auth/logout", headers=unsafe)).status_code == 204
    assert (await case.client.get("/v1/auth/me")).status_code == 401
    assert (await case.client.post(PATH, json={})).status_code == 200


@pytest.mark.parametrize("owners", ["none", "multiple", "disabled", "temporary"])
async def test_local_entry_never_guesses_creates_or_upgrades_an_owner(case, owners):
    if owners != "none":
        await seed(
            case,
            status="disabled" if owners == "disabled" else "active",
            must_change_password=owners == "temporary",
        )
    if owners == "multiple":
        await seed(case, "other-owner")
    response = await case.client.post(PATH, json={})
    assert response.status_code == 409, response.text
    assert "账号密码登录" in response.text
    async with case.app.state.database.sessions() as session:
        assert await session.scalar(select(func.count(AuthSession.id))) == 0
        assert await session.scalar(select(func.count(User.id))) == (
            0 if owners == "none" else 2 if owners == "multiple" else 1
        )


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://other.invalid"},
        {"Origin": ""},
        {"Host": "localhost:19000"},
        {"Sec-Fetch-Site": "cross-site"},
        {"Sec-Fetch-Site": "same-site"},
        {"Authorization": "Bearer forged"},
        {"Content-Type": "application/x-www-form-urlencoded"},
    ],
)
async def test_local_entry_rejects_untrusted_requests(case, headers):
    await seed(case)
    assert (await case.client.post(PATH, json={}, headers=headers)).status_code == 403


async def test_independent_public_management_and_forged_gateway_cannot_enter(case):
    if case.mode != "independent":
        pytest.skip("Independent gateway audiences")
    await seed(case)
    for base, headers in (
        ("https://studio.example.test", {"X-Fpl-Ingress": "public"}),
        ("http://127.0.0.1:9002", {"X-Fpl-Gateway": MANAGEMENT}),
        (ORIGIN, {"X-Fpl-Gateway": "forged"}),
    ):
        outgoing = httpx.Headers(case.client.headers)
        outgoing.update(headers)
        outgoing.update({"Host": base.split("://")[1], "Origin": base})
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=case.app),
            base_url=base,
            headers=outgoing,
        ) as client:
            me = await client.get("/v1/auth/me")
            assert "X-Fpl-Local-Login" not in me.headers
            assert (await client.post(PATH, json={})).status_code in {403, 404}


async def test_password_login_still_selects_the_supplied_account(case):
    await seed(case)
    reader = await seed(case, "reader", platform_role="user")
    response = await case.client.post(
        "/v1/auth/login",
        json={
            "username": "reader",
            "password": PASSWORD,
        },
    )
    assert response.status_code == 200
    assert response.json()["user"]["id"] == reader
    assert (await case.client.get("/v1/auth/me")).json()["user"]["id"] == reader
