#!/usr/bin/env bash
# FLUXOGRAMA: entrada (js/cenario-clinica.fonte.js + three.js fixo) -> validação (versão fixa) -> lógica (esbuild junta e minifica só o que o cenário usa) -> saída (js/cenario-clinica.js)
# Versão 1.0 — 04/12/2026 / Mudança: primeira versão. Rodar só quando o cenário mudar. O site em si continua sem build.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
(cd "$TMP" && npm init -y >/dev/null && npm i three@0.187.0 esbuild >/dev/null 2>&1)
cp js/cenario-clinica.fonte.js "$TMP/entrada.js"
(cd "$TMP" && ./node_modules/.bin/esbuild entrada.js --bundle --minify --format=esm --target=es2020 --legal-comments=none --outfile=saida.js)
{ sed -n '1,/^ \*\//p' js/cenario-clinica.fonte.js; echo '/* three.js 0.187.0 (MIT) embutido e minificado. Gerado por tools/gerar-cenario.sh: não edite aqui, edite js/cenario-clinica.fonte.js. */'; cat "$TMP/saida.js"; } > js/cenario-clinica.js
ls -la js/cenario-clinica.js
