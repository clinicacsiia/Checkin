// FLUXOGRAMA: entrada (tools/exportar-glb.fonte.js + three.js fixo) -> validação (esbuild junta) -> lógica (Chromium abre a página e exporta) -> saída (3d/clinica-csi.glb)
// Versão 1.0 — 04/12/2026 / Mudança: primeira versão. Rodar quando o cenário mudar: node tools/exportar-glb.mjs (precisa de Playwright e rede para o npm).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'glb-'));
execSync('npm init -y >/dev/null && npm i three@0.187.0 esbuild >/dev/null 2>&1', { cwd: tmp, stdio: 'inherit', shell: '/bin/bash' });
mkdirSync(path.join(tmp, 'tools')); mkdirSync(path.join(tmp, 'js'));
copyFileSync(path.join(raiz, 'tools/exportar-glb.fonte.js'), path.join(tmp, 'tools/exportar-glb.fonte.js'));
copyFileSync(path.join(raiz, 'js/cenario-clinica.fonte.js'), path.join(tmp, 'js/cenario-clinica.fonte.js'));
execSync('./node_modules/.bin/esbuild tools/exportar-glb.fonte.js --bundle --format=iife --outfile=pacote.js', { cwd: tmp, stdio: 'inherit' });
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x').pathname;
  if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><script src="/pacote.js"></script>'); }
  if (u === '/pacote.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(readFileSync(path.join(tmp, 'pacote.js'))); }
  const f = path.join(raiz, u.slice(1)); if (!f.startsWith(path.join(raiz, 'img')) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage(); const erros = [];
  page.on('pageerror', (e) => erros.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await page.goto(`http://127.0.0.1:${servidor.address().port}/`);
  const b64 = await page.evaluate(() => window.__exportar());
  if (erros.length) throw new Error('erros na página: ' + erros.join(' | '));
  mkdirSync(path.join(raiz, '3d'), { recursive: true });
  writeFileSync(path.join(raiz, '3d/clinica-csi.glb'), Buffer.from(b64, 'base64'));
  console.log('ok: 3d/clinica-csi.glb');
} finally { await browser.close(); servidor.close(); }
