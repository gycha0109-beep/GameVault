#!/bin/sh
# TEST_ONLY — isolated own-game launch probe, no production use
set -eu
[ "${GAMEVAULT_TEST_ONLY:-}" = 1 ] || exit 64
[ "$(id -u)" -ne 0 ] || exit 65
test -f /game/OwnedPuzzle.TEST_ONLY.exe
test -f /opt/proton/proton
umask 077
export DISPLAY=:91
export XDG_RUNTIME_DIR=/tmp/gamevault-test-runtime
export WINEPREFIX="$HOME/.gamevault-test-only-prefix"
export GAMEID=umu-default
export PROTONPATH=/opt/proton
export PROTONFIXES_DISABLE=1
unset UMU_LOG
mkdir -p "$XDG_RUNTIME_DIR" "$WINEPREFIX"
chmod 700 "$XDG_RUNTIME_DIR"
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp >/tmp/gv-xvfb.log 2>&1 &
display_pid=$!
game_pid=
cleanup() {
    if [ -n "$game_pid" ]; then kill "$game_pid" 2>/dev/null || true; fi
    kill "$display_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
i=0
until xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; do
  i=$((i+1)); [ "$i" -lt 20 ] || { cat /tmp/gv-xvfb.log; exit 66; }; sleep 1
done
printf 'TEST_ONLY_X11_READY\n'
timeout 240 umu-run /game/OwnedPuzzle.TEST_ONLY.exe >/tmp/gv-umu.log 2>&1 &
game_pid=$!
i=0
while [ "$i" -lt 240 ]; do
    window="$(xdotool search --onlyvisible --name 'GameVault TEST_ONLY - owned puzzle' 2>/dev/null | head -n 1 || true)"
    if [ -n "$window" ]; then
        printf 'TEST_ONLY_GAME_WINDOW=%s\n' "$window"
        xdotool getwindowname "$window"
        xdotool getwindowgeometry "$window"
        printf 'TEST_ONLY_WINDOWS_GAME_WINDOW_VISIBLE\n'
        exit 0
    fi
    if ! kill -0 "$game_pid" 2>/dev/null; then
        cat /tmp/gv-umu.log
        wait "$game_pid" || exit $?
        exit 67
    fi
    i=$((i+1)); sleep 1
done
tail -n 80 /tmp/gv-umu.log
exit 68
