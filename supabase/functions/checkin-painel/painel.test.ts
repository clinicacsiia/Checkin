// Teste sem rede, com dados INVENTADOS. Rodar: node --experimental-strip-types supabase/functions/checkin-painel/painel.test.ts
import assert from "node:assert/strict";
import { procurar, tratar } from "./painel.ts";

const rel = (linhas: unknown[], titulos = ["Usuário - Nome", "Usuário - CPF", "Usuário - Data de Nascimento", "Ativo", "Usuário - Módulos"]) => ({ result: { columns: titulos.map((t, i) => ({ name: "col" + i, title: t })), data: linhas } });
const R = rel([{ col0: "Ana de Teste", col1: "529.982.247-25", col2: "20/05/1990", col3: "Sim", col4: "Agenda, Recepção" }, { col0: "Ex Funcionario", col1: "11144477735", col2: "1980-01-01", col3: "Não", col4: "Recepção" }, { col0: "Medico de Teste", col1: "39053344705", col2: "1970-01-01", col3: "Sim", col4: "Atendimento médico, Laudos" }]);
let chamadas: string[] = [];
const ID = "00000000-0000-0000-0000-000000000001";
const bd = (o: Record<string, unknown> = {}) => (nome: string, args: Record<string, unknown>) => {
  chamadas.push(nome + JSON.stringify(args));
  const p: Record<string, unknown> = { checkin_painel_tentativa: { ok: true }, checkin_painel_abrir: { ok: true, token: "tk" }, checkin_painel_sessao: { ok: true, quem: "h", nome: "ANA" },
    checkin_ficha_listar: [{ id: ID, status: "nova", arquivos: ["a/pedido-1.jpg"] }], checkin_ficha_concluir: { ok: true, arquivos: ["a/pedido-1.jpg"] }, checkin_ficha_salvar: { ok: true } };
  return Promise.resolve({ data: nome in o ? o[nome] : p[nome] });
};
let apagadas: string[] = [];
const d = (o = {}, r: any = R) => ({ rpc: bd(o), relatorio: async () => r, fotos: { link: async (p: string) => "https://x/" + p, apagar: async (p: string[]) => { apagadas.push(...p); return true; } } });
const entrar = (cpf: string, nascimento: string, deps = d()) => tratar({ acao: "entrar", cpf, nascimento }, deps);
let n = 0; const t = async (nome: string, f: () => Promise<void> | void) => { chamadas = []; apagadas = []; await f(); n++; console.log("PASS", nome); };

await t("funcionário do relatório entra; só o primeiro nome volta", async () => { assert.deepEqual((await entrar("52998224725", "1990-05-20")).corpo, { ok: true, token: "tk", nome: "ANA" }); });
await t("nascimento errado, fora do relatório ou inativo: negado, sem sessão", async () => {
  for (const [c, nasc] of [["52998224725", "1991-05-20"], ["39053344705", "1970-01-01"], ["11144477735", "1980-01-01"]]) assert.equal((await entrar(c, nasc)).corpo.motivo, "negado");
  assert.ok(!chamadas.some((x) => x.startsWith("checkin_painel_abrir")));
});
await t("relatório sem a coluna de módulos: NEGA", async () => {
  assert.equal((await entrar("52998224725", "1990-05-20", d({}, rel([], ["Nome", "CPF", "Data de Nascimento"])))).corpo.motivo, "colunas");
});
await t("relatório sem CPF ou nascimento: NEGA", async () => {
  assert.equal((await entrar("52998224725", "1990-05-20", d({}, rel([], ["Nome", "Telefone"])))).corpo.motivo, "colunas");
  assert.throws(() => procurar({ error: "x" }, "1", "2"));
});
await t("limite de tentativas barra antes de ler o relatório", async () => {
  const deps = { ...d({ checkin_painel_tentativa: { ok: false } }), relatorio: async () => { throw new Error("não deveria ler"); } };
  assert.equal((await entrar("52998224725", "1990-05-20", deps)).corpo.motivo, "bloqueado");
});
await t("sem sessão válida nada é entregue", async () => {
  for (const acao of ["listar", "foto", "pegar", "salvar", "concluir"]) assert.equal((await tratar({ acao, id: ID, token: "x" }, d({ checkin_painel_sessao: { ok: false } }))).status, 401);
  assert.ok(chamadas.every((x) => x.startsWith("checkin_painel_sessao")));
});
await t("foto: só arquivo de ficha aberta", async () => {
  assert.equal((await tratar({ acao: "foto", token: "tk", id: ID, arquivo: "a/pedido-1.jpg" }, d())).corpo.url, "https://x/a/pedido-1.jpg");
  assert.equal((await tratar({ acao: "foto", token: "tk", id: ID, arquivo: "b/outra.jpg" }, d())).corpo.ok, false);
});
await t("salvar filtra campos; concluir apaga as fotos", async () => {
  await tratar({ acao: "salvar", token: "tk", id: ID, dados: { mae: "M", assunto: "x", outro: "y" } }, d());
  assert.ok(chamadas.some((x) => x.startsWith("checkin_ficha_salvar") && x.includes('"p_dados":{"mae":"M"}')));
  await tratar({ acao: "concluir", token: "tk", id: ID }, d()); assert.deepEqual(apagadas, ["a/pedido-1.jpg"]);
});
console.log(n, "testes ok");
