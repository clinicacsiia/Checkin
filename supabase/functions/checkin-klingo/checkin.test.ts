// Teste sem rede, com dados INVENTADOS. Rodar: node --experimental-strip-types supabase/functions/checkin-klingo/checkin.test.ts
import assert from "node:assert/strict";
import { mapearCadastro, mapearMarcacoes, tratar, hojeBrasilia, planejar, montarCorpo, acharFilho } from "./checkin.ts";
import { KlingoErro } from "./klingo-api.ts";

const CPF = "52998224725", NASC = "1990-05-20", TOKEN = "t".repeat(64);
let chamadas: string[] = [];
const bd = (o: Record<string, unknown> = {}) => (nome: string, args: Record<string, unknown>) => {
  chamadas.push(nome + ":" + JSON.stringify(args));
  const padrao: Record<string, unknown> = {
    checkin_tentativa: { ok: true }, klingo_identidade_registrar: { ok: true }, checkin_sessao_abrir: { ok: true, token: TOKEN },
    checkin_sessao_validar: { ok: true, sessao: "s1", klingo_id: "P123" }, checkin_evento_gravar: { ok: true }, checkin_sessao_encerrar: { ok: true },
    checkin_opcoes: { modo: "sim", grava: "nao", faz_checkin: "nao", campos: ["contato_celular"] },
    checkin_operacao_iniciar: { ok: true, nova: true }, checkin_operacao_concluir: { ok: true }, checkin_pendencia_registrar: { ok: true, registrada: true },
    checkin_filhos_listar: { ok: true, filhos: [] }, checkin_sessao_filho: { ok: true },
    checkin_fila_entrar: { ok: true, tipo: "sem_marcacao", senha: 5, posicao: 2, a_frente: 1, ja_estava: false },
  };
  return Promise.resolve({ data: nome in o ? o[nome] : padrao[nome] });
};
const paciente = { id: "P123", nome: "PACIENTE DE TESTE", sexo: "f", dt_nasc: NASC, mae: "MAE TESTE", docs: { cpf: CPF, rg: "123" }, contatos: { celular: "(71) 90000-0000", email: "a@b.c" },
  endereco: { cep: "40000-000", endereco: "Rua T", cidade: "Salvador", uf: "ba" }, convenio: { nome: "OPERADORA T", matricula: "999", validade: "2026-12-31" } };
const api = (o: Record<string, unknown> = {}): any => ({
  pacientePorCpf: async () => ("cpf" in o ? o.cpf : paciente),
  login: async (id: string) => ({ token: "tk", user: { id: "logado" in o ? o.logado : id } }),
  vouchers: async () => [{ id: 7, status: "agendado", data: "2026-12-04", hora: "08:20:00", procedimento: { descr: "ULTRASSOM" }, unidade: { nome: "U" }, realizador: { nome: "DR T" } },
    { id: 8, status: "agendado", data: "2026-12-05", hora: "09:00" }],
  paciente: async () => paciente,
});
const d = (bdo = {}, apio = {}) => ({ rpc: bd(bdo), api: api(apio), hoje: () => "2026-12-04" });
let n = 0; const t = async (nome: string, f: () => Promise<void> | void) => { chamadas = []; await f(); n++; console.log("PASS", nome); };

