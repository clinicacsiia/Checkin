// Teste sem rede, com dados INVENTADOS. Rodar: node --experimental-strip-types supabase/functions/checkin-klingo/checkin.test.ts
import assert from "node:assert/strict";
import { mapearCadastro, mapearMarcacoes, tratar, hojeBrasilia } from "./checkin.ts";

const CPF = "52998224725", NASC = "1990-05-20", TOKEN = "t".repeat(64);
let chamadas: string[] = [];
const bd = (o: Record<string, unknown> = {}) => (nome: string, args: Record<string, unknown>) => {
  chamadas.push(nome + ":" + JSON.stringify(args));
  const padrao: Record<string, unknown> = {
    checkin_tentativa: { ok: true }, klingo_identidade_registrar: { ok: true }, checkin_sessao_abrir: { ok: true, token: TOKEN },
    checkin_sessao_validar: { ok: true, sessao: "s1", klingo_id: "P123" }, checkin_evento_gravar: { ok: true }, checkin_sessao_encerrar: { ok: true },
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
await t("confirmar (Fase 2): só nomes de campos, nada gravado, check-in não feito", async () => {
  const r = await tratar({ acao: "confirmar", sessao: TOKEN, alteracoes: { "contato.celular": "71988887777", "endereco.cep": "41000000" }, marcacoes: [7, "x"] }, d());
  assert.deepEqual(r.corpo, { ok: true, gravados: [], pendentes: ["contato.celular", "endereco.cep"], checkin: [{ id: "7", ok: false }] });
  assert.ok(chamadas.some((c) => c.includes('"p_campos":["contato_celular","endereco_cep"]')));
  assert.ok(!chamadas.join().includes("71988887777"), "valor digitado não vai ao banco");
});
await t("erro do Klingo vira resposta genérica", async () => {
  const quebra: any = { ...api(), login: async () => { throw new Error("CPF 52998224725 deu erro"); } };
  const r = await tratar({ acao: "cadastro", sessao: TOKEN }, { rpc: bd(), api: quebra, hoje: () => "x" });
  assert.ok(!JSON.stringify(r).includes("52998224725"));
});
await t("data de Brasília", () => { assert.equal(hojeBrasilia(new Date("2026-12-05T01:30:00Z")), "2026-12-04"); });
console.log(`${n} verificações OK`);
