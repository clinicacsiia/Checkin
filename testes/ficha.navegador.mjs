// "Não sou paciente", fotos e painel /painel, com servidor SIMULADO (page.route) e dados inventados. Falha se houver erro no console.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), saida = path.join(raiz, 'testes', 'saida');
mkdirSync(saida, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const erros = [];
page.on('pageerror', (e) => erros.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
page.on('dialog', (d) => d.accept());
const json = (route, o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
let ficha = null;
await page.route('**/functions/v1/checkin-klingo', (route) => {
  const c = JSON.parse(route.request().postData());
  if (c.acao === 'estado') return json(route, { ok: true, modo: 'sim', grava: 'direto', faz_checkin: 'sim', fila: 'sim', ficha: 'sim' });
  if (c.acao === 'ficha') { ficha = c; return json(route, { ok: true, fila: { tipo: 'sem_marcacao', senha: 9, posicao: 1, a_frente: 0 } }); }
  return json(route, { ok: false });
});
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmZQAAAABJRU5ErkJggg==', 'base64');
const anexar = (tipo) => page.locator('#f-foto-' + tipo).setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: png });
try {
  await page.goto(pathToFileURL(path.join(raiz, 'index.html')).href);
  await page.getByRole('button', { name: /Não sou paciente/ }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-cpf .msg').innerText(), /obrigat/i);
  for (const [id, v] of Object.entries({ nome: 'Pessoa de Teste', cpf: '52998224725', nascimento: '20051990', celular: '71900000000', email: 'teste@exemplo.com', cep: '40000000', endereco: 'Rua de Teste', numero: '1', bairro: 'Centro', cidade: 'Salvador' })) await page.locator('#f-' + id).pressSequentially(v);
  for (const [id, v] of Object.entries({ sexo: 'F', zap: 'sim', uf: 'BA', assunto: 'exame', usaConvenio: 'sim' })) await page.selectOption('#f-' + id, v);
  await page.fill('#f-convenio', 'operadora de teste');
  await page.screenshot({ path: path.join(saida, 'np-1-dados.png'), fullPage: true });
  await page.getByRole('button', { name: 'Continuar' }).click();
  const seguir = page.getByRole('button', { name: 'Continuar' });
  assert.ok(await seguir.isDisabled(), 'sem as fotos não continua');
  await anexar('pedido'); await page.locator('img[alt="Pedido médico, foto 1"]').waitFor();
  await anexar('carteirinha'); await page.locator('img[alt="Carteirinha do convênio, foto 1"]').waitFor();
  assert.ok(await seguir.isDisabled(), 'sem o documento não continua');
  await anexar('documento'); await page.locator('img[alt="Documento principal (RG ou CNH), foto 1"]').waitFor();
  await page.screenshot({ path: path.join(saida, 'np-2-fotos.png'), fullPage: true });
  await seguir.click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Enviar para a recepção' }).click();
  await page.getByRole('heading', { name: 'Você está na fila' }).waitFor();
  assert.equal(ficha.dados.cpf, '52998224725'); assert.equal(ficha.dados.nascimento, '1990-05-20'); assert.equal(ficha.dados.whatsapp, '71900000000'); assert.equal(ficha.dados.convenio, 'OPERADORA DE TESTE');
  assert.ok(ficha.fotos.pedido[0].startsWith('/9j/') && ficha.fotos.carteirinha.length === 1 && ficha.fotos.documento.length === 1, 'fotos vão como JPEG');

  // ---------- painel
  await page.setViewportSize({ width: 1200, height: 800 });
  let f = { id: 'f1', tipo: 'nao_paciente', status: 'nova', senha: 9, criada_em: '2026-12-28T12:00:00Z', minha: null, quem: null, arquivos: ['f1/pedido-1.jpg'], dados: { ...ficha.dados } };
  const chamou = [];
  await page.route('**/functions/v1/checkin-painel', (route) => {
    const c = JSON.parse(route.request().postData()); chamou.push(c.acao);
    if (c.acao === 'entrar') return json(route, c.nascimento === '1990-05-20' ? { ok: true, token: 'tk', nome: 'ANA' } : { ok: false, motivo: 'negado' });
    if (c.acao === 'listar') return json(route, { ok: true, fichas: [f] });
    if (c.acao === 'foto') return json(route, { ok: true, url: 'data:image/png;base64,' + png.toString('base64') });
    if (c.acao === 'pegar') f = { ...f, status: 'em_atendimento', minha: true };
    if (c.acao === 'concluir') f = { ...f, status: 'concluida' };
    return json(route, { ok: true });
  });
  await page.goto(pathToFileURL(path.join(raiz, 'painel', 'index.html')).href);
  await page.locator('input[name=cpf]').pressSequentially('52998224725'); await page.locator('input[name=nasc]').pressSequentially('21051990'); await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByText('Acesso não aprovado').waitFor();
  await page.fill('input[name=nasc]', ''); await page.locator('input[name=nasc]').pressSequentially('20051990'); await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: /Senha 9/ }).click();
  assert.equal(await page.inputValue('#p-nome'), 'PESSOA DE TESTE');
  assert.equal(await page.locator('#p-nome').getAttribute('readonly'), '', 'antes de pegar é só leitura');
  await page.getByRole('button', { name: 'Pegar' }).click();
  await page.fill('#p-mae', 'MAE DE TESTE');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('Salvo.').waitFor();
  await page.locator('.pn-fotos img[src^="data:"]').waitFor();
  await page.screenshot({ path: path.join(saida, 'painel.png'), fullPage: true });
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByText('Ficha concluída.').waitFor();
  assert.ok(chamou.includes('salvar') && chamou.includes('concluir'));
  assert.deepEqual(erros, [], 'erros no console: ' + erros.join(' | '));
  console.log('PASS não sou paciente, fotos e painel');
} finally { await browser.close(); }
