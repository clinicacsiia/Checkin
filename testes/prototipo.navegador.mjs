// Percorre o protótipo (integração simulada, dados fictícios):
// Ninguém escolhe "com" ou "sem" agendamento: o sistema descobre pelas marcações de hoje.
//  1. com marcação: identificação com erro e com acerto, marcações, correção, confirmação e senha;
//  2. cadastro sem marcação hoje: a senha sai como "sem agendamento", automaticamente;
//  3. "Não tenho CPF": sexo e nome, senha preferencial, repetir o mesmo cadastro (mesma senha);
//  4. cadastro não achado: "Pegar senha mesmo assim" sem digitar o nome de novo; o paciente nunca vê o resultado da busca;
//  5. ordem da fila na tela da equipe (preferenciais primeiro) e "É a sua vez!" no celular do paciente.
// Falha se houver erro no console da página. Uso: npm test (dentro de testes/). Screenshots em testes/saida/ (fora do git).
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
const senha = () => page.locator('.ck-senha .num').innerText();
const corpo = () => page.locator('main').innerText();
const digitar = async (sel, txt) => { await page.fill(sel, ''); await page.type(sel, txt); };

async function comecar() {
  await page.goto(pathToFileURL(path.join(raiz, 'index.html')).href);
}
async function concluir() {
  await page.getByRole('button', { name: 'Concluir' }).click();
  assert.match(await titulo(), /Faça seu check-in/);
}
// Caminho "Não tenho CPF" (sexo e nome), a partir da tela inicial.
async function semAgendamento({ nome, sexo, cpf = '', nasc = '', pref = false }) {
  await page.getByRole('button', { name: 'Começar' }).click();
  await page.getByRole('button', { name: 'Não tenho CPF' }).click();
  assert.match(await titulo(), /Pegue sua senha/);
  await page.getByLabel(sexo).check();
  await digitar('#f-nome', nome);
  if (cpf) await digitar('#f-cpf', cpf);
  if (nasc) await digitar('#f-nasc', nasc);
  if (pref) await page.getByLabel('Atendimento preferencial').check();
  await page.getByRole('button', { name: 'Pegar senha', exact: true }).click();
  await page.locator('.ck-senha').waitFor();
}

