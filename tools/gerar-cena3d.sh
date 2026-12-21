#!/usr/bin/env bash
# FLUXOGRAMA: entrada (js/cena3d.fonte.js + three.js fixo) -> validação (versão fixa) -> lógica (esbuild: junta e minifica só o que a cena usa) -> saída (js/cena3d.js)
# Versão 1.0 — 04/12/2026 / Mudança: primeira versão. Rodar só quando a cena mudar. O site em si continua sem build.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
(cd "$TMP" && npm init -y >/dev/null && npm i three@0.187.0 esbuild >/dev/null 2>&1)
cp js/cena3d.fonte.js "$TMP/entrada.js"
(cd "$TMP" && ./node_modules/.bin/esbuild entrada.js --bundle --minify --format=esm --target=es2020 --legal-comments=none --outfile=saida.js)
{ sed -n '1,/^ \*\//p' js/cena3d.fonte.js; echo '/* three.js 0.187.0 (MIT) embutido e minificado. Gerado por tools/gerar-cena3d.sh: não edite aqui, edite js/cena3d.fonte.js. */'; cat "$TMP/saida.js"; } > js/cena3d.js
ls -la js/cena3d.js
