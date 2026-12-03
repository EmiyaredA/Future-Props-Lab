"""Return only the project files in a signed Video archive export scope."""

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from studio.apps.asset_library.transport.service.video_assets import owner_for as video_owner
from studio.apps.asset_library.video.video_files import versioned_files as video_files
from studio.contracts.media_rendering.frame_sources import (
    MAX_SNAPSHOT_SCOPE_BYTES as MAX_SCOPE_BYTES,
)
from studio.contracts.media_rendering.frame_sources import SnapshotScope
from studio.contracts.video_editor.video_assets import PREFIX as VIDEO_PREFIX
from studio.runtime.http.framed_media import content_length, stream_files

router = APIRouter(include_in_schema=False)


@router.post(VIDEO_PREFIX + "/{project_id}/snapshot/{digest}")
async def snapshot_files(request: Request, project_id: str, digest: str):
    owner = video_owner(request, method="POST")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_SCOPE_BYTES:
            raise HTTPException(413, "video_snapshot_scope_too_large")
        raw.extend(chunk)
    try:
        scope = SnapshotScope.model_validate_json(bytes(raw))
    except ValidationError:
        raise HTTPException(422, "video_snapshot_scope_invalid") from None
    if scope.digest != digest:
        raise HTTPException(403, "video_snapshot_scope_mismatch")
    state = request.app.state
    async with state.database.sessions(info={"owner_user_id": owner}) as session:
        files = await video_files(session, state.settings, owner, project_id, scope.files)
    return StreamingResponse(
        stream_files(files),
        media_type="application/octet-stream",
        headers={"Content-Length": str(content_length(files))},
    )
