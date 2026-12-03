"""Assets owns file revision checks, shared-reference protection and byte cleanup."""

import jwt
from fastapi import APIRouter, HTTPException, Request

from studio.contracts.identity.claims import HEADER, verify_context
from studio.contracts.identity.permissions import effective_permissions
from studio.contracts.visual_workshop.card_cleanup import PREFIX, CleanupAssetQuery, CleanupAssets

router = APIRouter(include_in_schema=False)


@router.post(PREFIX + "/{digest}", response_model=CleanupAssets)
async def cleanup_assets(request: Request, digest: str, body: CleanupAssetQuery):
    if digest != body.digest or "cookie" in request.headers or "origin" in request.headers:
        raise HTTPException(403, "card_cleanup_grant_required")
    state = request.app.state
    token = request.headers.get(HEADER, "")
    try:
        actor = verify_context(
            token,
            service="assets",
            method="POST",
            path=request.url.path,
            public_key=state.identity_public_key,
        )
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise HTTPException(401, "card_cleanup_grant_required") from None
    if actor.purpose != "studio" or "content.write" not in effective_permissions(
        actor.platform_role, frozenset(actor.scopes)
    ):
        raise HTTPException(403, "card_cleanup_forbidden")
    if (
        await state.identity.status(assertion=token, method="POST", path=request.url.path)
        is not True
    ):
        raise HTTPException(503, "card_cleanup_authority_unavailable")
    from studio.apps.asset_library.storage.card_cleanup import cleanup_files

    async with state.database.sessions(info={"owner_user_id": actor.user_id}) as session:
        return await cleanup_files(session, actor.user_id, body)
