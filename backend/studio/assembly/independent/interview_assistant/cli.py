"""Offline historical interview transfer only; business serving has been retired."""

import argparse
from pathlib import Path

from studio.assembly.independent.interview_assistant.maintenance import (
    create_export_app,
    create_import_app,
)
from studio.runtime.database.project_history_migration import (
    add_maintenance_options,
    handle_maintenance,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("migration-export", "migration-import"))
    parser.add_argument("--state-root", type=Path, default=Path("/state"))
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--host", default="127.0.0.1")
    add_maintenance_options(parser)
    options = parser.parse_args()
    handle_maintenance(parser, options, create_export_app, create_import_app)


if __name__ == "__main__":
    main()
