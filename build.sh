#!/usr/bin/env bash
# ./build.sh        builds dist/ (page, psx.wasm, gba.wasm, unpack.wasm, menu.wasm if menu/ exists, server)
# ./build.sh test   first runs blood test, check and lint in every package
#
# A console uses its real core when <console>/surface.blood exists, and the stand-in until then.
# SOON="psx" makes the page say that console is not ready yet.
# STANDIN="psx gba" forces the stand-in for those consoles.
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

real() { # console
    [ -f "$1/surface.blood" ] && [[ " ${STANDIN:-} " != *" $1 "* ]]
}

if [ "$mode" = "test" ]; then
    for pkg in psx gba unpack menu standin server; do
        if [ -z "$(find "$pkg" -maxdepth 3 -name '*.blood' ! -name package.blood ! -path '*/.blood/*' 2>/dev/null)" ]; then
            echo "== $pkg: no source yet, nothing to test"
            continue
        fi
        echo "== $pkg"
        # Only our own files: the packages from outside have their own style.
        (cd "$pkg" && blood test && blood check && find . -type f -name '*.blood' ! -name package.blood ! -name workspace.blood ! -path '*/.blood/*' -exec blood lint {} +)
    done
fi

mkdir -p dist
: > dist/cores.txt
for console in psx gba; do
    if real "$console"; then
        wasm "$console" "dist/$console.wasm"
        echo "$console: real core" >> dist/cores.txt
    else
        wasm standin "dist/$console.wasm"
        echo "$console: STAND-IN (no emulation; $console/surface.blood missing or STANDIN set)" >> dist/cores.txt
    fi
done
(cd unpack && blood build wasm --release --opt 3 --target wasm32-unknown-unknown --emit cdylib -o ../dist/unpack.wasm)
rm -f dist/menu.wasm
if [ -f menu/surface.blood ]; then
    wasm menu dist/menu.wasm
    echo "menu: menu/" >> dist/cores.txt
else
    echo "menu: none, the page uses its plain HTML screens" >> dist/cores.txt
fi
(cd server && blood build server.main --release -o ../dist/server)
cp web/index.html web/app.css web/app.js web/menu.js web/worker.js web/worklet.js web/unpack.js web/og.png web/icon.png web/touch.png web/fonts/* dist/
cp psx/bios/LICENSE dist/OpenBIOS-LICENSE.txt
sed -i "s/data-soon=\"\"/data-soon=\"${SOON:-}\"/" dist/index.html
echo "built dist/"
cat dist/cores.txt
