"""Fetch a bounded set of authorized original files for deterministic rendering."""

import httpx
from fastapi import HTTPException

from studio.contracts.identity.claims import HEADER
from studio.runtime.http.capability_client import CapabilityUnavailable
from studio.runtime.http.framed_media import SIZE, FramedInputs


async def unpack(response, root, scope, maximum, total):
    framed = FramedInputs(response.aiter_bytes(chunk_size=1024 * 1024))
    paths = {}
    for source in scope.files:
        size = SIZE.unpack(await framed.read(SIZE.size))[0]
        if not 0 < size <= maximum:
            raise HTTPException(413, {"code": "file_too_large", "message": "渲染原件超限"})
        path = root / source.id
        with path.open("xb") as file:
            await framed.transfer(file, size)
        paths[source.id] = path
    await framed.require_end(total)
    return paths


async def fetch_sources(
    state, target, project_id, scope, assertion, root, *, exporting=False, input_prefix
):
    if not scope.files:
        return {}
    try:
        async with state.capabilities.client.stream(
            "POST",
            f"http://assets:8080{input_prefix}/{project_id}/{scope.digest}",
            content=scope.model_dump_json().encode(),
            headers={
                HEADER: assertion,
                "X-Fpl-Render-Target": target,
                "Accept-Encoding": "identity",
            },
            timeout=httpx.Timeout(120, connect=5),
        ) as response:
            if response.status_code == 409 or (exporting and response.status_code == 404):
                raise HTTPException(409, {"code": "source_changed", "message": "渲染原件已变化"})
            response.raise_for_status()
            if (
                response.headers.get("Content-Encoding", "identity") != "identity"
                or response.headers.get("Content-Type") != "application/octet-stream"
            ):
                raise ValueError("invalid frame source response")
            total = int(response.headers["Content-Length"])
            if exporting and total > 2 * 1024**3:
                raise HTTPException(413, "render_sources_too_large")
            return await unpack(response, root, scope, state.settings.max_input_bytes, total)
    except (httpx.HTTPError, ValueError, OSError, KeyError) as exc:
        raise CapabilityUnavailable("渲染原件暂不可用") from exc
