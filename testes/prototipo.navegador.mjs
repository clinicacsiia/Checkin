// Percorre o protótipo (integração simulada, dados fictícios): identificação com erro e com acerto, marcações,
// correção do celular e do nome da mãe, confirmação e tela final. Falha se houver erro no console da página.
// Uso: npm test (dentro de testes/). Screenshots em testes/saida/ (fora do git).
import { createRequire } from 'node:module';
// require (e não import) para achar também o Playwright instalado globalmente (NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const saida = path.join(raiz, 'testes', 'saida');
mkdirSync(saida, { recursive: true });

// Serve o site por http (módulos ES, como a cena 3D, não carregam por file://). O servidor morre junto com o teste.
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const servidor = http.createServer((req, res) => {
  const f = path.join(raiz, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html');
  if (!f.startsWith(raiz) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${servidor.address().port}/`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const erros = [];
page.on('pageerror', (e) => erros.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
const foto = (n) => page.screenshot({ path: path.join(saida, n + '.png'), fullPage: true });
const titulo = () => page.locator('h1').first().innerText();

try {
  await page.goto(base + 'index.html?modo=simulado');
  assert.match(await titulo(), /check-in/i);
  assert.ok(await page.locator('#faixaTeste').isVisible(), 'faixa de teste visível');
  await foto('1-inicio');

  await page.getByRole('button', { name: 'Começar' }).click();
  assert.match(await titulo(), /Quem está chegando/);

  // CPF inválido
  await page.fill('#f-cpf', '11111111111');
  await page.fill('#f-nasc', '20051990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('.ck-erro').innerText(), /CPF/);

  // máscara + nascimento errado = mesma mensagem de "não encontrado"
  await page.fill('#f-cpf', '');
  await page.type('#f-cpf', '52998224725');
  assert.equal(await page.inputValue('#f-cpf'), '529.982.247-25');
  await page.fill('#f-nasc', '');
  await page.type('#f-nasc', '01011990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Não encontramos esse CPF').waitFor();

  await page.fill('#f-nasc', '');
  await page.type('#f-nasc', '20051990');
  await foto('2-identificacao');
  await page.getByRole('button', { name: 'Continuar' }).click();
  // responsável com filhos: pergunta quem vai ser atendido (antes de qualquer dado)
  await page.getByRole('heading', { name: 'Quem vai ser atendido?' }).waitFor();
  assert.match(await page.locator('main').innerText(), /Filha/);
  assert.doesNotMatch(await page.locator('main').innerText(), /Silva|\d{3}\.\d{3}/, 'só o primeiro nome da criança, nada de CPF');
  await foto('2b-quem');
  await page.getByRole('button', { name: /Eu mesmo/ }).click();
  await page.getByText('Estas são as suas marcações').waitFor();
  assert.equal(await page.locator('.ck-op[aria-checked="true"]').count(), 2);
  await foto('3-marcacoes');

  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await titulo(), /Confira seus dados/);
  assert.ok(await page.locator('.ck-badge.vencida').isVisible(), 'carteirinha vencida sinalizada');
  assert.doesNotMatch(await page.locator('main').innerText(), /\bnull\b/);
  await foto('4-conferir');

  // corrigir contato: celular inválido, depois válido
  await page.getByRole('button', { name: 'Corrigir Contato' }).click();
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '7133334444');
  await page.getByRole('button', { name: 'Salvar' }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /Celular/);
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '71988887777');
  assert.equal(await page.inputValue('#f-celular'), '(71) 98888-7777');
  assert.equal(await page.locator('.ck-campo .msg').count(), 0, 'erro some ao digitar');
  await foto('5-corrigir');
  await page.getByRole('button', { name: 'Salvar' }).click();

  // nome da mãe é só da recepção; RG: a simulação faz o Klingo "não gravar"
  await page.getByRole('button', { name: 'Corrigir Dados pessoais' }).click();
  assert.equal(await page.locator('#f-cpf').getAttribute('readonly'), '');
  assert.equal(await page.locator('#f-mae').getAttribute('readonly'), null, 'nome da mãe é editável');
  await page.fill('#f-rg', '1234567');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('2 alterações para enviar').waitFor();

  await page.getByRole('button', { name: 'Revisar e confirmar' }).click();
  const confirmar = page.getByRole('button', { name: 'Confirmar check-in' });
  assert.ok(await confirmar.isDisabled(), 'sem aceite não confirma');
  await page.getByRole('checkbox').check();
  await foto('6-confirmar');
  await confirmar.click();

  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  assert.match(await page.locator('main').innerText(), /Atualizado no cadastro: Celular/);
  assert.match(await page.locator('main').innerText(), /recepção vai conferir com você: RG/);
  assert.doesNotMatch(await page.locator('main').innerText(), /\bnull\b/);
  await foto('7-pronto');

  // outro filho na mesma sessão: criança com cadastro e criança sem cadastro no sistema
  await page.getByRole('button', { name: 'Atender outro filho' }).click();
  await page.getByRole('heading', { name: 'Quem vai ser atendido?' }).waitFor();
  await page.getByRole('button', { name: /Filho\b/ }).click();
  await page.getByText('Não encontramos o cadastro dessa criança').waitFor();
  await page.getByRole('button', { name: /Filha/ }).click();
  await page.getByText('Estas são as suas marcações').waitFor();
  assert.match(await page.locator('main').innerText(), /Olá, Filha!/);
  assert.match(await page.locator('main').innerText(), /CONSULTA PEDIÁTRICA/);
  await foto('8-filha');
  await page.getByRole('button', { name: 'Trocar paciente' }).click();
  await page.getByRole('heading', { name: 'Quem vai ser atendido?' }).waitFor();
  await page.getByRole('button', { name: 'Não sou eu' }).click();
  assert.match(await titulo(), /Faça seu check-in/);

  // Caminho sem pendências: tela verde com a cena 3D (WebGL por software no teste)
  await page.getByRole('button', { name: 'Começar' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();          // protótipo: vazio usa o paciente de teste
  await page.getByRole('button', { name: /Eu mesmo/ }).click();
  await page.getByText('Olá,').waitFor();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Está tudo certo' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  await page.locator('.ck-cena.verde canvas').waitFor({ timeout: 15000 });
  assert.ok(await page.locator('.ck-cena.verde.com3d').count(), 'cena 3D no ar');
  await page.waitForTimeout(2500);
  await foto('8-pronto-3d');
  assert.equal(await page.locator('.ck-cena.verde canvas').getAttribute('aria-hidden'), 'true');
  await page.getByRole('button', { name: 'Concluir' }).click();
  assert.equal(await page.locator('canvas').count(), 0, 'canvas removido ao sair da tela');

  // Com "reduzir movimento", a cena 3D não carrega (fica só a ilustração leve)
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Começar' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: /Eu mesmo/ }).click();
  await page.getByText('Olá,').waitFor();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Está tudo certo' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.locator('canvas').count(), 0, 'sem 3D com reduzir movimento');

  // Cenário 3D reutilizável: abre, aceita uma imagem num espaço e o arquivo .glb existe
  await page.goto(base + 'cenario3d.html');
  await page.locator('#palco canvas').waitFor({ timeout: 20000 });
  await page.setInputFiles('#arq', path.join(raiz, 'img/marca/logo-desenvoar.jpg'));
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#erro').innerText(), '', 'imagem aceita no espaço');
  assert.ok(existsSync(path.join(raiz, '3d/clinica-csi.glb')), '.glb salvo');
  await page.screenshot({ path: path.join(saida, '9-cenario3d.png') });

  assert.deepEqual(erros, [], 'erros no console');
  console.log('ok: protótipo percorrido sem erro. Screenshots em testes/saida/');
} finally {
  await browser.close();
  servidor.close();
}
