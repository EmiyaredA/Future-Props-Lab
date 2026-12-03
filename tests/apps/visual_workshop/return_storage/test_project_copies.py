"""Copy through the real authenticated boundary, including durable retry and scope."""

import asyncio
from io import BytesIO
from uuid import uuid4

from PIL import Image

from tests.apps.visual_workshop.return_storage.test_project_settings import (
    card,
    link,
    project,
    setting,
)

PROJECTS = "/v1/visual-workshop/projects"


async def duplicate(client, root, request_id=None):
    response = await client.post(root + "/copies", json={"request_id": request_id or str(uuid4())})
    assert response.is_success, response.text
    return response.json()


async def test_empty_copy_replay_new_request_and_scope(paired_clients):
    client, other = paired_clients
    root = await project(client, "空项目")
    request_id = str(uuid4())
    copies = await asyncio.gather(*(duplicate(client, root, request_id) for _ in range(2)))
    first = copies[0]["project"]
    assert copies[0] == copies[1]
    assert first["title"] == "空项目（副本）" and first["is_official"] is False
    assert first["id"] != root.split("/")[-1]
    assert (await duplicate(client, root))["project"]["id"] != first["id"]
    assert len((await client.get(PROJECTS)).json()["items"]) == 3
    assert (await other.post(root + "/copies", json={"request_id": request_id})).status_code == 404
    assert (await client.post(root + "/copies", json={"request_id": "invalid"})).status_code == 422
    other_root = await project(client)
    assert (
        await client.post(other_root + "/copies", json={"request_id": request_id})
    ).status_code == 409


