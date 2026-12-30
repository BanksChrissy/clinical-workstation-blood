#!/usr/bin/env bash
# Restore the Blood 0.0.26 toolchain in a Debian 13 x86-64 workspace.
# Run with bash Blood_Setup_Debian13.sh as the workspace user.
# Requires a modern x86-64 CPU, libllvm19 and the usual Debian C build tools.
# Optional first argument is a directory of previously downloaded packages.
# Everything installs under the current user's home. Existing tools are kept.
set -euo pipefail
fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $(uname -sm) == 'Linux x86_64' && "$(cut -d. -f1 /etc/debian_version)" == 13 ]] ||
    fail 'This setup targets Debian 13 on x86-64.'
[[ -n ${HOME:-} && $HOME == /* && $HOME != / ]] || fail 'A user home is required.'
for cmd in curl dpkg-deb sha256sum tar gcc ld; do
    command -v "$cmd" >/dev/null || fail "Missing prerequisite: $cmd"
done
[[ -f /usr/lib/x86_64-linux-gnu/libLLVM.so.19.1 ]] || fail 'Install Debian libllvm19 first.'
cache=${1:-}
if [[ -n $cache ]]; then cache=$(cd -- "$cache" && pwd -P); fi
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
cd "$temp"
bin="$HOME/.local/bin"
llvm="$HOME/.local/opt/clang-19"
mkdir -p "$bin" "$HOME/.local/opt"
export PATH="$bin:$PATH"

fetch() {
    local url=$1 digest=$2 file=${1##*/}
    if [[ -n $cache && -f "$cache/$file" ]]; then
        cp -- "$cache/$file" "$file"
    else
        curl -q --proto '=https' -fsSL --retry 3 --connect-timeout 25 --max-time 600 "$url" -o "$file"
    fi
    printf '%s  %s\n' "$digest" "$file" | sha256sum -c -
}

link_tool() {
    local target=$1 link="$bin/$2"
    [[ -x "$target" ]] || fail "Missing $target"
    if [[ -e $link || -L $link ]]; then
        [[ $link -ef $target ]] || fail "Keeping existing $link. Resolve the conflict before retrying."
    else
        ln -s "$target" "$link"
    fi
}

if [[ ! -d $llvm ]]; then
    mkdir llvm
    while read -r name digest; do
        file="${name}_19.1.7-3+b1_amd64.deb"
        fetch "https://deb.debian.org/debian/pool/main/l/llvm-toolchain-19/$file" "$digest"
        dpkg-deb -x "$file" llvm
    done <<'DEBS'
clang-19 bbb74458d782b7792b61b0eed92746df5e6d033778c045cf8c2b3835b7c4efc4
libclang-common-19-dev 4018e40e2d4144fe38c45822e68cca63c1bf6c7872c3073ebb262ad4b2f9b8bc
libclang-cpp19 a7d2b6df51050834f6ea5c0d5e34869c2298b0bcdaa91eff17ba3db2cd545c47
lld-19 756a805e8811d527dd2b5417f016c9342b8631fa9c1ddcd56265c13ae33bf3a4
DEBS
    mv -Tn llvm "$llvm"
fi
for name in clang clang++ clang-19 ld.lld wasm-ld; do
    link_tool "$llvm/usr/lib/llvm-19/bin/$name" "$name"
done
link_tool "$bin/wasm-ld" wasm-ld-19
link_tool "$bin/ld.lld" ld.lld-19
clang --version
wasm-ld --version

if [[ ! -e "$HOME/.blood" && ! -L "$HOME/.blood" ]]; then
    base=https://github.com/anomalyco/blood/releases/download/v0.0.26
    archive=blood-0.0.26-linux-x86_64.tar.gz
    fetch https://raw.githubusercontent.com/anomalyco/blood/v0.0.26/tools/install/install.sh 274a4dcb8b763c0f565110f77aa764f26b1d46dd071cbed569ecf195ede8adb3
    fetch "$base/SHA256SUMS.txt" 52d9e93dadad7a858957e3ec37fc831cbd6251f8b777c04eb5026dcd41285f61
    fetch "$base/$archive" 48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6
    sh install.sh --root "$HOME/.blood" --repo anomalyco/blood --version 0.0.26 \
        --archive "$archive" --checksums SHA256SUMS.txt
fi
[[ -x "$HOME/.blood/bin/blood" ]] || fail 'Existing ~/.blood installation is incomplete.'
[[ $("$HOME/.blood/bin/blood" --version) == "blood 0.0.26 "* ]] ||
    fail 'Keeping a different default version of Blood. This script targets 0.0.26.'
link_tool "$HOME/.blood/bin/blood" blood
link_tool "$HOME/.blood/bin/blood-dev" blood-dev
blood --version
blood new smoke
cd smoke
blood check
blood lint
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native
BLOOD_NO_VERDICT_CACHE=1 blood test --engine vm
blood build --release -o ../smoke-native
[[ $(../smoke-native) == 'hello from smoke' ]] || fail 'Unexpected native output.'
blood build smoke.main --target wasm32-wasip1 -o ../smoke.wasm
if command -v node >/dev/null; then
    output=$(node --no-warnings - <<'JS'
const wasi = new (require('node:wasi').WASI)({version:'preview1', returnOnExit:true})
const moduleBytes = require('node:fs').readFileSync('../smoke.wasm')
const instance = new WebAssembly.Instance(new WebAssembly.Module(moduleBytes), wasi.getImportObject())
process.exitCode = wasi.start(instance)
JS
)
    [[ $output == 'hello from smoke' ]] || fail 'Unexpected WebAssembly output.'
    echo 'WebAssembly execution passed.'
fi
echo 'Blood checks, tests, native execution and WebAssembly build passed.'
echo 'If needed in a new shell, run  export PATH="$HOME/.local/bin:$PATH"'
