#!/bin/sh
# TEST_ONLY — standalone Wine probe with existing container isolation
set -eu
[ "${GAMEVAULT_TEST_ONLY:-}" = 1 ] || exit 64
[ "$(id -u)" -ne 0 ] || exit 65
test -f /game/OwnedPuzzle.TEST_ONLY.exe
export DISPLAY=:91
export WINEARCH=win64
export WINEPREFIX="$HOME/.gamevault-wine-test-only"
export WINEDEBUG=-all
umask 077
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp >/tmp/gv-xvfb.log 2>&1 &
display_pid=$!
game_pid=
cleanup() {
    [ -z "$game_pid" ] || kill "$game_pid" 2>/dev/null || true
    timeout 10 wineserver -k >/dev/null 2>&1 || true
    kill "$display_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
i=0
until xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; do
    i=$((i+1)); [ "$i" -lt 20 ] || exit 66
    sleep 1
done
printf 'TEST_ONLY_X11_READY\n'
WINEDLLOVERRIDES="mscoree,mshtml=" timeout 90 wineboot -u >/tmp/gv-wineboot.log 2>&1 || { cat /tmp/gv-wineboot.log; exit 67; }
timeout 120 wine msiexec /i /usr/share/wine/mono/wine-mono-9.4.0-x86.msi /qn >/tmp/gv-mono.log 2>&1 || { cat /tmp/gv-mono.log; exit 68; }
printf 'TEST_ONLY_MONO_INSTALL_RETURNED_SUCCESS\n'
timeout 120 wine /game/OwnedPuzzle.TEST_ONLY.exe >/tmp/gv-wine.log 2>&1 &
game_pid=$!
i=0
while [ "$i" -lt 90 ]; do
    window="$(xdotool search --onlyvisible --name 'GameVault TEST_ONLY - owned puzzle' 2>/dev/null | head -n 1 || true)"
    if [ -n "$window" ]; then
        xdotool getwindowname "$window"
        xdotool getwindowgeometry "$window"
        printf 'TEST_ONLY_WINDOWS_GAME_WINDOW_VISIBLE\n'
        exit 0
    fi
    if ! kill -0 "$game_pid" 2>/dev/null; then
        cat /tmp/gv-wine.log
        wait "$game_pid" || exit $?
        exit 69
    fi
    i=$((i+1)); sleep 1
done
tail -n 60 /tmp/gv-wine.log
exit 70
