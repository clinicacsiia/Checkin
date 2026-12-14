// Percorre o protótipo (integração simulada, dados fictícios): identificação com erro e com acerto, marcações,
// preenchimento obrigatório (com "não tenho"), campos que o Klingo não tem, envio de documentos, confirmação e tela final. Falha se houver erro no console da página.
// Uso: npm test (dentro de testes/). Screenshots em testes/saida/ (fora do git).
import { createRequire } from 'node:module';
// require (e não import) para achar também o Playwright instalado globalmente (NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const saida = path.join(raiz, 'testes', 'saida');
mkdirSync(saida, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const erros = [];
page.on('pageerror', (e) => erros.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
const foto = (n) => page.screenshot({ path: path.join(saida, n + '.png'), fullPage: true });
const titulo = () => page.locator('h1').first().innerText();

try {
  await page.goto(pathToFileURL(path.join(raiz, 'index.html')).href);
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
  await page.getByText('Estas são as suas marcações').waitFor();
  assert.equal(await page.locator('.ck-op[aria-checked="true"]').count(), 2);
  await foto('3-marcacoes');

  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await titulo(), /Confira seus dados/);
  assert.ok(await page.locator('.ck-badge.vencida').isVisible(), 'carteirinha vencida sinalizada');
  assert.doesNotMatch(await page.locator('main').innerText(), /\bnull\b/);
  // tudo precisa estar preenchido: o cadastro de teste tem campos vazios, então não deixa seguir
  assert.match(await page.locator('.ck-aviso').first().innerText(), /Faltam 9 campos/);
  assert.equal(await page.getByRole('button', { name: 'Está tudo certo' }).count(), 0);
  assert.ok(await page.getByRole('button', { name: 'Preencher o que falta (9)' }).isVisible());
  assert.ok(await page.getByText('guardado só na CSI').first().isVisible(), 'campo que o Klingo não tem é avisado');
  await foto('4-conferir');

  // Dados pessoais: salvar vazio mostra erro em cada campo obrigatório
  await page.getByRole('button', { name: 'Preencher Dados pessoais' }).click();
  await page.getByRole('button', { name: 'Salvar' }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /Preencha ou marque/);
  assert.equal(await page.locator('.ck-campo .msg').count(), 4, 'nome social, RG, Cartão SUS e mãe');
  // "não tenho" libera o campo; o órgão do RG só aparece quando há RG
  assert.ok(await page.locator('#f-orgao_rg').isHidden(), 'órgão do RG escondido sem RG');
  await page.check('#nt-nome_social');
  assert.ok(await page.locator('#f-nome_social').isDisabled());
  await page.type('#f-rg', '1234567');
  assert.ok(await page.locator('#f-orgao_rg').isVisible(), 'órgão do RG aparece com RG');
  await page.type('#f-cartao_sus', '123');
  await page.fill('#f-mae', 'mãe de teste');
  await page.getByRole('button', { name: 'Salvar' }).click();   // falta o órgão do RG e o SUS está incompleto
  const msgs = await page.locator('.ck-campo .msg').allInnerTexts();
  assert.ok(msgs.some((m) => /Cartão SUS tem 15/.test(m)) && msgs.some((m) => /obrigatório/i.test(m)), msgs.join('|'));
  await page.fill('#f-cartao_sus', '');
  await page.type('#f-cartao_sus', '123456789012345');
  assert.equal(await page.inputValue('#f-cartao_sus'), '123 4567 8901 2345');
  await page.type('#f-orgao_rg', 'ssp/ba');
  await foto('5-preencher');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('Faltam 5 campos').waitFor();

  // Contato: celular inválido, depois válido; telefone "não tenho"; redes sociais
  await page.getByRole('button', { name: 'Preencher Contato' }).click();
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '7133334444');
  await page.check('#nt-telefone');
  await page.type('#f-redes_sociais', '@paciente.teste');
  await page.getByRole('button', { name: 'Salvar' }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /Celular/);
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '71988887777');
  assert.equal(await page.inputValue('#f-celular'), '(71) 98888-7777');
  assert.equal(await page.locator('.ck-campo .msg').count(), 0, 'erro some ao digitar');
  assert.equal(await page.inputValue('#f-redes_sociais'), '@paciente.teste', 'redes sociais mantém minúsculas');
  await page.getByRole('button', { name: 'Salvar' }).click();

  // Endereço: o tipo de logradouro é lista; número e complemento "não tenho"
  await page.getByRole('button', { name: 'Preencher Endereço' }).click();
  await page.selectOption('#f-tipo_logradouro', 'RUA');
  await page.check('#nt-numero');
  await page.check('#nt-complemento');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('Está tudo certo').or(page.getByRole('button', { name: 'Continuar' })).first().waitFor();
  assert.equal(await page.locator('.ck-badge.falta').count(), 0, 'nenhum cartão com falta');
  assert.match(await page.locator('main').innerText(), /Não tenho telefone fixo/);
  assert.doesNotMatch(await page.locator('main').innerText(), /Falta preencher/);
  await foto('6-conferir-completo');

  // Documentos pedidos pelas marcações
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('heading', { name: 'Seus documentos' }).waitFor();
  assert.equal(await page.locator('.ck-doc').count(), 3, 'documento com foto, carteirinha e pedido do exame');
  assert.match(await page.locator('main').innerText(), /Já temos no sistema[\s\S]*Autorização \(guia\) do convênio/);
  const continuar = page.getByRole('button', { name: 'Continuar' });
  assert.ok(await continuar.isDisabled(), 'sem responder os documentos não segue');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const doc = (c) => page.locator(`.ck-doc[data-chave="${c}"]`);
  await doc('identidade').locator('input[type=file]').setInputFiles({ name: 'rg-teste.png', mimeType: 'image/png', buffer: png });
  await doc('identidade').getByText('Recebido').waitFor();
  assert.ok(await doc('identidade').locator('img').isVisible(), 'prévia da foto');
  await doc('carteirinha').getByRole('button', { name: 'Levo na recepção' }).click();
  await doc('pedido:900001').locator('input[type=file]').setInputFiles({ name: 'pedido.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
  await doc('pedido:900001').getByText('Envie uma foto (JPG, PNG) ou um PDF.').waitFor();
  assert.ok(await continuar.isDisabled());
  await doc('pedido:900001').locator('input[type=file]').setInputFiles({ name: 'pedido.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') });
  await doc('pedido:900001').getByText('Recebido').waitFor();
  await foto('7-documentos');
  await continuar.click();

  // Confirmar: o que vai ao Klingo, o que fica só na CSI e os documentos
  await page.getByRole('heading', { name: 'Confirmar' }).waitFor();
  const resumo = await page.locator('main').innerText();
  assert.match(resumo, /O que vai mudar no seu cadastro[\s\S]*Nome da mãe[\s\S]*Celular/);
  assert.match(resumo, /Guardado só na CSI[\s\S]*Cartão SUS[\s\S]*123 4567 8901 2345/);
  assert.match(resumo, /Documentos[\s\S]*Carteirinha do convênio[\s\S]*levo na recepção/);
  const confirmar = page.getByRole('button', { name: 'Confirmar check-in' });
  assert.ok(await confirmar.isDisabled(), 'sem aceite não confirma');
  await page.getByRole('checkbox').check();
  await foto('8-confirmar');
  await confirmar.click();

  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  const fim = await page.locator('main').innerText();
  assert.match(fim, /Atualizado no cadastro: RG, Celular\./, 'só o que o paciente mexeu vai ao Klingo (abrir o Endereço e salvar sem mudar nada não conta)');
  assert.match(fim, /Guardado no sistema da CSI: .*Nome social.*Órgão que emitiu o RG.*Cartão SUS/);
  assert.match(fim, /recepção vai conferir com você: Nome da mãe/);
  assert.match(fim, /Leve à recepção: Carteirinha do convênio/);
  assert.doesNotMatch(fim, /\bnull\b/);
  await foto('9-pronto');

  await page.getByRole('button', { name: 'Concluir' }).click();
  assert.match(await titulo(), /Faça seu check-in/);

  assert.deepEqual(erros, [], 'erros no console');
  console.log('ok: protótipo percorrido sem erro. Screenshots em testes/saida/');
} finally {
  await browser.close();
}
