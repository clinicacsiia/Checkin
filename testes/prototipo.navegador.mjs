// Percorre o protótipo (integração simulada, dados fictícios): porta COM marcação (identificação, marcações, contato com WhatsApp,
// correção, confirmação, senha), porta SEM marcação, fila sem duplicar e tela da recepção (duas filas, chamar).
// Falha se houver erro no console da página.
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

  // ===== Porta 1: tenho marcação =====
  await page.getByRole('button', { name: /Tenho marcação para hoje/ }).click();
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

  // contato: celular vem do Klingo; WhatsApp é obrigatório; "outro número" abre o campo
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await titulo(), /Como podemos falar com você/);
  assert.equal(await page.inputValue('#f-celular'), '(71) 90000-0000');
  assert.ok(await page.locator('#c-outroZap').isHidden(), 'campo do outro WhatsApp escondido');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-zap .msg').innerText(), /Escolha/);
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '7133334444'); // fixo no lugar do celular
  await page.selectOption('#f-zap', 'outro');
  assert.ok(await page.locator('#c-outroZap').isVisible(), 'campo do outro WhatsApp aparece');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-celular .msg').innerText(), /Celular/);
  assert.match(await page.locator('#c-outroZap .msg').innerText(), /Celular|obrigat/);
  await page.fill('#f-celular', '');
  await page.type('#f-celular', '71988887777');
  assert.equal(await page.inputValue('#f-celular'), '(71) 98888-7777');
  assert.equal(await page.locator('#c-celular .msg').count(), 0, 'erro some ao digitar');
  await page.type('#f-outroZap', '71977776666');
  await page.type('#f-telefone', '7133334444');
  await page.fill('#f-email', 'errado');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-email .msg').innerText(), /e-mail/i);
  await page.fill('#f-email', 'Novo.Teste@Exemplo.com');
  await foto('4-contato');
  await page.getByRole('button', { name: 'Continuar' }).click();

  assert.match(await titulo(), /Confira seus dados/);
  assert.ok(await page.locator('.ck-badge.vencida').isVisible(), 'carteirinha vencida sinalizada');
  assert.equal(await page.getByRole('button', { name: 'Corrigir Contato' }).count(), 0, 'contato tem passo próprio');
  assert.doesNotMatch(await page.locator('main').innerText(), /\bnull\b/);
  await foto('5-conferir');

  // corrigir nome da mãe (a simulação faz o Klingo "não gravar")
  await page.getByRole('button', { name: 'Corrigir Dados pessoais' }).click();
  assert.equal(await page.locator('#f-cpf').getAttribute('readonly'), '');
  await page.fill('#f-mae', 'mãe de teste');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('4 alterações para enviar').waitFor(); // celular, telefone, e-mail e mãe

  await page.getByRole('button', { name: 'Revisar e confirmar' }).click();
  assert.match(await page.locator('main').innerText(), /WhatsApp\s*\(71\) 97777-6666/);
  assert.match(await page.locator('main').innerText(), /fila de quem tem marcação/);
  const confirmar = page.getByRole('button', { name: 'Confirmar check-in' });
  assert.ok(await confirmar.isDisabled(), 'sem aceite não confirma');
  await page.getByRole('checkbox').check();
  await foto('6-confirmar');
  await confirmar.click();

  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  const pronto = await page.locator('main').innerText();
  assert.match(pronto, /Sua senha\s*M-003/);
  assert.match(pronto, /Fila de quem tem marcação/);
  assert.match(pronto, /2 pessoas na sua frente/);
  assert.match(pronto, /Atualizado no cadastro: Celular, Telefone fixo, E-mail/);
  assert.match(pronto, /recepção vai conferir com você: Nome da mãe/);
  assert.doesNotMatch(pronto, /\bnull\b/);
  await foto('7-pronto-com-marcacao');
  await page.getByRole('button', { name: 'Concluir' }).click();
  assert.match(await titulo(), /Faça seu check-in/);

  // quem já fez o check-in volta: não duplica a fila
  await page.getByRole('button', { name: /Tenho marcação para hoje/ }).click();
  await page.type('#f-cpf', '52998224725');
  await page.type('#f-nasc', '20051990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Você já fez o check-in').waitFor();
  assert.equal(await page.locator('.ck-op').count(), 0, 'sem marcação nova para escolher');
  await page.getByRole('button', { name: 'Não sou eu' }).click();

  // ===== Porta 2: vim sem marcação =====
  await page.getByRole('button', { name: /Vim sem marcação/ }).click();
  assert.match(await titulo(), /Vim sem marcação/);
  await page.getByRole('button', { name: 'Continuar' }).click(); // tudo vazio
  assert.match(await page.locator('#c-nome .msg').innerText(), /nome e sobrenome/i);
  assert.ok(await page.locator('#c-nasc .msg').isVisible());
  assert.ok(await page.locator('#c-motivo .msg').isVisible());
  await page.fill('#f-nome', 'Maria de Teste');
  await page.type('#f-nasc', '15031985');
  await page.type('#f-cpf', '11111111111'); // CPF opcional, mas se vier tem de ser válido
  await page.selectOption('#f-motivo', 'exame');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-cpf .msg').innerText(), /CPF/);
  await page.fill('#f-cpf', '');
  await foto('8-sem-marcacao');
  await page.getByRole('button', { name: 'Continuar' }).click();

  assert.match(await titulo(), /Como podemos falar com você/);
  assert.equal(await page.inputValue('#f-celular'), '', 'sem cadastro: nada vem preenchido');
  await page.type('#f-celular', '71955554444');
  await page.selectOption('#f-zap', 'sim');
  await page.getByRole('button', { name: 'Continuar' }).click();

  assert.match(await titulo(), /Confirmar/);
  const conf2 = await page.locator('main').innerText();
  assert.match(conf2, /MARIA DE TESTE/);
  assert.match(conf2, /WhatsApp\s*\(71\) 95555-4444/);
  assert.match(conf2, /fila de quem não tem marcação/);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Entrar na fila' }).click();
  await page.getByRole('heading', { name: 'Você está na fila' }).waitFor();
  const pronto2 = await page.locator('main').innerText();
  assert.match(pronto2, /Sua senha\s*S-002/);
  assert.match(pronto2, /Fila de quem não tem marcação/);
  assert.match(pronto2, /1 pessoa na sua frente/);
  await foto('9-pronto-sem-marcacao');

  // ===== Tela da recepção: as duas filas =====
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: /Ver a fila/ }).click();
  await page.getByRole('heading', { name: 'Fila da recepção' }).waitFor();
  await page.getByText('M-003').waitFor();
  const painel = await page.locator('#painel-listas').innerText();
  assert.match(painel, /Fila de quem tem marcação\s*3/);
  assert.match(painel, /Fila de quem não tem marcação\s*2/);
  assert.match(painel, /Maria/);
  assert.doesNotMatch(painel, /Teste da Silva|Maria de Teste/, 'só o primeiro nome aparece');
  await foto('10-recepcao');
  await page.getByRole('button', { name: /Chamar S-001/ }).click();
  await page.getByText('Chamados agora').waitFor();
  assert.match(await page.locator('#painel-listas').innerText(), /Fila de quem não tem marcação\s*1/);
  await page.getByRole('button', { name: 'Voltar ao check-in' }).click();
  assert.match(await titulo(), /Faça seu check-in/);

  assert.deepEqual(erros, [], 'erros no console');
  console.log('ok: duas portas, contato com WhatsApp, senhas e tela da recepção sem erro. Screenshots em testes/saida/');
} finally {
  await browser.close();
}