await t("identificar ok devolve só o token (nunca o id P…)", async () => {
  const r = await tratar({ acao: "identificar", cpf: CPF, nascimento: NASC }, d());
  assert.deepEqual(r.corpo, { ok: true, sessao: TOKEN }); assert.ok(!JSON.stringify(r).includes("P123"));
});
await t("desligado/bloqueado vêm do banco", async () => {
  assert.equal((await tratar({ acao: "identificar", cpf: CPF, nascimento: NASC }, d({ checkin_tentativa: { ok: false, motivo: "desligado" } }))).corpo.motivo, "desligado");
  assert.equal((await tratar({ acao: "identificar", cpf: CPF, nascimento: NASC }, d({ checkin_tentativa: { ok: false, motivo: "muitas_tentativas" } }))).corpo.motivo, "bloqueado");
  assert.ok(!chamadas.some((c) => c.startsWith("klingo_identidade_registrar")), "limite barrado não consulta o Klingo");
});
await t("nascimento errado e CPF inexistente dão a MESMA resposta", async () => {
  const a = await tratar({ acao: "identificar", cpf: CPF, nascimento: "1991-01-01" }, d());
  const b = await tratar({ acao: "identificar", cpf: CPF, nascimento: NASC }, d({}, { cpf: null }));
  assert.deepEqual(a.corpo, b.corpo); assert.equal(a.corpo.motivo, "nao_encontrado");
  assert.ok(!chamadas.some((c) => c.startsWith("checkin_sessao_abrir")));
});
await t("id sem P (pré-cadastro) → pre_cadastro, sem sessão", async () => {
  const r = await tratar({ acao: "identificar", cpf: CPF, nascimento: NASC }, d({}, { cpf: { ...paciente, id: "55" } }));
  assert.equal(r.corpo.motivo, "pre_cadastro");
});
await t("formato inválido", async () => { assert.equal((await tratar({ acao: "identificar", cpf: "123", nascimento: NASC }, d())).status, 400); });
await t("marcações: só as de hoje, no formato da tela", async () => {
  const r = await tratar({ acao: "marcacoes", sessao: TOKEN }, d());
  assert.deepEqual(r.corpo.marcacoes, [{ id: "7", hora: "08:20", procedimento: "ULTRASSOM", unidade: "U", profissional: "DR T", status: "agendado" }]);
});
await t("cadastro: mapeia para o contrato, telefones e CEP só com dígitos", async () => {
  const c: any = (await tratar({ acao: "cadastro", sessao: TOKEN }, d())).corpo.cadastro;
  assert.equal(c.contato.celular, "71900000000"); assert.equal(c.endereco.cep, "40000000"); assert.equal(c.endereco.uf, "BA"); assert.equal(c.pessoais.sexo, "F");
  assert.equal(c.convenio.validade, "2026-12-31");
  assert.ok(!chamadas.join().includes("PACIENTE DE TESTE"), "o cadastro não vai para o banco");
});
await t("sessão inválida/expirada → 401, sem tocar no Klingo", async () => {
  assert.equal((await tratar({ acao: "cadastro", sessao: TOKEN }, d({ checkin_sessao_validar: { ok: false, motivo: "expirada" } }))).corpo.motivo, "expirada");
  assert.equal((await tratar({ acao: "cadastro", sessao: "curto" }, d())).status, 401);
});
await t("login que abre OUTRO paciente é descartado", async () => {
  const r = await tratar({ acao: "cadastro", sessao: TOKEN }, d({}, { logado: "P999" }));
  assert.equal(r.status, 502); assert.ok(!("cadastro" in r.corpo));
});
await t("confirmar com tudo DESLIGADO (padrão): nada vai ao Klingo, tudo vira pendência", async () => {
  const quebra: any = { ...api(), atualizarPaciente: async () => { throw new Error("não deveria gravar"); }, checkin: async () => { throw new Error("não deveria fazer check-in"); } };
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "71988887777", "endereco.cep": "41000000" }, marcacoes: [7, "x"] }, { rpc: bd(), api: quebra, hoje: () => "2026-12-04" });
  assert.deepEqual(r.corpo, { ok: true, gravados: [], pendentes: ["contato.celular", "endereco.cep"], checkin: [{ id: "7", ok: false }], checkin_desligado: true });
  assert.ok(chamadas.some((c) => c.startsWith("checkin_pendencia_registrar") && c.includes('"p_campos":["contato_celular","endereco_cep"]') && c.includes('"p_marcacoes":["7"]')));
  assert.ok(chamadas.some((c) => c.includes('"p_campos":["contato_celular","endereco_cep"]')));
  assert.ok(!chamadas.join().includes("71988887777"), "valor digitado não vai ao banco");
  assert.ok(chamadas.some((c) => c.startsWith("checkin_sessao_encerrar")));
});

// ---- gravação direta: só campo liberado, só o que mudou, com leitura de volta
const LIGADO = { checkin_opcoes: { modo: "sim", grava: "direto", faz_checkin: "sim", campos: ["contato_celular", "convenio_matricula"] } };
function apiGrava(o: { ignora?: boolean; falhaPut?: unknown; vouchers?: any[]; falhaCheckin?: unknown; semConfirmar?: boolean } = {}) {
  const reg = { puts: [] as any[], checkins: [] as any[] };
  const estado = JSON.parse(JSON.stringify(paciente)); const vs = o.vouchers ?? [{ id: 7, status: "agendado", data: "2026-12-04", hora: "08:20" }, { id: 9, status: "agendado", data: "2026-12-04", hora: "09:00" }];
  const a: any = { ...api(), reg,
    paciente: async () => estado,
    vouchers: async () => vs.map((v) => ({ ...v })),
    atualizarPaciente: async (_t: string, corpo: any) => { reg.puts.push(corpo); if (o.falhaPut) throw o.falhaPut; if (!o.ignora) { Object.assign(estado.contatos, corpo.contatos ?? {}); Object.assign(estado.convenio, corpo.convenio ?? {}); } return {}; },
    checkin: async (_t: string, id: any) => { reg.checkins.push(id); if (o.falhaCheckin) throw o.falhaCheckin; if (!o.semConfirmar) vs.find((v) => String(v.id) === String(id)).status = "checkin"; return {}; },
  };
  return a;
}
await t("gravação direta: manda só o trecho que mudou e confirma lendo de volta", async () => {
  const a = apiGrava();
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "(71) 98888-7777" }, marcacoes: [] }, { rpc: bd(LIGADO), api: a, hoje: () => "2026-12-04" });
  assert.deepEqual(a.reg.puts, [{ contatos: { celular: "71988887777" } }], "só o celular, só dígitos");
  assert.deepEqual(r.corpo, { ok: true, gravados: ["contato.celular"], pendentes: [], checkin: [], checkin_desligado: false });
  assert.ok(chamadas.some((c) => c.startsWith("checkin_operacao_concluir") && c.includes('"p_estado":"sucesso"')));
  assert.ok(!chamadas.join().includes("98888"), "o valor nunca vai ao banco");
});
await t("Klingo responde 200 e IGNORA o campo: vira pendência, nunca sucesso", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "71988887777" }, marcacoes: [] }, { rpc: bd(LIGADO), api: apiGrava({ ignora: true }), hoje: () => "2026-12-04" });
  assert.deepEqual([r.corpo.gravados, r.corpo.pendentes], [[], ["contato.celular"]]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_operacao_concluir") && c.includes('"p_estado":"falha"') && c.includes("nao_gravou")));
});
await t("campo fora da lista liberada, valor inválido, vazio e chave estranha NÃO são gravados", async () => {
  const a = apiGrava();
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "pessoais.mae": "MARIA", "contato.celular": "123", "convenio.matricula": "", "pessoais.nome": "OUTRO NOME", "x;drop": "1" }, marcacoes: [] }, { rpc: bd(LIGADO), api: a, hoje: () => "2026-12-04" });
  assert.equal(a.reg.puts.length, 0);
  assert.deepEqual(r.corpo.pendentes, ["pessoais.mae", "contato.celular", "convenio.matricula", "pessoais.nome"]);
});
await t("queda no PUT: tudo pendente; resultado incerto não é dado como sucesso", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "71988887777" }, marcacoes: [] }, { rpc: bd(LIGADO), api: apiGrava({ falhaPut: new KlingoErro(0, "/paciente", "timeout") }), hoje: () => "2026-12-04" });
  assert.deepEqual([r.corpo.gravados, r.corpo.pendentes], [[], ["contato.celular"]]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_operacao_concluir") && c.includes('"p_estado":"incerto"') && c.includes('"p_codigo":"timeout"')));
});
await t("clique duplo / operação já feita: não chama o Klingo de novo", async () => {
  const a = apiGrava();
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "71988887777" }, marcacoes: [] }, { rpc: bd({ ...LIGADO, checkin_operacao_iniciar: { ok: true, nova: false, estado: "executando" } }), api: a, hoje: () => "2026-12-04" });
  assert.equal(a.reg.puts.length, 0); assert.deepEqual(r.corpo.pendentes, ["contato.celular"]);
});
await t("convênio: leva o id/plano ATUAIS; sem id do convênio vai para a recepção", async () => {
  const g = planejar({ "convenio.matricula": "abc 123", "convenio.validade": "31/12/2027" }, new Set(["convenio_matricula", "convenio_validade"]), true);
  assert.deepEqual(g.pendentes, []); assert.deepEqual(planejar({ "convenio.validade": "31/02/2027" }, new Set(["convenio_validade"]), true).pendentes, ["convenio.validade"], "data que não existe");
  assert.deepEqual(montarCorpo(g.grava, { convenio: { id: "01", id_plano: "05" } }).corpo, { convenio: { matricula: "ABC 123", validade: "2027-12-31", id: "01", id_plano: "05" } });
  assert.deepEqual(montarCorpo(planejar({ "pessoais.nome_social": "joana" }, new Set(["pessoais_nome_social"]), true).grava, null).corpo, { nome_social: "JOANA" });
  // endereço: o Klingo substitui o bloco inteiro, então o PUT leva o que já existe + a mudança (nada some)
  const e = planejar({ "endereco.numero": "10" }, new Set(["endereco_numero"]), true);
  assert.deepEqual(montarCorpo(e.grava, { endereco: { cep: "41925790", endereco: "RUA X", complemento: "AP 1", bairro: "CENTRO", cidade: "", uf: "BA", extra: "ignorado" } }).corpo,
    { endereco: { cep: "41925790", endereco: "RUA X", numero: "10", complemento: "AP 1", bairro: "CENTRO", uf: "BA" } });
  assert.deepEqual(montarCorpo(e.grava, null).corpo, { endereco: { numero: "10" } }, "sem leitura prévia manda só a mudança");
  assert.deepEqual(montarCorpo(g.grava, { convenio: {} }).semConvenio, ["convenio.matricula", "convenio.validade"]);
});

