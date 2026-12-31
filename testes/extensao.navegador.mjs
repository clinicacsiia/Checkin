// Extensão "Preencher Klingo" numa tela de mentira com os mesmos títulos, dados inventados e servidor SIMULADO. Falha se houver erro no console.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), ext = path.join(raiz, 'extensao');
// o arquivo que o painel entrega é igual à pasta
for (const nome of readdirSync(ext)) assert.equal(execFileSync('unzip', ['-p', path.join(raiz, 'painel', 'extensao-csi.zip'), nome]).toString(), readFileSync(path.join(ext, nome), 'utf8'), nome + ' desatualizado no zip');

const ficha = { nome: 'PESSOA DE TESTE', cpf: '52998224725', nascimento: '1990-05-20', sexo: 'F', mae: 'MAE DE TESTE', email: 'teste@exemplo.com', celular: '71900000000', cep: '40000000', endereco: 'RUA DE TESTE', numero: '1', bairro: 'CENTRO', cidade: 'SALVADOR', uf: 'BA', convenio: 'OPERADORA DE TESTE', matricula: '123' };
const c = (t, extra = '') => `<div class="col"><label>${t}</label><input ${extra}></div>`;
const klingo = `<div>Operadora / Plano</div>${c('Operadora / Plano')}${c('Número da Matrícula')}${c('Nome')}${c('Prontuário')}${c('e-mail')}
<div><label>Sexo</label><select><option value="">-</option><option value="1">Masculino</option><option value="2">Feminino</option></select></div>${c('Data de Nascimento', 'type="date"')}${c('CEP')}${c('CPF')}${c('Endereço')}${c('Nome da Mãe')}${c('Número')}
<div><label>Celular</label><div><button type="button">BR</button><input></div></div><div><label>UF</label><select><option value=""></option><option value="BA">Bahia</option></select></div>${c('Cidade')}${c('Bairro', 'disabled')}`;

const browser = await chromium.launch();
const erros = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => erros.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await page.setContent(klingo); await page.addScriptTag({ path: path.join(ext, 'preencher.js') });
  const r = await page.evaluate((d) => window.preencherKlingo(d), ficha);
  assert.deepEqual(r.faltaram, []); assert.deepEqual(r.travados, ['Bairro']); assert.equal(r.preenchidos.length, 13);
  const v = await page.$$eval('input, select', (l) => l.map((x) => x.value));
  assert.deepEqual(v, ['', '123', 'PESSOA DE TESTE', '', 'teste@exemplo.com', '2', '1990-05-20', '40000-000', '529.982.247-25', 'RUA DE TESTE', 'MAE DE TESTE', '1', '(71) 90000-0000', 'BA', 'SALVADOR', '']);
  // outra pessoa aberta no Klingo: não mexe em nada
  await page.setContent(klingo); await page.addScriptTag({ path: path.join(ext, 'preencher.js') });
  await page.locator('label:text-is("CPF") + input').fill('390.533.447-05');
  assert.deepEqual(await page.evaluate((d) => window.preencherKlingo(d), ficha), { outroPaciente: true });
  assert.equal(await page.locator('label:text-is("Nome") + input').inputValue(), '');

  // a janelinha: entrar, listar e preencher
  const pop = await browser.newPage();
  pop.on('pageerror', (e) => erros.push(e.message)); pop.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await pop.addInitScript(() => {
    const s = {};
    window.chrome = { storage: { session: { get: async () => s, set: async (o) => Object.assign(s, o), remove: async (k) => { delete s[k]; } } }, tabs: { query: async () => [{ id: 1 }] },
      scripting: { executeScript: async () => [{ result: { preenchidos: ['Nome'], faltaram: [], travados: [] } }] } };
  });
  await pop.route('**/functions/v1/checkin-painel', (route) => { const b = JSON.parse(route.request().postData());
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b.acao === 'entrar' ? { ok: true, token: 'tk' } : { ok: true, fichas: [{ id: 'f1', status: 'nova', senha: 9, criada_em: '2026-12-31T12:00:00Z', dados: ficha }] }) }); });
  await pop.goto(pathToFileURL(path.join(ext, 'popup.html')).href);
  await pop.locator('input[name=cpf]').pressSequentially('52998224725'); await pop.locator('input[name=nasc]').pressSequentially('20051990'); await pop.getByRole('button', { name: 'Entrar' }).click();
  await pop.getByRole('button', { name: /Senha 9/ }).click();
  await pop.getByText('1 campos preenchidos').waitFor();
  assert.match(await pop.locator('#aviso').innerText(), /Preencha na mão: Operadora \/ Plano/);
  if (process.env.PRINT) await pop.locator('body').screenshot({ path: process.env.PRINT });
  assert.deepEqual(erros, [], 'erros no console: ' + erros.join(' | '));
  console.log('PASS extensão: preenche pelos títulos, para se o CPF for de outra pessoa');
} finally { await browser.close(); }