async def test_copy_preserves_shared_cards_and_remaps_project_documents(application):
    _, client, _ = application
    root = await project(client)
    definition = await setting(client, root)
    shared = await card(client)
    associated = await link(client, root, definition, shared)
    assert associated.is_success, associated.text
    definition = associated.json()["setting"]
    scene_card = await card(client, kind="scene", title="室内场景")
    episode, scene, shot, block = [str(uuid4()) for _ in range(4)]
    script = {
        "expected_revision": 0,
        "episodes": [
            {
                "id": episode,
                "title": "第一集",
                "scenes": [
                    {
                        "id": scene,
                        "title": "开场",
                        "shots": [
                            {
                                "id": shot,
                                "title": "镜头",
                                "blocks": [
                                    {
                                        "id": block,
                                        "text": definition["title"],
                                        "mentions": [
                                            {
                                                "setting_id": definition["id"],
                                                "start": 0,
                                                "end": len(definition["title"]),
                                            }
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        ],
    }
    saved = await client.put(root + "/script", json=script)
    assert saved.is_success, saved.text
    canvas = await client.put(
        root + "/canvas",
        json={
            "expected_revision": 1,
            "project_card_ids": [shared["id"], scene_card["id"]],
            "nodes": [
                {
                    "id": "frame",
                    "kind": "image",
                    "title": "首镜",
                    "position": {"x": 0, "y": 0},
                    "design_card_id": shared["id"],
                    "design_card_revision": shared["revision"],
                }
            ],
        },
    )
    assert canvas.is_success, canvas.text
    previs = await client.post(
        root + "/previs-scenes",
        json={
            "title": "室内",
            "format_version": 1,
            "document": {
                "version": 1,
                "objects": [],
                "gridVisible": False,
                "view": {"position": {"x": 9, "y": 7, "z": 11}, "target": {"x": 0, "y": 0, "z": 0}},
            },
        },
    )
    assert previs.is_success, previs.text
    links = await client.put(
        root + "/creation-links",
        json={
            "expected_revision": 0,
            "scenes": [{"card_id": scene_card["id"], "previs_scene_id": previs.json()["id"]}],
        },
    )
    assert links.is_success, links.text
    storyboard = await client.put(
        root + "/storyboard",
        json={
            "expected_revision": 0,
            "shots": [
                {
                    "id": str(uuid4()),
                    "title": "首镜",
                    "image_node_id": "frame",
                    "card_ids": [shared["id"]],
                }
            ],
        },
    )
    assert storyboard.is_success, storyboard.text
    result = await duplicate(client, root)
    assert result["warnings"] == []
    copied = PROJECTS + "/" + result["project"]["id"]
    definitions = (await client.get(copied + "/settings")).json()
    assert definitions[0]["card_id"] == shared["id"]
    assert definitions[0]["id"] != definition["id"]
    new_script = (await client.get(copied + "/script")).json()
    mention = new_script["episodes"][0]["scenes"][0]["shots"][0]["blocks"][0]["mentions"][0]
    assert mention["setting_id"] == definitions[0]["id"]
    new_canvas = (await client.get(copied + "/canvas")).json()
    assert new_canvas["project_card_ids"] == [shared["id"], scene_card["id"]]
    assert new_canvas["nodes"][0]["design_card_id"] == shared["id"]
    assert new_canvas["nodes"][0]["id"] != "frame"
    new_shot = (await client.get(copied + "/storyboard")).json()["shots"][0]
    assert new_shot["card_ids"] == [shared["id"]]
    assert new_shot["image_node_id"] == new_canvas["nodes"][0]["id"]
    copied_scene = (await client.get(copied + "/previs-scenes")).json()[0]
    assert copied_scene["id"] != previs.json()["id"]
    copied_links = (await client.get(copied + "/creation-links")).json()
    assert copied_links["scenes"] == [
        {"card_id": scene_card["id"], "previs_scene_id": copied_scene["id"]}
    ]
    assert len((await client.get("/v1/visual-workshop/asset-cards")).json()) == 2
    assert (
        await client.put(
            copied + "/script", json={"expected_revision": new_script["revision"], "episodes": []}
        )
    ).is_success
    assert (await client.get(root + "/script")).json() == saved.json()


async def test_copy_owns_files_and_output_history_after_source_deletion(application):
    _, client, _ = application
    root = await project(client, "素材")
    image = BytesIO()
    Image.new("RGB", (8, 8), "blue").save(image, format="PNG")
    image_bytes = image.getvalue()
    canvas = await client.post(
        root + "/node-uploads",
        data={"expected_revision": 0, "x": 0, "y": 0},
        files={"file": ("frame.png", image_bytes, "image/png")},
    )
    assert canvas.is_success, canvas.text
    original_node = canvas.json()["nodes"][0]
    result = await duplicate(client, root)
    copied = PROJECTS + "/" + result["project"]["id"]
    new_node = (await client.get(copied + "/canvas")).json()["nodes"][0]
    assert new_node["asset_id"] != original_node["asset_id"]
    outputs = await client.get(copied + "/nodes/" + new_node["id"] + "/outputs")
    assert outputs.is_success, outputs.text
    assert outputs.json()["items"][0]["asset_id"] == new_node["asset_id"]
    assert new_node["generation_task_id"] is None
    assert (await client.delete(root, params={"expected_revision": 0})).is_success
    downloaded = await client.get("/v1/files/" + new_node["asset_id"] + "/download")
    assert downloaded.content == image_bytes


async def test_copy_recovers_committed_delivery_without_creating_again(application, monkeypatch):
    app, client, _ = application
    root = await project(client)
    state = app.state
    delivery = state.snapshot_imports.delivery
    original = delivery.deliver
    from studio.runtime.http.capability_client import CapabilityUnavailable

    async def unavailable(*_args):
        raise CapabilityUnavailable("connection lost")

    monkeypatch.setattr(delivery, "deliver", unavailable)
    request_id = str(uuid4())
    failed = await client.post(root + "/copies", json={"request_id": request_id})
    assert failed.status_code == 503, failed.text
    assert len((await client.get(PROJECTS)).json()["items"]) == 1
    monkeypatch.setattr(delivery, "deliver", original)
    result = await duplicate(client, root, request_id)
    assert await duplicate(client, root, request_id) == result
    assert len((await client.get(PROJECTS)).json()["items"]) == 2


async def test_failed_preparation_retries_frozen_content(application, monkeypatch):
    app, client, _ = application
    root = await project(client, "复制时的名字")
    from studio.apps.visual_workshop.snapshots.snapshot_imports import SnapshotImports
    from studio.runtime.http.capability_client import CapabilityUnavailable

    original = SnapshotImports.stage

    async def unavailable(*_args):
        raise CapabilityUnavailable("interrupted")

    monkeypatch.setattr(SnapshotImports, "stage", unavailable)
    request_id = str(uuid4())
    failed = await client.post(root + "/copies", json={"request_id": request_id})
    assert failed.status_code == 503, failed.text
    renamed = await client.patch(root, json={"title": "后来改名", "expected_revision": 0})
    assert renamed.is_success, renamed.text
    # The service's recovery discards staging batches, but keeps committed copies.
    await app.state.snapshot_imports.delivery.recover()
    monkeypatch.setattr(SnapshotImports, "stage", original)
    result = await duplicate(client, root, request_id)
    assert result["project"]["title"] == "复制时的名字（副本）"
    assert len((await client.get(PROJECTS)).json()["items"]) == 2