// ---- check-in pela API
await t("check-in: só marcação de HOJE da própria lista, com confirmação lendo de volta", async () => {
  const a = apiGrava();
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7", "9", "1234", "7"] }, { rpc: bd(LIGADO), api: a, hoje: () => "2026-12-04" });
  assert.deepEqual(a.reg.checkins, ["7", "9"], "id fora da lista do paciente nunca vai ao Klingo; repetido uma vez só");
  assert.deepEqual(r.corpo.checkin, [{ id: "7", ok: true }, { id: "9", ok: true }, { id: "1234", ok: false }]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_pendencia_registrar") && c.includes('"p_marcacoes":["1234"]')));
});
await t("check-in: marcação de outro dia não é feita; já com chegada conta como ok sem chamar de novo", async () => {
  const a = apiGrava({ vouchers: [{ id: 7, status: "checkin", data: "2026-12-04" }, { id: 9, status: "agendado", data: "2026-12-05" }] });
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7", "9"] }, { rpc: bd(LIGADO), api: a, hoje: () => "2026-12-04" });
  assert.equal(a.reg.checkins.length, 0); assert.deepEqual(r.corpo.checkin, [{ id: "7", ok: true }, { id: "9", ok: false }]);
});
await t("check-in recusado (403 outra data): falha, nunca 'chegada registrada'", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"] }, { rpc: bd(LIGADO), api: apiGrava({ falhaCheckin: new KlingoErro(403, "/checkin", "outra_data") }), hoje: () => "2026-12-04" });
  assert.deepEqual(r.corpo.checkin, [{ id: "7", ok: false }]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_operacao_concluir") && c.includes('"p_estado":"falha"') && c.includes("outra_data")));
});
await t("check-in sem confirmação na leitura de volta: incerto, não ok", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"] }, { rpc: bd(LIGADO), api: apiGrava({ semConfirmar: true }), hoje: () => "2026-12-04" });
  assert.deepEqual(r.corpo.checkin, [{ id: "7", ok: false }]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_operacao_concluir") && c.includes('"p_estado":"incerto"')));
});
await t("faz_checkin desligado: nenhuma chamada de check-in", async () => {
  const a = apiGrava();
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], manter: true }, { rpc: bd({ checkin_opcoes: { modo: "sim", grava: "direto", faz_checkin: "nao", campos: [] } }), api: a, hoje: () => "2026-12-04" });
  assert.equal(a.reg.checkins.length, 0); assert.equal(r.corpo.checkin_desligado, true);
  assert.ok(!chamadas.some((c) => c.startsWith("checkin_sessao_encerrar")), "manter: a sessão continua para o próximo filho");
});

