#!/usr/bin/env bash
# Starts an accessibility bus without AppArmor mediation and points org.a11y.Bus at it.
# Needs dbus-daemon, a session bus at $RUN/bus, python3 with dbus-next on PYLIB, and write access to $RUN/at-spi.
set -euo pipefail
RUN="${RUN:?set RUN to the session runtime dir}"
PYLIB="${PYLIB:?set PYLIB to a directory holding dbus-next}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STATE="${STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/web-xfce-a11y}"
mkdir -p "$STATE"
A11Y="unix:path=$RUN/at-spi/bus_2"
sed -e 's|<type>accessibility</type>|<type>accessibility</type>\n  <apparmor mode="disabled"/>|' \
    -e "s|<listen>.*</listen>|<listen>$A11Y</listen>|" \
    /usr/share/defaults/at-spi2/accessibility.conf > "$STATE/accessibility-noapparmor.conf"
rm -f "$RUN/at-spi/bus_2"
dbus-daemon --config-file="$STATE/accessibility-noapparmor.conf" --nofork --address="$A11Y" > "$STATE/a11y-daemon.log" 2>&1 &
sleep 2
for pid in $(pgrep -f at-spi-bus-launcher || true) $(pgrep -f "accessibility-noapparmor.conf|/usr/bin/dbus-daemon --config-file=/usr/share/defaults/at-spi2" || true); do kill "$pid" 2>/dev/null || true; done
sleep 1
PYTHONPATH="$PYLIB" python3 "$HERE/org_a11y_bus.py" "$A11Y" > "$STATE/org-a11y-bus.log" 2>&1 &
sleep 3
gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress
