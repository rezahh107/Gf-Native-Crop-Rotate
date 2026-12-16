#!/bin/sh
# Installable development package, explicit allowlist; no vendor distributions or automatic publication.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
output=${1:-"$root/dist/gf-native-crop-rotate-dev.zip"}
mkdir -p "$(dirname -- "$output")"
output=$(CDPATH= cd -- "$(dirname -- "$output")" && pwd)/$(basename -- "$output")
tmp=$(mktemp -d "$(dirname -- "$output")/.gfncr-package.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
mkdir -p "$tmp/stage/gf-native-crop-rotate/assets/js" "$tmp/stage/gf-native-crop-rotate/languages"
cp "$root/gf-native-crop-rotate.php" "$tmp/stage/gf-native-crop-rotate/"
case "${2:-dev}" in
  dev) cp "$root/README.md" "$tmp/stage/gf-native-crop-rotate/README.md" ;;
  release-preview|release)
    cp "$root/docs/RELEASE_README.md" "$tmp/stage/gf-native-crop-rotate/README.md" ;;
  *) echo "Invalid packaging mode" >&2; exit 1 ;;
esac
if [ "${2:-dev}" = release ]; then
  test -s "$root/LICENSE"
  cp "$root/LICENSE" "$tmp/stage/gf-native-crop-rotate/LICENSE"
  set -- gf-native-crop-rotate/LICENSE
else
  set --
fi
cp "$root/assets/js/handoff.js" "$tmp/stage/gf-native-crop-rotate/assets/js/"
cp "$root/languages/gf-native-crop-rotate-fa_IR.mo" "$tmp/stage/gf-native-crop-rotate/languages/"
export TZ=UTC
if [ "$#" -gt 0 ]; then touch -t 198001010000 "$tmp/stage/gf-native-crop-rotate/LICENSE"; fi
touch -t 198001010000 "$tmp/stage/gf-native-crop-rotate/"*php "$tmp/stage/gf-native-crop-rotate/"*md "$tmp/stage/gf-native-crop-rotate/assets/js/"* "$tmp/stage/gf-native-crop-rotate/languages/"*
(
 cd "$tmp/stage"
 zip -q -X "$tmp/package.zip" \
    gf-native-crop-rotate/gf-native-crop-rotate.php \
    gf-native-crop-rotate/README.md \
    gf-native-crop-rotate/assets/js/handoff.js \
    gf-native-crop-rotate/languages/gf-native-crop-rotate-fa_IR.mo "$@"
)
mv -f "$tmp/package.zip" "$output"
printf 'Created installable package (qualification scope in README): %s\n' "$output"
