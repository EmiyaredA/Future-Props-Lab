"""Bounded download of immutable public releases for independent local installs."""

import asyncio
import base64
import hashlib
import io
import zipfile

from studio.apps.creative_workshop.skill_integrity import published_skill_path
from studio.contracts.creative_workshop.errors import CreativeError
from studio.contracts.creative_workshop.package import CreativePackage, CreativePackagePart


def archive_tree(root):
    if root.is_symlink() or not root.is_dir():
        raise CreativeError("Skill 发布文件不可用", 422, "invalid_package")
    output = io.BytesIO()
    total = count = 0
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise CreativeError("Skill 发布文件无效", 422, "invalid_package")
            if path.is_dir():
                continue
            if not path.is_file():
                raise CreativeError("Skill 只能包含普通文件", 422, "invalid_package")
            count += 1
            total += path.stat().st_size
            if count > 1000 or total > 100 * 1024 * 1024:
                raise CreativeError("Skill 发布文件超过限制", 413, "package_too_large")
            entry = zipfile.ZipInfo(path.relative_to(root).as_posix(), (1980, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, path.read_bytes())
            if output.tell() > 20 * 1024 * 1024:
                raise CreativeError("Skill ZIP 超过 20 MiB", 413, "package_too_large")
    if not (root / "SKILL.md").is_file():
        raise CreativeError("Skill 缺少 SKILL.md", 422, "invalid_package")
    return output.getvalue()


async def release_package(catalog, release_id):
    if not catalog.principal.allows("content.read"):
        raise CreativeError("需要读取权限", 403, "permission_denied")
    item, release = await catalog.resolve_installable_release(release_id)
    ids = list(release.components) if item.kind == "bundle" else [release_id]
    if not ids or len(ids) > 30 or len(set(ids)) != len(ids):
        raise CreativeError("方案包依赖无效", 422, "invalid_package")
    result = []
    total = 0
    for identity in ids:
        owner, part = await catalog.resolve_installable_release(identity)
        if owner.kind == "bundle":
            raise CreativeError("方案包不能嵌套方案包", 422, "invalid_package")
        public = await catalog.get_release(identity)
        raw = b""
        if owner.kind == "skill":
            path = published_skill_path(
                catalog.file_settings.runtime_path,
                owner.origin_owner_user_id,
                part.id,
                part.skill_path,
            )
            raw = await asyncio.to_thread(archive_tree, path)
        encoded = base64.b64encode(raw).decode() if raw else ""
        total += len(encoded) + len(public.model_dump_json().encode())
        if total > 60 * 1024 * 1024:
            raise CreativeError("安装包超过 60 MiB，请分别安装能力", 413, "package_too_large")
        result.append(
            CreativePackagePart(
                release=public,
                archive_base64=encoded,
                archive_sha256=hashlib.sha256(raw).hexdigest() if raw else "",
            )
        )
    return CreativePackage(release_id=release_id, parts=result)
