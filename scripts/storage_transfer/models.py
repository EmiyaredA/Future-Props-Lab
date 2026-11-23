"""Read-only local-model file handoff from an explicitly selected native worker root."""

from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from studio.runtime.database.storage_bundle import private_json, write_component


def export(root, output):
    root, output = Path(root).resolve(), Path(output).resolve()
    if output == root or output.is_relative_to(root) or (output.exists() and any(output.iterdir())):
        raise ValueError("模型导出必须使用来源之外的新空目录")
    components = {}
    for name in ["models", "downloads"]:
        source = root / name
        if not source.is_dir():
            raise ValueError("模型来源目录缺失")
        components["local-" + name] = write_component(output, "local-" + name, source, {}, None)
    private_json(
        output / "manifest.json",
        {
            "version": 1,
            "service": "local-models",
            "source_id": str(uuid5(NAMESPACE_URL, str(root))),
            "components": components,
        },
    )
    return {
        "exported": True,
        "components": len(components),
        "files": sum(len(c["files"]) for c in components.values()),
    }


def validate_files(root, models):
    """Check the selected worker root against installed model definitions before copying."""
    from studio.runtime.database.storage_bundle import checksum

    root = Path(root)
    for model in models:
        for item in model["files"]:
            path = root / "models" / model["id"] / item["path"]
            if (
                path.is_symlink()
                or not path.is_file()
                or path.stat().st_size != item["size"]
                or checksum(path) != item["sha256"]
            ):
                raise ValueError("原生模型来源目录与已安装清单不一致：" + model["id"])


def validate_installed(state, root):
    from studio.assembly.independent.storage_export import models_for
    from studio.config.local_models import definition
    from studio.runtime.database.storage_bundle import read_owned_rows

    declared = tuple(
        model
        for model in models_for("models")
        if model.__tablename__ == "local_model_installations"
    )
    rows = read_owned_rows(Path(state) / "models/service.db", declared)["local_model_installations"]
    validate_files(
        root,
        [
            definition(row["id"])
            for row in rows
            if row["enabled"] and row["status"] in {"installed", "ready"}
        ],
    )