try {
  await comecar();
  assert.match(await titulo(), /check-in/i);
  assert.ok(await page.locator('#faixaTeste').isVisible(), 'faixa de teste visível');
  assert.equal(await page.locator('.ck-op').count(), 0, 'ninguém escolhe com ou sem agendamento');
  assert.equal(await page.getByText(/Não tenho agendamento/).count(), 0);
  await foto('1-inicio');

  // ---------- 1. COM agendamento ----------
  await page.getByRole('button', { name: 'Começar' }).click();
  assert.match(await titulo(), /Quem está chegando/);
  assert.equal(await page.getByText('Não achou seu cadastro?').count(), 0, 'o cartão "não achou" só aparece depois de uma tentativa');

  // CPF inválido
  await page.fill('#f-cpf', '11111111111');
  await page.fill('#f-nasc', '20051990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('.ck-erro').innerText(), /CPF/);

  // máscara + nascimento errado = mesma mensagem de "não encontrado"
  await digitar('#f-cpf', '52998224725');
  assert.equal(await page.inputValue('#f-cpf'), '529.982.247-25');
  await digitar('#f-nasc', '01011990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Não encontramos esse CPF').waitFor();
  assert.ok(await page.getByText('Não achou seu cadastro?').isVisible(), 'oferece pegar senha mesmo assim');
  await foto('2-nao-achou');

  await digitar('#f-nasc', '20051990');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Estas são as suas marcações').waitFor();
  assert.equal(await page.locator('.ck-op[aria-checked="true"]').count(), 2);
  await foto('3-marcacoes');

  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await titulo(), /Confira seus dados/);
  assert.ok(await page.locator('.ck-badge.vencida').isVisible(), 'carteirinha vencida sinalizada');
  assert.doesNotMatch(await corpo(), /\bnull\b/);
  await foto('4-conferir');

  // corrigir contato: celular inválido, depois válido
  await page.getByRole('button', { name: 'Corrigir Contato' }).click();
  await digitar('#f-celular', '7133334444');
  await page.getByRole('button', { name: 'Salvar' }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /Celular/);
  await digitar('#f-celular', '71988887777');
  assert.equal(await page.inputValue('#f-celular'), '(71) 98888-7777');
  assert.equal(await page.locator('.ck-campo .msg').count(), 0, 'erro some ao digitar');
  await foto('5-corrigir');
  await page.getByRole('button', { name: 'Salvar' }).click();

  // corrigir nome da mãe (a simulação faz o Klingo "não gravar")
  await page.getByRole('button', { name: 'Corrigir Dados pessoais' }).click();
  assert.equal(await page.locator('#f-cpf').getAttribute('readonly'), '');
  await page.fill('#f-mae', 'mãe de teste');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByText('2 alterações para enviar').waitFor();

  await page.getByRole('button', { name: 'Revisar e confirmar' }).click();
  const confirmar = page.getByRole('button', { name: 'Confirmar check-in' });
  assert.ok(await confirmar.isDisabled(), 'sem aceite não confirma');
  await page.getByLabel(/Confirmo que sou o paciente/).check();
  await foto('6-confirmar');
  await confirmar.click();

  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  assert.equal(await senha(), 'C001', 'primeira senha do dia, comum');
  assert.match(await corpo(), /Atualizado no cadastro: Celular/);
  assert.match(await corpo(), /recepção vai conferir com você: Nome da mãe/);
  assert.doesNotMatch(await corpo(), /\bnull\b/);
  await foto('7-pronto');
  await concluir();

  // ---------- 3. "Não tenho CPF" ----------
  await page.getByRole('button', { name: 'Começar' }).click();
  await page.getByRole('button', { name: 'Não tenho CPF' }).click();
  await page.getByRole('button', { name: 'Pegar senha', exact: true }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /nome e sobrenome/);
  assert.match(await page.locator('.ck-sexo .msg').innerText(), /Escolha/);
  await foto('8-sem-erros');
  await page.getByLabel('Feminino').check();
  await digitar('#f-nome', 'Maria de Teste');
  await digitar('#f-cpf', '11111111111');
  await page.getByRole('button', { name: 'Pegar senha', exact: true }).click();
  assert.match(await page.locator('.ck-campo .msg').first().innerText(), /CPF/);
  await page.fill('#f-cpf', '');
  await page.getByLabel('Atendimento preferencial').check();
  await foto('9-sem-form');
  await page.getByRole('button', { name: 'Pegar senha', exact: true }).click();
  await page.getByRole('heading', { name: 'Senha retirada' }).waitFor();
  assert.equal(await senha(), 'P002', 'preferencial tem prefixo P');
  assert.match(await page.locator('#vez').innerText(), /Você é o próximo/, 'preferencial passa à frente da senha C001');
  assert.match(await corpo(), /recepção vai conferir seu cadastro/);
  await foto('10-senha-preferencial');
  await concluir();

  // CPF e nascimento já digitados passam para "Não tenho CPF" (e a senha repetida é a mesma)
  await page.getByRole('button', { name: 'Começar' }).click();
  await digitar('#f-cpf', '39053344705');
  await digitar('#f-nasc', '10101985');
  await page.getByRole('button', { name: 'Não tenho CPF' }).click();
  assert.match(await titulo(), /Pegue sua senha/);
  assert.equal(await page.inputValue('#f-cpf'), '390.533.447-05', 'CPF já digitado passou para o outro modo');
  assert.equal(await page.inputValue('#f-nasc'), '10/10/1985');
  await page.getByLabel('Masculino').check();
  await digitar('#f-nome', 'João de Teste');
  await page.getByRole('button', { name: 'Pegar senha', exact: true }).click();
  await page.locator('.ck-senha').waitFor();
  assert.equal(await senha(), 'C003');
  assert.match(await page.locator('#vez').innerText(), /Pessoas na sua frente: 2/);
  await concluir();
  await semAgendamento({ nome: 'João de Teste', sexo: 'Masculino', cpf: '39053344705', nasc: '10101985' });
  assert.equal(await senha(), 'C003', 'o mesmo cadastro não gera duas senhas');
  assert.match(await corpo(), /Você já tinha uma senha hoje/);
  await concluir();

  // ---------- 2. cadastro sem marcação hoje: vira "sem agendamento" sozinho ----------
  await page.getByRole('button', { name: 'Começar' }).click();
  await digitar('#f-cpf', '12345678909');
  await digitar('#f-nasc', '10101985');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Não achamos marcação para hoje').waitFor();
  await foto('3b-sem-marcacao');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Está tudo certo' }).click();
  await page.getByLabel(/Confirmo que sou o paciente/).check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Senha retirada' }).waitFor();
  assert.equal(await senha(), 'C004');
  assert.match(await corpo(), /sem agendamento/);
  await concluir();

  // ---------- 4. cadastro não achado: sem digitar o nome de novo ----------
  for (const [cpf, nasc, esperada] of [['11144477735', '01011980', 'C005'], ['52998224725', '01011990', 'C006']]) {
    await page.getByRole('button', { name: 'Começar' }).click();
    await digitar('#f-cpf', cpf);
    await digitar('#f-nasc', nasc);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByText('Não encontramos esse CPF').waitFor();
    assert.equal(await page.locator('#f-nome').count(), 0, 'não pede o nome de novo');
    await page.getByRole('button', { name: 'Pegar senha mesmo assim' }).click();
    await page.getByRole('heading', { name: 'Senha retirada' }).waitFor();
    assert.equal(await senha(), esperada);
    // o paciente NUNCA vê o que o sistema achou (ou não) no cadastro: a tela é a mesma nos dois casos
    assert.doesNotMatch(await corpo(), /PACIENTE DE TESTE|Paciente de teste|localizado|encontrado|divergente/i);
    await concluir();
  }

  // ---------- 5. fila na tela da equipe ----------
  await page.getByRole('button', { name: 'Tela da equipe (só no teste)' }).click();
  assert.match(await titulo(), /Fila de chegada/);
  const ordem = () => page.locator('.ck-linha .ck-num').allInnerTexts();
  assert.deepEqual(await ordem(), ['P002', 'C001', 'C003', 'C004', 'C005', 'C006'], 'preferencial primeiro; depois por hora de chegada');
  const t = await page.locator('.ck-fila').innerText();
  assert.match(t, /Com agendamento/);
  assert.match(t, /Identidade conferida/);
  assert.match(t, /PACIENTE SEM MARCACAO DE TESTE\s+Sem agendamento/, 'quem não tinha marcação aparece como sem agendamento');
  assert.match(t, /CPF existe, mas o nascimento não confere/);
  assert.match(t, /Cadastro não localizado/);
  await foto('11-equipe');
  await page.getByRole('button', { name: 'Chamar o próximo' }).click();
  assert.match(await page.locator('.ck-linha.chamado').innerText(), /P002[\s\S]*CHAMADO/);
  await page.getByRole('button', { name: 'Atendido P002' }).click();
  assert.deepEqual(await ordem(), ['C001', 'C003', 'C004', 'C005', 'C006']);
  await page.getByRole('button', { name: 'Voltar' }).click();

  // "É a sua vez!" chega à tela do paciente quando a equipe chama
  await semAgendamento({ nome: 'Ana de Teste', sexo: 'Feminino', pref: true });
  assert.equal(await senha(), 'P007');
  await page.evaluate(() => window.CSI_CHECKIN_INTEGRACAO.equipe.chamarProximo());
  await page.getByRole('button', { name: 'Atualizar minha posição' }).click();
  await page.getByText('É a sua vez!').waitFor();
  await foto('12-sua-vez');
  await concluir();

  // tablet / tela larga (como a recepção do Klingo)
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.getByRole('button', { name: 'Começar' }).click();
  await foto('13-largo');

  assert.deepEqual(erros, [], 'erros no console');
  console.log('ok: protótipo percorrido sem erro. Screenshots em testes/saida/');
} finally {
  await browser.close();
}
