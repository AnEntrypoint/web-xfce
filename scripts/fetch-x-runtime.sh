set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
cd "$tmp"
apt-get download xvfb
for deb in ./*.deb; do dpkg -x "$deb" "$root/.xroot"; done
cd "$root"
rm -rf "$tmp"
echo "X runtime ready in $root/.xroot"
