#!/usr/bin/env python3
"""Create a portable build directory for the same Linux architecture as the build host."""
from pathlib import Path
import platform
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
if platform.system() != 'Linux':
    raise SystemExit('Run on Linux after make native.')
folder = 'Blood'
target = root / 'build' / (folder + '_Linux_' + platform.machine() + '.zip')
with ZipFile(target, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for path in ['hosts/desktop.py', 'hosts/blood-192.png', 'build/station.so', 'build/assets.json', 'scripts/launch.sh']:
        archive.write(root / path, folder + '/' + path.replace('scripts/', ''))
    archive.write(root / 'docs' / 'LINUX.txt', folder + '/START_HERE.txt')
print(target)
