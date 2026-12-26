#!/usr/bin/env bash
# ./build.sh        builds dist/ (page, psx.wasm, gba.wasm, unpack.wasm, menu.wasm, server)
# ./build.sh test   first runs blood test, check and lint in every package
set -euo pipefail
cd "$(dirname "$0")"

mode="${1:-}"
if [ "$#" -gt 1 ] || { [ "$mode" != "" ] && [ "$mode" != "test" ]; }; then
    echo "usage: ./build.sh [test]" >&2
    exit 2
fi

wasm() { # package output
    (cd "$1" && blood build "$1" --release --opt 3 --target wasm32-unknown-unknown --emit cdylib -o "../$2")
}

if [ "$mode" = "test" ]; then
    for pkg in psx gba unpack menu server; do
        echo "== $pkg"
        # Only our own files: the packages from outside have their own style.
        (cd "$pkg" && blood test && blood check && find . -type f -name '*.blood' ! -name package.blood ! -name workspace.blood ! -path '*/.blood/*' -exec blood lint {} +)
    done
fi

mkdir -p dist
for pkg in psx gba menu; do
    wasm "$pkg" "dist/$pkg.wasm"
done
(cd unpack && blood build wasm --release --opt 3 --target wasm32-unknown-unknown --emit cdylib -o ../dist/unpack.wasm)
(cd server && blood build server.main --release -o ../dist/server)
cp web/index.html web/app.css web/app.js web/menu.js web/worker.js web/worklet.js web/unpack.js web/gl.js web/og.png web/icon.png web/touch.png web/fonts/* dist/
echo "built dist/"
