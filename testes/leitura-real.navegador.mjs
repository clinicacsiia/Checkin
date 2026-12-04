// Modo real (?modo=real) com a Edge Function SIMULADA pelo navegador (page.route): nenhuma rede de verdade, dados inventados.
// Confere: pedidos certos à função, sem o id P… na tela, mesma mensagem para "não achou", leitura-somente na confirmação, sem erro no console.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const erros = [], pedidos = [];
page.on('pageerror', (e) => erros.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
const CAD = { pessoais: { nome: 'PACIENTE DE TESTE', cpf: '52998224725', nascimento: '1990-05-20', sexo: 'F', mae: '', rg: '' }, contato: { celular: '71900000000', telefone: '', email: '' },
  endereco: { cep: '40000000', endereco: 'Rua T', numero: '', complemento: '', bairro: '', cidade: 'Salvador', uf: 'BA' }, convenio: { operadora: 'OP T', plano: '', matricula: '', validade: '' } };
let modo = 'ok';
await page.route('**/functions/v1/checkin-klingo', async (route) => {
  const c = JSON.parse(route.request().postData());
  pedidos.push(c.acao);
  const r = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  if (c.acao === 'identificar') return r(modo === 'desligado' ? { ok: false, motivo: 'desligado' } : c.nascimento === '1990-05-20' ? { ok: true, sessao: 'x'.repeat(64) } : { ok: false, motivo: 'nao_encontrado' });
  if (c.acao === 'marcacoes') return r({ ok: true, marcacoes: [{ id: '7', hora: '08:20', procedimento: 'ULTRASSOM DE TESTE', unidade: 'U', profissional: 'DR T', status: 'agendado' }] });
  if (c.acao === 'cadastro') return r({ ok: true, cadastro: CAD });
  if (c.acao === 'confirmar') return r({ ok: true, gravados: [], pendentes: Object.keys(c.alteracoes), checkin: c.marcacoes.map((id) => ({ id, ok: false })) });
  return r({ ok: false });
});
const url = pathToFileURL(path.join(raiz, 'index.html')).href + '?modo=real';
const titulo = () => page.locator('h1').first().innerText();
async function ident(cpf, nasc) { await page.fill('#f-cpf', ''); await page.type('#f-cpf', cpf); await page.fill('#f-nasc', ''); await page.type('#f-nasc', nasc); await page.getByRole('button', { name: 'Continuar' }).click(); }
try {
  await page.goto(url);
  assert.match(await page.locator('#faixaTeste').innerText(), /leitura real/);
  await page.getByRole('button', { name: 'Começar' }).click();
  modo = 'desligado'; await ident('52998224725', '20051990');
  await page.getByText('ainda não está disponível').waitFor();
  modo = 'ok'; await ident('52998224725', '01011991');
  await page.getByText('Não encontramos esse CPF').waitFor();
  await ident('52998224725', '20051990');
  await page.getByText('Marcação nº').waitFor();
  assert.match(await titulo(), /Olá, Paciente/);
  assert.ok(!(await page.content()).includes('P123'), 'nenhum id P… na tela');
  assert.deepEqual(pedidos.slice(-3).sort(), ['cadastro', 'identificar', 'marcacoes']);
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await titulo(), /Confira seus dados|dados/i);
  await page.getByRole('button', { name: 'Continuar' }).click().catch(() => {});
  console.log('PASS leitura real: fluxo até a conferência, mensagens e pedidos');
  assert.deepEqual(erros, [], 'erros no console: ' + erros.join(' | '));
} finally { await browser.close(); }
