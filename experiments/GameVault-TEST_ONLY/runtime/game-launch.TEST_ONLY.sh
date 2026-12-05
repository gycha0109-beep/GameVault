#!/bin/sh
# TEST_ONLY — 테스트 전용 / 운영 배포 금지
set -eu
[ "${GAMEVAULT_TEST_ONLY:-}" = 1 ] || exit 64
[ "$(id -u)" -ne 0 ] || exit 65
[ "$#" -eq 1 ] || exit 64
case "$1" in /*|*..*|*:*|*\\*) exit 64;; esac
game="/game/$1"
[ -f "$game" ] && [ ! -L "$game" ] || exit 66
[ -d /opt/proton ] && [ -w /state ] || exit 66
export HOME=/state
export WINEPREFIX=/state/wine-prefix
export PROTONPATH=/opt/proton
export GAMEID=umu-default
mkdir -p "$WINEPREFIX"
cd "$(dirname "$game")"
exec umu-run "$game"
