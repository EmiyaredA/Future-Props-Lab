"""Resolve the single existing machine owner without creating or merging accounts."""

from sqlalchemy import select

from studio.apps.identity.credentials.operations import create_login_session
from studio.apps.identity.storage.models.accounts import User
from studio.contracts.identity.errors import AccountError


async def complete_local_login(session, *, client_ip, user_agent):
    owners = list(
        await session.scalars(
            select(User)
            .where(
                User.platform_role == "admin",
                User.status == "active",
                User.must_change_password.is_(False),
            )
            .limit(2)
        )
    )
    if len(owners) != 1:
        raise AccountError("local_owner_unavailable")
    return await create_login_session(
        session, owners[0], client_ip=client_ip, user_agent=user_agent, password_verified=False
    )
