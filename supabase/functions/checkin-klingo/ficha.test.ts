// Teste sem rede, com dados INVENTADOS. Rodar: node --experimental-strip-types supabase/functions/checkin-klingo/ficha.test.ts
import assert from "node:assert/strict";
import { tratar } from "./checkin.ts";

let chamadas: Array<[string, any]> = [], subidas: string[] = [], apagadas: string[] = [];
const bd = (o: Record<string, unknown> = {}) => (nome: string, args: Record<string, unknown>) => {
  chamadas.push([nome, args]);
  const padrao: Record<string, unknown> = {
    checkin_opcoes: { ficha: "sim", fila: "sim" }, checkin_ficha_criar: { ok: true, id: "f1" }, checkin_ficha_anexar: { ok: true }, checkin_ficha_vencidas: [],
    checkin_fila_entrar: { ok: true, tipo: "sem_marcacao", senha: 5, posicao: 2, a_frente: 1 },
    checkin_sessao_validar: { ok: true, sessao: "s1", klingo_id: "P123" },
  };
  return Promise.resolve({ data: nome in o ? o[nome] : padrao[nome] });
};
const fotos = (falha = false) => ({ subir: async (p: string) => { if (falha && subidas.length) return false; subidas.push(p); return true; }, apagar: async (p: string[]) => { apagadas.push(...p); return true; } });
const api: any = { login: async (id: string) => ({ token: "tk", user: { id } }), paciente: async () => ({ nome: "PACIENTE DE TESTE", docs: { cpf: "52998224725" }, contatos: { celular: "71900000000" } }) };
const d = (o = {}, falha = false) => ({ rpc: bd(o), api, hoje: () => "2026-12-28", fotos: fotos(falha) });
const jpg = Buffer.from([0xff, 0xd8, 0xff, ...new Array(200).fill(1)]).toString("base64");
const dados = { nome: "Pessoa de Teste", cpf: "529.982.247-25", nascimento: "1990-05-20", assunto: "exame", celular: "71900000000", whatsapp: "71900000000", telefone: "", email: "a@b.cc", convenio: "particular" };
let n = 0; const t = async (nome: string, f: () => Promise<void>) => { chamadas = []; subidas = []; apagadas = []; await f(); n++; console.log("PASS", nome); };

await t("não paciente: ficha, fotos no bucket e senha", async () => {
  const r = await tratar({ acao: "ficha", dados, fotos: { documento: [jpg], pedido: [jpg], carteirinha: [jpg, jpg] } }, d());
  assert.equal(r.corpo.ok, true); assert.equal((r.corpo.fila as any).senha, 5);
  assert.deepEqual(subidas, ["f1/documento-1.jpg", "f1/pedido-1.jpg", "f1/carteirinha-1.jpg", "f1/carteirinha-2.jpg"]);
  assert.equal(chamadas.find((c) => c[0] === "checkin_ficha_criar")![1].p_dados.nome, "PESSOA DE TESTE");
});
await t("foto que não é JPEG, fotos demais ou dado faltando: recusa sem gravar", async () => {
  for (const c of [{ dados, fotos: { pedido: [Buffer.from("<svg>".repeat(50)).toString("base64")] } }, { dados, fotos: { pedido: [jpg, jpg, jpg, jpg] } }, { dados: { ...dados, celular: "1" }, fotos: {} }, { dados, fotos: { pedido: [jpg] } }]) {
    assert.equal((await tratar({ acao: "ficha", ...c }, d())).status, 400);
  }
  assert.ok(!chamadas.length && !subidas.length);
});
const pdf = Buffer.from("%PDF-1.7\n" + "x".repeat(200)).toString("base64");
await t("PDF: vale no pedido médico (nome .pdf) e não vale no documento", async () => {
  assert.equal((await tratar({ acao: "ficha", dados, fotos: { documento: [jpg], pedido: [pdf] } }, d())).corpo.ok, true);
  assert.deepEqual(subidas, ["f1/documento-1.jpg", "f1/pedido-1.pdf"]);
  assert.equal((await tratar({ acao: "ficha", dados, fotos: { documento: [pdf] } }, d())).status, 400);
});
await t("desligada no servidor: nada é gravado", async () => {
  assert.equal((await tratar({ acao: "ficha", dados, fotos: { documento: [jpg] } }, d({ checkin_opcoes: { ficha: "nao" } }))).corpo.motivo, "desligado");
  assert.ok(!chamadas.some((c) => c[0] === "checkin_ficha_criar"));
});
await t("falha no envio de uma foto: apaga o que subiu e descarta a ficha", async () => {
  const r = await tratar({ acao: "ficha", dados, fotos: { documento: [jpg, jpg] } }, d({}, true));
  assert.equal(r.corpo.ok, false); assert.deepEqual(apagadas, ["f1/documento-1.jpg"]);
  assert.ok(chamadas.some((c) => c[0] === "checkin_ficha_descartar"));
});
await t("paciente: a ficha leva só nome, contato, marcações e fotos (nada de CPF do Klingo)", async () => {
  const r = await tratar({ acao: "documentos", sessao: "t".repeat(64), marcacoes: ["7", "x"], fotos: { carteirinha: [jpg] } }, d());
  assert.equal(r.corpo.ok, true);
  const p = chamadas.find((c) => c[0] === "checkin_ficha_criar")![1].p_dados;
  assert.equal(p.marcacoes, "7"); assert.ok(!JSON.stringify(p).includes("52998224725"));
});
await t("apaga as fichas vencidas antes de gravar", async () => {
  await tratar({ acao: "ficha", dados, fotos: { documento: [jpg] } }, d({ checkin_ficha_vencidas: [{ id: "v1", arquivos: ["v1/pedido-1.jpg"] }] }));
  assert.deepEqual(apagadas, ["v1/pedido-1.jpg"]); assert.ok(chamadas.some((c) => c[0] === "checkin_ficha_apagar"));
});
await t("já enviou: diz só que achou e a senha (sem id nem dados)", async () => {
  const r = await tratar({ acao: "ficha_achar", cpf: "529.982.247-25", nascimento: "1990-05-20" }, d({ checkin_ficha_achar: { ok: true, achou: true, id: "f9", senha: 7 } }));
  assert.deepEqual(r.corpo, { ok: true, achou: true, senha: 7 });
});
await t("completar: nome de arquivo novo, celular vai ao banco; sem ficha não sobe nada", async () => {
  subidas = [];
  const c = { acao: "ficha_completar", cpf: "52998224725", nascimento: "1990-05-20", celular: "71922222222", fotos: { documento: [jpg] } };
  assert.equal((await tratar(c, d({ checkin_ficha_achar: { ok: true, achou: true, id: "f9" }, checkin_ficha_completar: { ok: true } }))).corpo.ok, true);
  assert.match(subidas[0], /^f9\/documento-[a-z0-9]+-1\.jpg$/);
  assert.equal(chamadas.find((x) => x[0] === "checkin_ficha_completar")![1].p_celular, "71922222222");
  subidas = [];
  assert.equal((await tratar(c, d({ checkin_ficha_achar: { ok: true, achou: false } }))).corpo.motivo, "nao_existe");
  assert.equal(subidas.length, 0);
});
console.log(n, "testes ok");
