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
let ficha = null, completou = null;
await page.route('**/functions/v1/checkin-klingo', (route) => {
  const c = JSON.parse(route.request().postData());
  if (c.acao === 'estado') return json(route, { ok: true, modo: 'sim', grava: 'direto', faz_checkin: 'sim', fila: 'sim', ficha: 'sim' });
  if (c.acao === 'identificar') return json(route, c.nascimento === '1985-03-10' ? { ok: true, sessao: 'x'.repeat(64) } : { ok: false, motivo: 'nao_encontrado' });
  if (c.acao === 'marcacoes') return json(route, { ok: true, marcacoes: [] });
  if (c.acao === 'filhos') return json(route, { ok: true, filhos: [] });
  if (c.acao === 'cadastro') return json(route, { ok: true, cadastro: { pessoais: { nome: 'OUTRO NOME', sexo: 'M', mae: 'MAE ACHADA' }, contato: { email: 'achado@exemplo.com', telefone: '' }, endereco: { cep: '40000000', uf: 'BA', endereco: 'RUA ACHADA' }, convenio: { operadora: 'OPERADORA ACHADA', matricula: '123' } } });
  if (c.acao === 'ficha_achar') return json(route, c.cpf === '39053344705' ? { ok: true, achou: true, senha: 7 } : { ok: true, achou: false });
  if (c.acao === 'ficha_completar') { completou = c; return json(route, { ok: true }); }
  if (c.acao === 'ficha') { ficha = c; return json(route, { ok: true, fila: { tipo: 'sem_marcacao', senha: 9, posicao: 1, a_frente: 0 } }); }
  return json(route, { ok: false });
});
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmZQAAAABJRU5ErkJggg==', 'base64');
const anexar = (tipo) => page.locator('#f-foto-' + tipo).setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: png });
try {
  const inicio = pathToFileURL(path.join(raiz, 'index.html')).href;
  const entrar = async (cpf, nasc) => { await page.locator('#f-cpf').fill(''); await page.locator('#f-cpf').pressSequentially(cpf); await page.locator('#f-nasc').fill(''); await page.locator('#f-nasc').pressSequentially(nasc); await page.getByRole('button', { name: 'Continuar' }).click(); };
  await page.goto(inicio);
  // quem já é paciente: vai sozinho para o fluxo de paciente
  await entrar('52998224725', '10031985');
  await page.getByText('Não achamos marcação para hoje').waitFor();
  await page.goto(inicio);
  // quem já enviou: vai sozinho para "já recebemos"
  await entrar('39053344705', '01011970');
  await page.getByRole('heading', { name: 'Já recebemos seus dados' }).waitFor();
  await page.getByText('Sua senha de hoje é 7').waitFor();
  await page.getByRole('button', { name: 'Enviar atualização' }).click();
  await page.getByText('Anexe uma foto ou digite o celular ou e-mail novo').waitFor();
  await page.locator('#f-email').pressSequentially('novo@exemplo.com');
  await anexar('documento'); await page.locator('img[alt="Documento principal (RG ou CNH), foto 1"]').waitFor();
  await page.screenshot({ path: path.join(saida, 'np-0-ja-enviada.png'), fullPage: true });
  await page.getByRole('button', { name: 'Enviar atualização' }).click();
  await page.getByText('Atualização enviada').waitFor();
  assert.equal(completou.fotos.documento.length, 1); assert.equal(completou.nascimento, '1970-01-01'); assert.equal(completou.email, 'novo@exemplo.com');
  await page.getByRole('button', { name: 'Concluir' }).click();
  // primeira vez: não achado, cai sozinho no cadastro com CPF e nascimento preenchidos
  await entrar('52998224725', '20051990');
  await page.getByText('Não achamos cadastro com esse CPF').waitFor();
  assert.equal(await page.inputValue('#f-cpf'), '529.982.247-25'); assert.equal(await page.inputValue('#f-nascimento'), '20/05/1990');
  await page.fill('#f-cpf', ''); await page.fill('#f-nascimento', '');
  // cadastro que já existe no Klingo: CPF + nascimento + celular preenchem só o que está vazio
  await page.locator('#f-nome').pressSequentially('Nome Digitado');
  await page.locator('#f-cpf').pressSequentially('52998224725'); await page.locator('#f-nascimento').pressSequentially('10031985');
  assert.equal(await page.inputValue('#f-mae'), '', 'sem o celular não procura');
  await page.locator('#f-celular').pressSequentially('71900000000');
  await page.getByText('Já temos um cadastro seu').waitFor();
  assert.equal(await page.inputValue('#f-mae'), 'MAE ACHADA'); assert.equal(await page.inputValue('#f-cep'), '40000-000'); assert.equal(await page.inputValue('#f-nome'), 'Nome Digitado', 'não troca o digitado');
  assert.equal(await page.inputValue('#f-convenio'), 'OPERADORA ACHADA'); assert.ok(await page.locator('#c-matricula').isVisible());
  // trocou o nascimento (outra pessoa): o que foi preenchido sai
  await page.fill('#f-nascimento', '');
  assert.equal(await page.inputValue('#f-mae'), ''); assert.equal(await page.inputValue('#f-convenio'), ''); assert.equal(await page.inputValue('#f-nome'), 'Nome Digitado');
  for (const id of ['nome', 'cpf', 'celular']) await page.fill('#f-' + id, '');
  for (const [id, v] of Object.entries({ nome: 'Pessoa de Teste', cpf: '52998224725', nascimento: '20051990', celular: '71900000000', email: 'teste@exemplo.com', cep: '40000000', endereco: 'Rua de Teste', numero: '1', bairro: 'Centro', cidade: 'Salvador' })) await page.locator('#f-' + id).pressSequentially(v);
  for (const [id, v] of Object.entries({ sexo: 'F', zap: 'sim', uf: 'BA', assunto: 'exame', usaConvenio: 'sim' })) await page.selectOption('#f-' + id, v);
  await page.fill('#f-convenio', 'operadora de teste');
  await page.screenshot({ path: path.join(saida, 'np-1-dados.png'), fullPage: true });
  await page.getByRole('button', { name: 'Continuar' }).click();
  // uma foto por passo
  const seguir = page.getByRole('button', { name: 'Continuar' });
  await page.getByRole('heading', { name: 'Foto do seu documento' }).waitFor();
  assert.ok(await seguir.isDisabled(), 'sem o documento não continua');
  assert.equal(await page.getByText('Tirar foto').count(), 1); assert.equal(await page.getByText('Escolher da galeria').count(), 1);
  assert.equal(await page.locator('#f-foto-documento').getAttribute('accept'), 'image/*', 'documento é só foto');
  assert.equal(await page.locator('#f-cam-documento').getAttribute('capture'), 'environment', 'botão que abre a câmera');
  assert.equal(await page.locator('#f-foto-documento').getAttribute('capture'), null, 'botão da galeria');
  await anexar('documento'); await page.locator('img[alt="Documento principal (RG ou CNH), foto 1"]').waitFor();
  await seguir.click();
  await page.getByRole('heading', { name: 'Foto do pedido médico' }).waitFor();
  assert.ok(await seguir.isDisabled(), 'sem o pedido não continua');
  await page.locator('#f-foto-pedido').setInputFiles({ name: 'f.heic', mimeType: 'image/heic', buffer: Buffer.from('nao e imagem') });
  await page.getByText('Não conseguimos abrir essa imagem (heic').waitFor();
  await anexar('pedido'); await page.locator('img[alt="Pedido médico, foto 1"]').waitFor();
  assert.match(await page.locator('main').innerText(), /pedido original[\s\S]*assinatura digital válida[\s\S]*análise da recepção/);
  assert.ok(await seguir.isDisabled(), 'sem marcar a ciência não continua');
  const pdf = Buffer.from('%PDF-1.7\n' + 'x'.repeat(300));
  await page.locator('#f-foto-pedido').setInputFiles({ name: 'pedido.pdf', mimeType: 'application/pdf', buffer: pdf });
  await page.getByRole('img', { name: 'Pedido médico, PDF 2' }).waitFor();
  await page.getByRole('checkbox', { name: 'Li e estou ciente' }).check();
  await seguir.click();
  await page.getByRole('heading', { name: 'Foto da carteirinha' }).waitFor();
  assert.ok(await seguir.isDisabled(), 'sem a carteirinha não continua');
  await anexar('carteirinha'); await page.locator('img[alt="Carteirinha do convênio, foto 1"]').waitFor();
  await page.screenshot({ path: path.join(saida, 'np-2-fotos.png'), fullPage: true });
  await seguir.click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Enviar para a recepção' }).click();
  await page.getByRole('heading', { name: 'Você está na fila' }).waitFor();
  assert.equal(ficha.dados.cpf, '52998224725'); assert.equal(ficha.dados.nascimento, '1990-05-20'); assert.equal(ficha.dados.whatsapp, '71900000000'); assert.equal(ficha.dados.convenio, 'OPERADORA DE TESTE');
  assert.ok(ficha.fotos.pedido[0].startsWith('/9j/') && Buffer.from(ficha.fotos.pedido[1], 'base64').equals(Buffer.from('%PDF-1.7\n' + 'x'.repeat(300))) && ficha.fotos.carteirinha.length === 1 && ficha.fotos.documento.length === 1, 'fotos vão como JPEG');

  // ---------- painel
  await page.setViewportSize({ width: 1200, height: 800 });
  let f = { id: 'f1', tipo: 'nao_paciente', status: 'nova', senha: 9, criada_em: '2026-12-28T12:00:00Z', minha: null, quem: null, arquivos: ['f1/pedido-1.jpg', 'f1/pedido-2.pdf'], dados: { ...ficha.dados } };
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
  await page.getByRole('link', { name: 'Abrir PDF' }).waitFor();
  await page.screenshot({ path: path.join(saida, 'painel.png'), fullPage: true });
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByText('Ficha concluída.').waitFor();
  assert.ok(chamou.includes('salvar') && chamou.includes('concluir'));
  assert.deepEqual(erros, [], 'erros no console: ' + erros.join(' | '));
  console.log('PASS não sou paciente, fotos e painel');
} finally { await browser.close(); }
