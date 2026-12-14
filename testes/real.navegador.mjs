// Percorre a tela com a integração REAL (js/integracao-real.js), mas com a Edge Function substituída por um servidor de mentira
// (page.route): confere o formato das mensagens que o navegador manda e a tela final "a recepção registra a chegada". Dados inventados.
// Uso: npm test (dentro de testes/).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const saida = path.join(raiz, 'testes', 'saida');
mkdirSync(saida, { recursive: true });

const URL_FUNCAO = 'https://funcao-de-mentira.test/checkin-klingo';
const CADASTRO = {
  pessoais: { nome: 'PACIENTE DE TESTE DA SILVA', cpf: '52998224725', nascimento: '1990-05-20', sexo: 'F', mae: 'MAE DE TESTE', rg: '1234567', nome_social: '', orgao_rg: 'SSP/BA', cartao_sus: '' },
  contato: { celular: '71900000000', telefone: '', email: 'paciente.teste@exemplo.com', redes_sociais: '' },
  endereco: { cep: '40000000', tipo_logradouro: 'RUA', endereco: 'RUA DE TESTE', numero: '10', complemento: '', bairro: 'CENTRO', cidade: 'SALVADOR', uf: 'BA' },
  convenio: { operadora: 'OPERADORA DE TESTE', plano: '', matricula: '0000', validade: '2030-01-31' },
  nao_tem: ['pessoais.nome_social', 'pessoais.cartao_sus', 'contato.telefone', 'contato.redes_sociais', 'endereco.complemento'],
};
const chamadas = [];
const responder = (corpo) => {
  chamadas.push(corpo);
  switch (corpo.acao) {
    case 'identificar': return corpo.cpf === '52998224725' && corpo.nascimento === '1990-05-20' ? { ok: true, sessao: 'a'.repeat(64) } : { ok: false, motivo: 'divergente' };
    case 'marcacoes': return { ok: true, marcacoes: [{ id: 123, hora: '08:20', procedimento: 'EXAME DE TESTE', tipo: 'exame', unidade: 'Unidade de Teste', profissional: 'Dra. de Teste', status: 'agendado' }] };
    case 'cadastro': return { ok: true, cadastro: CADASTRO };
    case 'documentos': return { ok: true, itens: [{ chave: 'identidade', tipo: 'identidade', rotulo: 'Documento oficial com foto', ajuda: 'RG ou CNH.', marcacao: null, para: '', situacao: 'falta' }] };
    case 'enviar_documento': return { ok: true };
    case 'confirmar': return { ok: true, gravados: [], pendentes: ['contato.celular'], salvos: [], checkin: corpo.marcacoes.map((id) => ({ id, ok: false, motivo: 'desligado' })) };
    case 'encerrar': return { ok: true };
    default: return { ok: false, motivo: 'acao' };
  }
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const erros = [];
page.on('pageerror', (e) => erros.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
// liga o modo real e responde a "função" sem rede
await page.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.CSI_CHECKIN_CONFIG = { modo: 'real', ambiente: 'teste', url: '${URL_FUNCAO}' };` }));
await page.route(URL_FUNCAO, async (r) => {
  const req = r.request();
  if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  const corpo = JSON.parse(req.postData() || '{}');
  await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(responder(corpo)) });
});

try {
  await page.goto(pathToFileURL(path.join(raiz, 'index.html')).href);
  assert.match(await page.locator('#faixaTeste').innerText(), /só pacientes autorizados/);
  assert.doesNotMatch(await page.locator('main').innerText(), /Teste: CPF/, 'a dica da simulação não aparece no modo real');
  await page.getByRole('button', { name: 'Começar' }).click();

  // nascimento errado: o servidor diz "divergente" e a tela mostra a mesma mensagem de "não encontrado"
  await page.type('#f-cpf', '52998224725');
  await page.type('#f-nasc', '01011990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Não encontramos esse CPF').waitFor();
  await page.fill('#f-nasc', '');
  await page.type('#f-nasc', '20051990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Estas são as suas marcações').waitFor();
  const ident = chamadas.filter((c) => c.acao === 'identificar').at(-1);
  assert.deepEqual(ident, { acao: 'identificar', cpf: '52998224725', nascimento: '1990-05-20' });

  await page.getByRole('button', { name: 'Continuar' }).click();
  // cadastro completo (tudo preenchido ou "não tenho"): segue direto
  await page.getByRole('button', { name: 'Está tudo certo' }).click();
  await page.getByRole('heading', { name: 'Seus documentos' }).waitFor();
  assert.deepEqual(chamadas.find((c) => c.acao === 'documentos'), { acao: 'documentos', sessao: 'a'.repeat(64), marcacoes: [123] });

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.locator('.ck-doc[data-chave="identidade"] input[type=file]').setInputFiles({ name: 'rg-teste.png', mimeType: 'image/png', buffer: png });
  await page.locator('.ck-doc[data-chave="identidade"]').getByText('Recebido').waitFor();
  const env = chamadas.find((c) => c.acao === 'enviar_documento');
  assert.equal(env.chave, 'identidade'); assert.equal(env.mime, 'image/png');
  assert.equal(Buffer.from(env.base64, 'base64').equals(png), true, 'o arquivo chega inteiro, em base64 e sem o prefixo data:');
  await page.getByRole('button', { name: 'Continuar' }).click();

  // muda o celular e confirma
  await page.getByRole('heading', { name: 'Confirmar' }).waitFor();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Dados enviados' }).waitFor();
  const conf = chamadas.find((c) => c.acao === 'confirmar');
  assert.deepEqual(conf.marcacoes, [123]);
  assert.deepEqual(conf.alteracoes, {}); assert.deepEqual(conf.programa, {});
  assert.deepEqual(conf.nao_tem.sort(), CADASTRO.nao_tem.slice().sort());
  assert.deepEqual(conf.documentos_recepcao, []);
  const fim = await page.locator('main').innerText();
  assert.match(fim, /Diga seu nome na recepção/);
  assert.match(fim, /123 · 08:20 · EXAME DE TESTE/);
  assert.doesNotMatch(fim, /Não conseguimos registrar a chegada/, 'chegada desligada não é erro');
  await page.screenshot({ path: path.join(saida, 'real-pronto.png'), fullPage: true });

  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('heading', { name: 'Faça seu check-in' }).waitFor();
  assert.ok(chamadas.some((c) => c.acao === 'encerrar'), 'Concluir fecha a sessão no servidor');

  // check-in desligado no servidor: mensagem clara
  const ligado = await browser.newPage();
  await ligado.route('**/js/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.CSI_CHECKIN_CONFIG = { modo: 'real', ambiente: 'teste', url: '${URL_FUNCAO}' };` }));
  await ligado.route(URL_FUNCAO, (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, motivo: 'desligado' }) }));
  await ligado.goto(pathToFileURL(path.join(raiz, 'index.html')).href);
  await ligado.getByRole('button', { name: 'Começar' }).click();
  await ligado.type('#f-cpf', '52998224725'); await ligado.type('#f-nasc', '20051990');
  await ligado.getByRole('button', { name: 'Continuar' }).click();
  await ligado.getByText('ainda não está liberado').waitFor();

  assert.deepEqual(erros, [], 'erros no console');
  console.log('ok: integração real (com servidor de mentira) percorrida sem erro.');
} finally {
  await browser.close();
}
