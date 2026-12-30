#!/bin/sh
# Launcher for the prebuilt Linux package.
set -eu
cd "$(dirname "$0")"
python=python3
if [ -x .venv/bin/python ]; then python=.venv/bin/python; fi
if ! "$python" -c "from PySide6.QtWidgets import QApplication" 2>/dev/null; then
    echo "PySide6 is required. See START_HERE.txt for the one-time setup." >&2
    exit 1
fi
if [ "$#" = 0 ]; then set -- --demo; fi
exec "$python" hosts/desktop.py "$@"