// ---- filhos
const FILHA = { ok: true, nome: "FILHA DE TESTE DA SILVA", nascimento: "2018-03-10", cpf: "", telefone: "71900000001" };
await t("filhos: lista só id, primeiro nome e nascimento", async () => {
  const r = await tratar({ acao: "filhos", sessao: TOKEN }, d({ checkin_filhos_listar: { ok: true, filhos: [{ id: "00000000-0000-0000-0000-0000000000f1", nome: "FILHA", nascimento: "2018-03-10", cpf: "123" }, { id: "x", nome: "LIXO" }] } }));
  assert.deepEqual(r.corpo, { ok: true, filhos: [{ id: "00000000-0000-0000-0000-0000000000f1", nome: "FILHA", nascimento: "2018-03-10" }] });
  assert.equal((await tratar({ acao: "filhos", sessao: TOKEN }, d({ checkin_filhos_listar: { ok: false, motivo: "invalida" } }))).status, 401);
});
const F1 = "00000000-0000-0000-0000-0000000000f1";
await t("filho sem CPF: achado pelo celular do responsável + nascimento, com nome conferido", async () => {
  const chamou: any[] = [];
  const a: any = { ...api(), pacientePorCpf: async () => { throw new Error("sem CPF não consulta por CPF"); }, pacientePorTelefone: async (tel: string, nasc: string) => { chamou.push([tel, nasc]); return { token: "x", user: { id: "P777", nome: "Filha de Teste da Silva", nascimento: "2018-03-10" } }; } };
  const r = await tratar({ acao: "escolher", sessao: TOKEN, filho: F1 }, { rpc: bd({ checkin_filho_dados: FILHA }), api: a, hoje: () => "x" });
  assert.deepEqual(r.corpo, { ok: true }); assert.deepEqual(chamou, [["71900000001", "2018-03-10"]]);
  assert.ok(chamadas.some((c) => c.startsWith("checkin_sessao_filho") && c.includes('"p_klingo_id":"P777"')));
});
await t("filho com o CPF do RESPONSÁVEL (42 de 168 casos): o CPF acha o pai, é descartado, e cai no celular", async () => {
  const a: any = { ...api(), pacientePorCpf: async () => ({ id: "P123", nome: "RESPONSAVEL DE TESTE", dt_nasc: "1990-05-20" }), pacientePorTelefone: async () => ({ token: "x", user: { id: "P777", nome: "FILHA DE TESTE DA SILVA", nascimento: "2018-03-10" } }) };
  assert.equal(await acharFilho(a, { ...FILHA, cpf: "52998224725" }), "P777");
});
await t("filho: nome ou nascimento diferente no Klingo = NÃO aceita (nunca abre outra pessoa)", async () => {
  const mk = (user: any): any => ({ ...api(), pacientePorCpf: async () => null, pacientePorTelefone: async () => ({ token: "x", user }) });
  assert.equal(await acharFilho(mk({ id: "P777", nome: "OUTRA CRIANCA SANTOS", nascimento: "2018-03-10" }), FILHA), null);
  assert.equal(await acharFilho(mk({ id: "P777", nome: "FILHA DE TESTE DA SILVA", nascimento: "2018-03-11" }), FILHA), null);
  assert.equal(await acharFilho(mk({ id: "777", nome: "FILHA DE TESTE DA SILVA", nascimento: "2018-03-10" }), FILHA), null, "pré-cadastro (sem P) não vale");
  assert.equal(await acharFilho({ ...api(), pacientePorCpf: async () => { throw new KlingoErro(403, "/paciente/cpf", "paciente_nao_identificado"); }, pacientePorTelefone: async () => null } as any, { ...FILHA, cpf: "52998224725" }), null);
});
await t("escolher: filho sem cadastro no Klingo → filho_sem_cadastro (não cria pré-cadastro); filho de outra conta → recusado", async () => {
  const a: any = { ...api(), pacientePorTelefone: async () => null };
  assert.equal((await tratar({ acao: "escolher", sessao: TOKEN, filho: F1 }, { rpc: bd({ checkin_filho_dados: FILHA }), api: a, hoje: () => "x" })).corpo.motivo, "filho_sem_cadastro");
  assert.equal((await tratar({ acao: "escolher", sessao: TOKEN, filho: F1 }, d({ checkin_filho_dados: { ok: false, motivo: "filho" } }))).corpo.motivo, "filho");
  assert.equal((await tratar({ acao: "escolher", sessao: TOKEN, filho: "não-é-uuid" }, d())).status, 400);
  assert.ok(!chamadas.some((c) => c.startsWith("checkin_sessao_filho")), "nada foi trocado");
});
await t("escolher eu: volta ao responsável", async () => {
  assert.deepEqual((await tratar({ acao: "escolher", sessao: TOKEN, filho: "eu" }, d())).corpo, { ok: true });
  assert.ok(chamadas.some((c) => c.startsWith("checkin_sessao_filho") && c.includes('"p_filho":null')));
});
await t("estado: o que está ligado, sem a lista de campos nem dado de ninguém", async () => { assert.deepEqual((await tratar({ acao: "estado" }, d({ checkin_opcoes: { modo: "teste", grava: "direto", campos: ["x_y"] } }))).corpo, { ok: true, modo: "teste", grava: "direto", faz_checkin: "nao", fila: "nao" }); });
await t("erro do Klingo vira resposta genérica", async () => {
  const quebra: any = { ...api(), login: async () => { throw new Error("CPF 52998224725 deu erro"); } };
  const r = await tratar({ acao: "cadastro", sessao: TOKEN }, { rpc: bd(), api: quebra, hoje: () => "x" });
  assert.ok(!JSON.stringify(r).includes("52998224725"));
});
await t("data de Brasília", () => { assert.equal(hojeBrasilia(new Date("2026-12-05T01:30:00Z")), "2026-12-04"); });

