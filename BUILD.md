# Build Blood

Run the commands from the checkout directory containing `workspace.blood`.
Use fictional cases only. The desktop application can save records on disk
in plain text. Start with `make demo` to try it without an autosave.

## Requirements

The development environment used Debian 13 x86-64, Blood **0.0.26**, Clang
and LLD 19, GNU Make, Node.js 24, Python 3.12 and PySide6-Essentials 6.9.2.
The build uses a POSIX shell. The macOS and Windows library names are
recognized, but these platforms have not been tested.

- Install Blood with its matching standard library and keep `blood` and
  `clang` on your path. WebAssembly and the full comparison suite also
  require `wasm-ld`.
- Use Node.js 20 or newer to build the offline collections, bundle the web
  application and run comparison tests. No npm packages are needed.
- Only the desktop host and its tests need Python and Qt. You can build the
  web application without installing either.

### Optional Debian 13 x86-64 setup

If the tools are already available, skip this section. On a fresh Debian
installation, install system prerequisites with administrator privileges.

```sh
sudo apt-get update
sudo apt-get install build-essential ca-certificates curl libllvm19 nodejs python3-venv \
    libgl1 libegl1 libxkbcommon-x11-0 libx11-xcb1 libxcb-cursor0 \
    libxcb-icccm4 libxcb-keysyms1 libxcb-randr0 libxcb-shape0
```

Run the included installer as your regular user. It checks pinned downloads
from Debian and GitHub, installs Blood under `~/.blood`, installs Clang and
LLD under `~/.local/opt`, and creates command links under `~/.local/bin`.
It exits on conflicting installations. The optional first argument is a
directory of cached downloads. The final smoke tests use a temporary project.

```sh
bash scripts/Blood_Setup_Debian13.sh
export PATH="$HOME/.local/bin:$PATH"
blood --version
clang --version
wasm-ld --version
node --version
```

Use the same `PATH` in new shells. If installing Blood separately, select
the [0.0.26 release](https://github.com/anomalyco/blood/releases/tag/v0.0.26).

## Native desktop

Create a local Python environment once. Activate it again in each new shell.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install PySide6-Essentials==6.9.2
make demo
```

Qt draws the Blood scene with QPainter and opens native input and file
dialogs. `make native` produces the shared library (`build/station.so` on
Linux), its C header and `build/assets.json`. The Python host loads those files
directly. No web server or browser is needed.

| Command | Result |
| --- | --- |
| `make demo` | Open a blank temporary workspace. |
| `make run` | Open the local workspace with automatic saves in Qt's application data directory. |
| `make run DESKTOP_ARGS="--data-dir ./my-training-data"` | Keep saves in a separate directory you choose. |
| `make snapshot` | Render the blank overview to `build/overview.png` without a display or autosave. |

For a custom Python interpreter, pass `PYTHON=/path/to/python` to Make.
If Qt cannot open a display, check the graphical session and the Qt platform
plugin's system libraries. The screenshot and Qt tests run offscreen.

## Browser build

```sh
make web
```

Open `build/Blood.html` in a modern browser with
WebAssembly support. The bundle contains the module and offline collections.
`make wasm` builds just `build/station.wasm` and the collections. The browser
module targets `wasm32-unknown-unknown` and exports the same `station_step`
entry point as the native library.

The same command builds the separate public site in `build/pages/`. Publish
the contents, including `.nojekyll`, to the root of the `gh-pages` branch.
Serve that directory over HTTPS or localhost for the offline cache. The worker
uses a scope relative to this project and stores only the application bundle, icons, PDF library
and web manifest. Each online navigation tries the server for an update.
Keep the previous checkout's compiled module outside the working tree to
verify a saved session upgrade with `node tests/upgrade.mjs /path/to/previous/station.wasm`.

## Verification

```sh
make check
make test
```

The full suite needs the compiler, the WebAssembly linker, Node, Python and
Qt. Run individual targets to narrow a failure.

| Target | Coverage |
| --- | --- |
| `check`, `lint` | Workspace type and ownership checks, or separate lint diagnostics. |
| `test-native`, `test-vm` | Run workspace tests on the selected Blood engine with cached verdicts disabled. |
| `test-parity` | Check generated medication data and compare selected Blood calculations, assessments and differential reviews with the v59 snapshot. |
| `test-qt` | Exercise painting, input, autosave handling, navigation and export with the native library. |
| `test-worksheets` | Exercise treatment and operations forms in the WebAssembly module. |
| `test-flow` | Run workstation, medication, guide, CPR, assessment, import, closure and draft recovery scenarios. |

Tests use synthetic records. Matching the earlier application does not
establish clinical accuracy. The parity scripts build their own small Blood
programs in system temporary directories, outside the workspace. Keep
`TMPDIR` outside the checkout.

## Rebuilding

`make` builds both hosts. `make assets` extracts the offline collections from
the copy under `reference/v59`. The checked-in Blood tables in `lib/calc`
and `lib/reason` are build inputs. No build step modifies the copied v59
files or needs access to the original project. After a compiler change use
`make clean` followed by `make`. Cleaning removes generated binaries, the C
header, the asset pack, the web bundle and the default screenshot. It leaves
the Python environment and autosaves alone.

## Optional Chromium and Linux packaging checks

After `make web`, run the offline file test with a local Playwright installation.
The file test opens a fresh browser context, simulates speech input and keeps
its downloads in a temporary directory. The Pages test uses a loopback HTTP
server, checks phone widths and rotation, exercises touch entry, simulates a wake lock and tests draft recovery through online and offline reloads.
The device test uses an isolated browser, mock manual and fictional local
notes. The PDF test checks all four downloads and the Unicode print fallback.
Install pdftotext to include independent text extraction when available.
The PDF adapter ships the MIT-licensed pdf-lib distribution and its license
from the v59 tree. The icon files are ready to publish as-is.

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser_test.py
python tests/pages_test.py
python tests/device_test.py
python tests/print_test.py
```

Set `CHROMIUM_PATH` to use an existing compatible Chromium executable.
The browser build uses WebAssembly, Canvas 2D and gzip DecompressionStream.
Local-file storage depends on the browser. A warning indicates temporary mode.
Save a JSON copy before moving the file, clearing browser data or closing a temporary session.

For a Linux desktop distribution, run `make native` and then
`python scripts/package-linux.py`. The ZIP includes the compiled Blood
library, assets, Qt host and launch instructions for the build architecture.
The recipient supplies Python and PySide6.
