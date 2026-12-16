#!/bin/sh
# Shared source/ZIP contract; cannot prove installed WordPress/GF integration.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
for tool in php node python3 zip unzip diff cmp mktemp; do
    command -v "$tool" >/dev/null 2>&1 || { echo "Missing required tool: $tool" >&2; exit 1; }
done
php -r 'if (PHP_VERSION_ID < 80200) { fwrite(STDERR, "PHP 8.2+ required\n"); exit(1); }'
find . -name '*.php' -type f -not -path './vendor/*' -exec sh -c 'for file do php -l "$file" || exit "$?"; done' sh {} +
node --check assets/js/handoff.js
php tests/smoke.php
node tests/editor_contract.cjs
python3 tests/native_upload_http.py
for runtime_dir in includes; do
    if [ -d "$runtime_dir" ] && [ -n "$(find "$runtime_dir" -type f -print -quit)" ]; then
        echo "Unexpected unpackaged runtime source in $runtime_dir" >&2; exit 1
    fi
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
printf '%s\n' 'assets/js/handoff.js' > "$tmp/expected-assets"
find assets -type f -print | LC_ALL=C sort > "$tmp/actual-assets"
diff -u "$tmp/expected-assets" "$tmp/actual-assets"
printf '%s\n' 'languages/gf-native-crop-rotate-fa_IR.mo' 'languages/gf-native-crop-rotate-fa_IR.po' > "$tmp/expected-languages"
find languages -type f -print | LC_ALL=C sort > "$tmp/actual-languages"
diff -u "$tmp/expected-languages" "$tmp/actual-languages"
python3 - <<'PYVERIFY'
import gettext, json, re
from pathlib import Path
base=Path('languages/gf-native-crop-rotate-fa_IR')
source=Path('gf-native-crop-rotate.php').read_text(encoding='utf-8')
keys=set(re.findall(r"(?:esc_html_e|esc_html__|__)\( '([^']+)', 'gf-native-crop-rotate' \)",source))
po=dict((json.loads(k),json.loads(v)) for k,v in re.findall(r'^msgid (.+)\nmsgstr (.+)$',base.with_suffix('.po').read_text(encoding='utf-8'),re.M))
with base.with_suffix('.mo').open('rb') as f: mo=gettext.GNUTranslations(f)
assert keys and set(po)-{''}==keys and set(mo._catalog)-{''}==keys
assert all(po[k] and po[k]!=k and mo.gettext(k)==po[k] for k in keys)
version = re.search(r'(?m)^\s*\*\s*Version:\s*(\S+)\s*
print('Persian translation catalog PASS',len(keys),'strings')
PYVERIFY
sh scripts/package.sh "$tmp/plugin.zip"
sh scripts/package.sh "$tmp/plugin-again.zip"
cmp "$tmp/plugin.zip" "$tmp/plugin-again.zip"
unzip -tq "$tmp/plugin.zip" >/dev/null
unzip -Z1 "$tmp/plugin.zip" | LC_ALL=C sort > "$tmp/actual"
printf '%s\n' \
    'gf-native-crop-rotate/README.md' \
    'gf-native-crop-rotate/assets/js/handoff.js' \
    'gf-native-crop-rotate/gf-native-crop-rotate.php' \
    'gf-native-crop-rotate/languages/gf-native-crop-rotate-fa_IR.mo' > "$tmp/expected"
diff -u "$tmp/expected" "$tmp/actual"
for path in README.md gf-native-crop-rotate.php assets/js/handoff.js languages/gf-native-crop-rotate-fa_IR.mo; do
  unzip -p "$tmp/plugin.zip" "gf-native-crop-rotate/$path" | cmp - "$path"
done
printf 'Source, stub contract and prototype package PASS (NOT WP/GF integration).\n'
, source).group(1)
assert re.findall(r"wp_enqueue_script\(\s*'gfncr-handoff'.*?,\s*'([^']+)'\s*,\s*true\s*\)", source)==[version]
assert mo.info()['project-id-version']=='GF Native Crop & Rotate '+version
assert ('Project-Id-Version: GF Native Crop & Rotate '+version+'\\n') in base.with_suffix('.po').read_text(encoding='utf-8')
print('Version metadata and asset cache PASS',version)
print('Persian translation catalog PASS',len(keys),'strings')
PYVERIFY
sh scripts/package.sh "$tmp/plugin.zip"
sh scripts/package.sh "$tmp/plugin-again.zip"
cmp "$tmp/plugin.zip" "$tmp/plugin-again.zip"
unzip -tq "$tmp/plugin.zip" >/dev/null
unzip -Z1 "$tmp/plugin.zip" | LC_ALL=C sort > "$tmp/actual"
printf '%s\n' \
    'gf-native-crop-rotate/README.md' \
    'gf-native-crop-rotate/assets/js/handoff.js' \
    'gf-native-crop-rotate/gf-native-crop-rotate.php' \
    'gf-native-crop-rotate/languages/gf-native-crop-rotate-fa_IR.mo' > "$tmp/expected"
diff -u "$tmp/expected" "$tmp/actual"
for path in README.md gf-native-crop-rotate.php assets/js/handoff.js languages/gf-native-crop-rotate-fa_IR.mo; do
  unzip -p "$tmp/plugin.zip" "gf-native-crop-rotate/$path" | cmp - "$path"
done
printf 'Source, stub contract and prototype package PASS (NOT WP/GF integration).\n'
