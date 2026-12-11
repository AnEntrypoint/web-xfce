set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
cd "$tmp"
apt-get download xvfb x11vnc libvncserver1 libvncclient1 novnc
for deb in ./*.deb; do dpkg -x "$deb" "$root/.xroot"; done
rm -rf "$root/web/vendor/novnc"
mkdir -p "$root/web/vendor/novnc"
cp -r "$root/.xroot/usr/share/novnc/core" "$root/.xroot/usr/share/novnc/vendor" "$root/web/vendor/novnc/"
cd "$root"
rm -rf "$tmp"
echo "x runtime ready in $root/.xroot"
