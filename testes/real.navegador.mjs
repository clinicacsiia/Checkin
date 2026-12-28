// Integração REAL (padrão da página) com a Edge Function SIMULADA pelo navegador (page.route): nenhuma rede de verdade, dados inventados.
// Confere: pedidos certos à função, nenhum id P… nem CPF de filho na tela, mesma mensagem para "não achou", etapa dos filhos,
// "Chegada registrada" só quando o servidor confirma, aviso honesto quando gravação/check-in estão desligados, faixa de teste e nenhum erro no console.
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
const FILHOS = [{ id: '00000000-0000-0000-0000-0000000000f1', nome: 'FILHA', nascimento: '2018-03-10' }];
let ambiente = { modo: 'teste', grava: 'nao', faz_checkin: 'nao' }, desligado = false, comFilhos = true, respostaConfirmar = null, ultimoConfirmar = null, respostaFila = null, ultimoFila = null;
await page.route('**/functions/v1/checkin-klingo', async (route) => {
  const c = JSON.parse(route.request().postData());
  pedidos.push(c.acao);
  const r = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  if (c.acao === 'estado') return r({ ok: true, ...ambiente });
  if (c.acao === 'identificar') return r(desligado ? { ok: false, motivo: 'desligado' } : c.nascimento === '1990-05-20' ? { ok: true, sessao: 'x'.repeat(64) } : { ok: false, motivo: 'nao_encontrado' });
  if (c.acao === 'filhos') return r({ ok: true, filhos: comFilhos ? FILHOS : [] });
  if (c.acao === 'escolher') return r(c.filho && c.filho !== FILHOS[0].id ? { ok: false, motivo: 'filho' } : { ok: true });
  if (c.acao === 'marcacoes') return r({ ok: true, marcacoes: [{ id: '7', hora: '08:20', procedimento: 'ULTRASSOM DE TESTE', unidade: 'U', profissional: 'DR T', status: 'agendado' }] });
  if (c.acao === 'cadastro') return r({ ok: true, cadastro: CAD });
  if (c.acao === 'confirmar') { ultimoConfirmar = c; return r({ ok: true, ...respostaConfirmar }); }
  if (c.acao === 'fila_entrar') { ultimoFila = c; return r(respostaFila); }
  return r({ ok: false });
});
const url = pathToFileURL(path.join(raiz, 'index.html')).href;   // sem parâmetro: a integração real é o padrão
const titulo = () => page.locator('h1').first().innerText();
async function ident(cpf, nasc) { await page.fill('#f-cpf', ''); await page.type('#f-cpf', cpf); await page.fill('#f-nasc', ''); await page.type('#f-nasc', nasc); await page.getByRole('button', { name: 'Continuar' }).click(); }
async function ateConfirmar(celular) {
  await page.getByRole('button', { name: 'Continuar' }).click();            // marcações → conferir
  if (celular) {
    await page.getByRole('button', { name: 'Corrigir Contato' }).click();
    await page.fill('#f-celular', ''); await page.type('#f-celular', celular);
    await page.fill('#f-email', 'teste@exemplo.com');   // e-mail também é obrigatório
    await page.getByRole('button', { name: 'Salvar' }).click();
  }
  const seguir = page.getByRole('button', { name: /Revisar e confirmar|Está tudo certo/ });
  // regra: só continua com tudo preenchido (menos telefone fixo e convênio). O cadastro fictício vem incompleto.
  assert.ok(await seguir.isDisabled(), 'com campo obrigatório vazio não continua');
  const aviso = await page.locator('.ck-aviso').innerText();
  assert.match(aviso, /RG/); assert.doesNotMatch(aviso, /Telefone fixo|Operadora|Plano/);
  const preencher = async (grupo, campos) => {
    await page.getByRole('button', { name: 'Corrigir ' + grupo }).click();
    for (const [id, v] of Object.entries(campos)) await page.fill('#f-' + id, v);
    await page.getByRole('button', { name: 'Salvar' }).click();
  };
  await preencher('Dados pessoais', { rg: '1234567', mae: 'mãe de teste' });
  assert.ok(await seguir.isDisabled(), 'ainda faltam número, complemento e bairro');
  if (!celular) await preencher('Contato', { email: 'teste@exemplo.com' });
  await preencher('Endereço', { numero: '10', complemento: 'casa', bairro: 'Centro' });
  assert.ok(await seguir.isEnabled(), 'tudo preenchido libera');
  await seguir.click();
}
try {
  await page.goto(url);
  assert.equal(await page.locator('#faixaTeste').count(), 0, 'não há faixa de teste: só produção');
  await page.getByRole('button', { name: 'Começar' }).click();
  desligado = true; await ident('52998224725', '20051990');
  await page.getByText('ainda não está disponível').waitFor();
  desligado = false; await ident('52998224725', '01011991');
  await page.getByText('Não encontramos esse CPF').waitFor();

  // ---- responsável com filho: etapa "Quem vai ser atendido?"
  await ident('52998224725', '20051990');
  await page.getByRole('heading', { name: 'Quem vai ser atendido?' }).waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(), /Silva|\d{3}\.\d{3}/);
  await page.getByRole('button', { name: /Filha/ }).click();
  await page.getByText('Marcação nº').waitFor();
  await page.getByRole('button', { name: 'Trocar paciente' }).click();
  await page.getByRole('button', { name: /Eu mesmo/ }).click();
  await page.getByText('Marcação nº').waitFor();
  assert.match(await titulo(), /Olá, Paciente/);
  assert.ok(!(await page.content()).includes('P123'), 'nenhum id P… na tela');

  // ---- tudo desligado no servidor: aviso honesto e tela final SEM "pronto"
  respostaConfirmar = { gravados: [], pendentes: ['contato.celular'], checkin: [{ id: '7', ok: false }], checkin_desligado: true };
  await ateConfirmar('71988887777');
  const aviso = await page.locator('main').innerText();
  assert.match(aviso, /não vão direto para o sistema/); assert.match(aviso, /recepção registra a sua chegada/);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Dados conferidos' }).waitFor();
  const fim = await page.locator('main').innerText();
  assert.match(fim, /procure a recepção e diga que você chegou/); assert.doesNotMatch(fim, /será chamado pelo nome/);
  assert.match(fim, /número da marcação: 7/);
  assert.equal(ultimoConfirmar.manter, true, 'responsável com filhos mantém a sessão');
  assert.equal(ultimoConfirmar.alteracoes['contato.celular'], '71988887777'); assert.equal(ultimoConfirmar.alteracoes['pessoais.rg'], '1234567');

  // ---- tudo ligado e confirmado pelo servidor: AÍ SIM "Chegada registrada"
  await page.getByRole('button', { name: 'Atender outro filho' }).click();
  await page.getByRole('button', { name: /Eu mesmo/ }).click();
  ambiente = { modo: 'sim', grava: 'direto', faz_checkin: 'sim' };
  respostaConfirmar = { gravados: ['contato.celular'], pendentes: [], checkin: [{ id: '7', ok: true }], checkin_desligado: false };
  await page.getByText('Marcação nº').waitFor();
  await ateConfirmar('71988887777');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Chegada registrada' }).waitFor();
  assert.match(await page.locator('main').innerText(), /será chamado pelo nome/);
  assert.match(await page.locator('main').innerText(), /Atualizado no cadastro: Celular/);

  // ---- sem filhos: a etapa não aparece; o Klingo não confirmou a chegada: nunca "registrada"
  await page.getByRole('button', { name: 'Concluir' }).click();
  comFilhos = false; respostaConfirmar = { gravados: [], pendentes: [], checkin: [{ id: '7', ok: false }], checkin_desligado: false };
  await page.getByRole('button', { name: 'Começar' }).click();
  await ident('52998224725', '20051990');
  await page.getByText('Marcação nº').waitFor();
  await ateConfirmar(null);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await page.getByRole('heading', { name: 'Dados conferidos' }).waitFor();
  assert.match(await page.locator('main').innerText(), /Não conseguimos registrar a chegada/);
  assert.equal(ultimoConfirmar.manter, false);

  // ---- recarregar: continua sem faixa de teste
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Começar' }).waitFor();
  assert.equal(await page.locator('#faixaTeste').count(), 0);
  assert.ok(pedidos.includes('filhos') && pedidos.includes('escolher') && pedidos.includes('estado'));

  // ================= FILA LIGADA (checkin_fila = sim): duas portas, contato com WhatsApp e senha =================
  ambiente = { modo: 'sim', grava: 'direto', faz_checkin: 'sim', fila: 'sim' };
  await page.reload();
  await page.getByRole('button', { name: /Tenho marcação para hoje/ }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Começar' }).count(), 0, 'com a fila ligada a tela inicial tem as duas portas');
  const lerTexto = () => page.locator('main').innerText();
  const heading = (nome) => page.getByRole('heading', { name: nome }).waitFor();

  // ---- porta 2: vim sem marcação
  await page.getByRole('button', { name: /Vim sem marcação/ }).click();
  await heading('Vim sem marcação');
  await page.getByRole('button', { name: 'Continuar' }).click();                       // tudo vazio
  assert.match(await page.locator('#c-nome .msg').innerText(), /nome e sobrenome/i);
  assert.ok(await page.locator('#c-motivo .msg').isVisible());
  await page.fill('#f-nome', 'Maria de Teste'); await page.selectOption('#f-motivo', 'exame');
  assert.equal(await page.locator('#c-nome .msg').count(), 0, 'erro some ao digitar');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await heading('Como podemos falar com você?');
  assert.equal(await page.inputValue('#f-celular'), '', 'sem cadastro: nada vem preenchido');
  assert.ok(await page.locator('#c-outroZap').isHidden(), 'campo do outro WhatsApp escondido');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-celular .msg').innerText(), /obrigat/i);
  assert.match(await page.locator('#c-zap .msg').innerText(), /Escolha/);
  await page.type('#f-celular', '7133334444');                                         // fixo no lugar do celular
  await page.selectOption('#f-zap', 'outro');
  assert.ok(await page.locator('#c-outroZap').isVisible(), 'campo do outro WhatsApp aparece');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-celular .msg').innerText(), /Celular/);
  await page.fill('#f-celular', ''); await page.type('#f-celular', '71955554444');
  assert.equal(await page.inputValue('#f-celular'), '(71) 95555-4444');
  await page.selectOption('#f-zap', 'sim');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-email .msg').innerText(), /obrigat/i, 'e-mail é obrigatório também sem marcação');
  await page.fill('#f-email', 'maria@exemplo.com');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await heading('Confirmar');
  const conf = await lerTexto();
  assert.match(conf, /MARIA DE TESTE/); assert.match(conf, /WhatsApp\s*\(71\) 95555-4444/); assert.match(conf, /fila de quem não tem marcação/);
  assert.doesNotMatch(conf, /CPF|nascimento/i, 'sem marcação não pede nem mostra CPF e nascimento');
  const entrar = page.getByRole('button', { name: 'Entrar na fila' });
  assert.ok(await entrar.isDisabled(), 'sem aceite não entra');
  await page.getByRole('checkbox').check();
  respostaFila = { ok: false, motivo: 'bloqueado' };                                   // o servidor recusa: a tela não diz "pronto"
  await entrar.click();
  await page.getByText('Muitos check-ins agora').waitFor();
  assert.match(await page.locator('h1').first().innerText(), /Confirmar/);
  respostaFila = { ok: true, fila: { tipo: 'sem_marcacao', senha: 7, posicao: 2, a_frente: 1 } };
  await entrar.click();
  await heading('Você está na fila');
  const p2 = await lerTexto();
  assert.match(p2, /Sua senha\s*7/); assert.match(p2, /Fila de quem não tem marcação/); assert.match(p2, /1 pessoa na sua frente/); assert.match(p2, /chamado pelo nome ou pela senha/);
  assert.deepEqual(ultimoFila.contato, { celular: '71955554444', telefone: '', email: 'maria@exemplo.com', whatsapp: '71955554444' });
  assert.equal(ultimoFila.nome, 'MARIA DE TESTE'); assert.equal(ultimoFila.motivo, 'exame');
  assert.ok(!('cpf' in ultimoFila) && !('nascimento' in ultimoFila), 'nada de CPF e nascimento na fila sem marcação');
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: /Vim sem marcação/ }).waitFor();

  // ---- porta 1: tenho marcação (celular, WhatsApp, telefone e e-mail num passo só; o Klingo recebe o que mudou)
  comFilhos = false;
  await page.getByRole('button', { name: /Tenho marcação para hoje/ }).click();
  await ident('52998224725', '20051990');
  await page.getByText('Marcação nº').waitFor();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await heading('Como podemos falar com você?');
  assert.equal(await page.inputValue('#f-celular'), '(71) 90000-0000', 'o celular vem do Klingo');
  await page.getByRole('button', { name: 'Continuar' }).click();
  assert.match(await page.locator('#c-zap .msg').innerText(), /Escolha/);
  assert.match(await page.locator('#c-email .msg').innerText(), /obrigat/i, 'quem tem cadastro segue a regra do e-mail');
  await page.fill('#f-celular', ''); await page.type('#f-celular', '71988887777');
  await page.selectOption('#f-zap', 'outro'); await page.type('#f-outroZap', '71977776666');
  await page.type('#f-telefone', '7133334444'); await page.fill('#f-email', 'Novo@Exemplo.com');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await heading('Confira seus dados');
  assert.equal(await page.getByRole('button', { name: 'Corrigir Contato' }).count(), 0, 'o contato tem passo próprio');
  for (const [grupo, campos] of [['Dados pessoais', { rg: '1234567', mae: 'mãe de teste' }], ['Endereço', { numero: '10', complemento: 'casa', bairro: 'Centro' }]]) {
    await page.getByRole('button', { name: 'Corrigir ' + grupo }).click();
    for (const [id, v] of Object.entries(campos)) await page.fill('#f-' + id, v);
    await page.getByRole('button', { name: 'Salvar' }).click();
  }
  await page.getByRole('button', { name: /Revisar e confirmar/ }).click();
  const conf2 = await lerTexto();
  assert.match(conf2, /WhatsApp\s*\(71\) 97777-6666/); assert.match(conf2, /fila de quem tem marcação/);
  await page.getByRole('checkbox').check();
  respostaConfirmar = { gravados: ['contato.celular', 'contato.telefone', 'contato.email'], pendentes: [], checkin: [{ id: '7', ok: true }], checkin_desligado: false, fila: { tipo: 'com_marcacao', senha: 8, posicao: 3, a_frente: 2 } };
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await heading('Chegada registrada');
  const p1 = await lerTexto();
  assert.match(p1, /Sua senha\s*8/); assert.match(p1, /Fila de quem tem marcação/); assert.match(p1, /2 pessoas na sua frente/); assert.match(p1, /chamado pelo nome ou pela senha/);
  assert.deepEqual(ultimoConfirmar.contato, { celular: '71988887777', telefone: '7133334444', email: 'novo@exemplo.com', whatsapp: '71977776666' });
  assert.equal(ultimoConfirmar.alteracoes['contato.celular'], '71988887777'); assert.equal(ultimoConfirmar.alteracoes['contato.email'], 'novo@exemplo.com');
  assert.ok(!('whatsapp' in ultimoConfirmar.alteracoes) && !Object.keys(ultimoConfirmar.alteracoes).some((k) => /zap/i.test(k)), 'o WhatsApp não vai como correção do Klingo');
  await page.getByRole('button', { name: 'Concluir' }).click();

  // ---- fila ligada mas o servidor não colocou na fila: nunca "pronto"
  await page.getByRole('button', { name: /Tenho marcação para hoje/ }).click();
  await ident('52998224725', '20051990');
  await page.getByText('Marcação nº').waitFor();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.selectOption('#f-zap', 'sim'); await page.fill('#f-email', 'novo@exemplo.com');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await heading('Confira seus dados');
  for (const [grupo, campos] of [['Dados pessoais', { rg: '1234567', mae: 'mãe de teste' }], ['Endereço', { numero: '10', complemento: 'casa', bairro: 'Centro' }]]) {
    await page.getByRole('button', { name: 'Corrigir ' + grupo }).click();
    for (const [id, v] of Object.entries(campos)) await page.fill('#f-' + id, v);
    await page.getByRole('button', { name: 'Salvar' }).click();
  }
  await page.getByRole('button', { name: /Revisar e confirmar/ }).click();
  await page.getByRole('checkbox').check();
  respostaConfirmar = { gravados: [], pendentes: [], checkin: [{ id: '7', ok: true }], checkin_desligado: false, fila: null };
  await page.getByRole('button', { name: 'Confirmar check-in' }).click();
  await heading('Chegada registrada');
  const p3 = await lerTexto();
  assert.match(p3, /Não conseguimos colocar você na fila/); assert.doesNotMatch(p3, /será chamado pelo nome/);
  await page.getByRole('button', { name: 'Concluir' }).click();

  // ---- fila desligada de novo: a tela volta a ser a de sempre
  ambiente = { modo: 'sim', grava: 'direto', faz_checkin: 'sim', fila: 'nao' };
  await page.reload();
  await page.getByRole('button', { name: 'Começar' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Vim sem marcação/ }).count(), 0);
  assert.ok(pedidos.includes('fila_entrar'));
  assert.deepEqual(erros, [], 'erros no console: ' + erros.join(' | '));
  console.log('PASS integração real: filhos, avisos honestos, chegada só quando confirmada, sem faixa de teste; duas portas e duas filas (com a chave ligada) e tela de sempre (desligada)');
} finally { await browser.close(); }