// ---------------------------------------------------------------- filas (parte 3)
const FILA_LIGADA = { checkin_opcoes: { modo: "sim", grava: "nao", faz_checkin: "nao", fila: "sim", campos: [] } };
const CONTATO = { celular: "(71) 98888-7777", telefone: "", email: "Teste@Exemplo.com", whatsapp: "71988887777" };
const chamadaFila = () => { const c = chamadas.find((x) => x.startsWith("checkin_fila_entrar:")); return c ? JSON.parse(c.slice("checkin_fila_entrar:".length)) : null; };
await t("estado: a chave da fila liga a tela nova", async () => {
  assert.equal((await tratar({ acao: "estado" }, d(FILA_LIGADA))).corpo.fila, "sim");
});
await t("sem marcação: só nome, assunto e contato; não toca no Klingo; devolve a senha e a posição", async () => {
  const quebra: any = new Proxy({}, { get: () => () => { throw new Error("não deveria falar com o Klingo"); } });
  const r = await tratar({ acao: "fila_entrar", nome: "maria  de teste", motivo: "exame", contato: CONTATO }, { rpc: bd(), api: quebra, hoje: () => "2026-12-04" });
  assert.deepEqual(r.corpo, { ok: true, fila: { tipo: "sem_marcacao", senha: 5, posicao: 2, a_frente: 1 } });
  assert.deepEqual(chamadaFila(), { p_tipo: "sem_marcacao", p_nome: "MARIA DE TESTE", p_telefone: "71988887777", p_email: "teste@exemplo.com", p_whatsapp: "71988887777", p_motivo: "exame", p_hora: "" });
});
await t("sem marcação: entrada inválida nem chega ao banco (nome de uma palavra, assunto fora da lista, celular fixo, e-mail ruim, WhatsApp curto)", async () => {
  for (const ruim of [{ nome: "Maria" }, { motivo: "texto livre" }, { contato: { ...CONTATO, celular: "7133334444" } }, { contato: { ...CONTATO, email: "x" } }, { contato: { ...CONTATO, whatsapp: "123" } }, { nome: 5 }]) {
    chamadas = [];
    const r = await tratar({ acao: "fila_entrar", nome: "MARIA DE TESTE", motivo: "exame", contato: CONTATO, ...ruim }, d());
    assert.equal(r.status, 400); assert.equal(r.corpo.motivo, "formato"); assert.equal(chamadaFila(), null);
  }
});
await t("sem marcação: desligada, teto do dia e erro do banco viram respostas honestas, sem detalhe", async () => {
  const f = (o: unknown) => tratar({ acao: "fila_entrar", nome: "MARIA DE TESTE", motivo: "exame", contato: CONTATO }, d({ checkin_fila_entrar: o }));
  assert.equal((await f({ ok: false, motivo: "desligado" })).corpo.motivo, "desligado");
  assert.equal((await f({ ok: false, motivo: "limite" })).corpo.motivo, "bloqueado");
  assert.equal((await f({ ok: false, motivo: "qualquer coisa" })).corpo.motivo, "formato");
  assert.equal((await f(null)).corpo.motivo, "erro");
});
await t("sem marcação: WhatsApp vazio = não usa WhatsApp (vai vazio ao banco)", async () => {
  await tratar({ acao: "fila_entrar", nome: "MARIA DE TESTE", motivo: "marcar", contato: { ...CONTATO, whatsapp: "" } }, d());
  assert.equal(chamadaFila().p_whatsapp, ""); assert.equal(chamadaFila().p_motivo, "marcar");
});
await t("confirmar com a fila DESLIGADA (padrão): resposta igual à de antes (sem `fila`) e o banco da fila nem é chamado", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: [], contato: CONTATO }, d());
  assert.ok(!("fila" in r.corpo), "resposta idêntica à de antes"); assert.equal(chamadaFila(), null);
});
await t("confirmar sem `contato` (tela antiga) não entra na fila, mesmo ligada", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: [] }, d(FILA_LIGADA));
  assert.equal(r.corpo.fila, null); assert.equal(chamadaFila(), null);
});
await t("confirmar: marcação DE HOJE conferida no Klingo → fila COM marcação, com a hora; nome vem do Klingo, não da tela", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: CONTATO, nome: "NOME FALSO DA TELA" }, d({ ...FILA_LIGADA, checkin_fila_entrar: { ok: true, tipo: "com_marcacao", senha: 6, posicao: 1, a_frente: 0 } }));
  assert.deepEqual(r.corpo.fila, { tipo: "com_marcacao", senha: 6, posicao: 1, a_frente: 0 });
  const p = chamadaFila(); assert.equal(p.p_tipo, "com_marcacao"); assert.equal(p.p_nome, "PACIENTE DE TESTE"); assert.equal(p.p_hora, "08:20"); assert.equal(p.p_motivo, "");
});
await t("confirmar: mesmo com o check-in da API DESLIGADO, a marcação é conferida no Klingo e a pessoa entra na fila com marcação", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: CONTATO }, d(FILA_LIGADA));
  assert.equal(chamadaFila().p_tipo, "com_marcacao"); assert.ok(r.corpo.fila); assert.equal(r.corpo.checkin_desligado, true);
});
await t("confirmar: id de marcação que NÃO é de hoje (ou inventado) não vale: vai para a fila sem marcação", async () => {
  await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["8", "999"], contato: CONTATO }, d(FILA_LIGADA));
  const p = chamadaFila(); assert.equal(p.p_tipo, "sem_marcacao"); assert.equal(p.p_motivo, "outro"); assert.equal(p.p_hora, "");
});
await t("confirmar: identificado e sem marcação nenhuma → fila sem marcação", async () => {
  await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: [], contato: CONTATO }, d(FILA_LIGADA));
  assert.equal(chamadaFila().p_tipo, "sem_marcacao");
});
await t("confirmar: falha na fila NÃO derruba o resto (cadastro e check-in seguem) e `fila` vem nula", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: CONTATO }, d({ ...FILA_LIGADA, checkin_fila_entrar: { ok: false, motivo: "limite" } }));
  assert.equal(r.status, 200); assert.equal(r.corpo.ok, true); assert.equal(r.corpo.fila, null);
  const r2 = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: CONTATO }, { rpc: bd(FILA_LIGADA), api: { ...api(), paciente: async () => { throw new Error("klingo fora"); } }, hoje: () => "2026-12-04" });
  assert.equal(r2.corpo.ok, true); assert.equal(r2.corpo.fila, null);
});
await t("confirmar: contato inválido não entra na fila", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: { ...CONTATO, celular: "123" } }, d(FILA_LIGADA));
  assert.equal(r.corpo.fila, null); assert.equal(chamadaFila(), null);
});
await t("a fila nunca recebe CPF, nascimento, procedimento nem token", async () => {
  await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: {}, marcacoes: ["7"], contato: CONTATO }, d(FILA_LIGADA));
  const enviado = chamadas.find((x) => x.startsWith("checkin_fila_entrar:"))!;
  assert.ok(!/52998224725|1990|ULTRASSOM|"t{20}/.test(enviado), enviado);
});

console.log(`${n} verificações OK`);
