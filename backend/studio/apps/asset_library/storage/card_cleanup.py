"""Assets-owned revision checks and reference-safe card file cleanup."""

from sqlalchemy import select, text

from studio.apps.asset_library.deletions import schedule
from studio.apps.asset_library.references.references import protect_references
from studio.apps.asset_library.storage.models import VisualAsset
from studio.contracts.asset_library.errors import AssetError
from studio.contracts.visual_workshop.card_cleanup import CleanupAsset, CleanupAssets


async def cleanup_files(session, owner, body):
    result = []
    await session.execute(text("BEGIN IMMEDIATE"))
    for identity, expected in sorted(body.files.items()):
        row = await session.scalar(
            select(VisualAsset).where(
                VisualAsset.id == identity, VisualAsset.owner_user_id == owner
            )
        )
        if row is None:
            result.append(CleanupAsset(id=identity, status="deleted", reason="文件已不存在"))
            continue
        item = CleanupAsset(
            id=identity,
            title=row.display_name,
            revision=row.revision,
            byte_size=row.byte_size,
            media_kind=row.media_kind,
            status="ready",
        )
        if (
            row.galgame_project_id
            or row.video_editor_project_id
            or row.motion_compositor_project_id
        ):
            item.status, item.reason = "skipped", "文件归其他工坊管理"
        elif expected >= 0 and row.revision != expected:
            item.status, item.reason = "skipped", "文件版本已变化"
        else:
            try:
                await protect_references(session, [identity])
            except AssetError as exc:
                if exc.code != "asset_in_use":
                    raise
                item.status, item.reason = "skipped", str(exc)
        if body.action == "delete" and item.status == "ready":
            schedule(session, [row])
            await session.delete(row)
            item.status = "deleted"
        result.append(item)
    await session.commit()
    return CleanupAssets(items=result)
