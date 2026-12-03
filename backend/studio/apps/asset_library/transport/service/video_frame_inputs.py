"""Stream the requested signed Video project originals in scope order."""

import jwt
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from studio.apps.asset_library.video.video_files import versioned_files as video_files
from studio.contracts.identity.claims import HEADER, verify_context
from studio.contracts.identity.permissions import effective_permissions
from studio.contracts.media_rendering.frame_sources import MAX_SCOPE_BYTES, FrameScope
from studio.contracts.video_editor.video_frames import INPUTS as VIDEO_INPUTS
from studio.contracts.video_editor.video_frames import target as video_target
from studio.runtime.http.framed_media import content_length, stream_files

router = APIRouter(include_in_schema=False)


@router.post(VIDEO_INPUTS + "/{project_id}/{digest}")
async def originals(request: Request, project_id: str, digest: str):
    if "origin" in request.headers or "cookie" in request.headers:
        raise HTTPException(403, "private_video_frame_required")
    target = request.headers.get("X-Fpl-Render-Target", "")
    preview = video_target("POST", target)
    match = (preview[1], preview[5]) if preview else None
    if match != (project_id, digest):
        raise HTTPException(403, "video_frame_scope_mismatch")
    state = request.app.state
    try:
        actor = verify_context(
            request.headers.get(HEADER, ""),
            service="rendering",
            method="POST",
            path=target,
            public_key=state.identity_public_key,
            allow_expired=False,
        )
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise HTTPException(401, "video_frame_authorization_required") from None
    permission = "content.read"
    if actor.purpose != "studio" or permission not in effective_permissions(
        actor.platform_role, frozenset(actor.scopes)
    ):
        raise HTTPException(403, "video_frame_forbidden")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_SCOPE_BYTES:
            raise HTTPException(413, "video_frame_scope_too_large")
        raw.extend(chunk)
    try:
        scope = FrameScope.model_validate_json(bytes(raw))
    except ValidationError:
        raise HTTPException(422, "video_frame_scope_invalid") from None
    if scope.digest != digest:
        raise HTTPException(403, "video_frame_scope_mismatch")
    async with state.database.sessions(info={"owner_user_id": actor.user_id}) as session:
        sources = await video_files(session, state.settings, actor.user_id, project_id, scope.files)

    return StreamingResponse(
        stream_files(sources),
        media_type="application/octet-stream",
        headers={"Content-Length": str(content_length(sources))},
    )
