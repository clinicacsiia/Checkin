// Testes de mapa.ts com dados INVENTADOS (nada de paciente real).
// Rodar: node --experimental-strip-types --test mapa.test.ts   (ou: deno test mapa.test.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { documentosExigidos, hojeBahia, idadeEm, juntarFicha, lerChaveDocumento, limparLista, limparNaoTem, mapearCadastro, marcacoesDeHoje, tipoDaMarcacao, validarArquivo, type Regra } from "./mapa.ts";

const KLINGO = {
  id: "P123", nome: "PACIENTE DE TESTE", sexo: "f", dt_nasc: "1990-05-20", mae: "",
  docs: { cpf: "529.982.247-25", rg: "" },
  contatos: { celular: "(71) 90000-0000", telefone: null, email: "TESTE@EXEMPLO.COM" },
  endereco: { cep: "40000-000", endereco: "Rua de Teste", numero: "", bairro: "Centro", cidade: "Salvador", uf: "ba" },
  convenio: { id: "7", nome: "OPERADORA DE TESTE", id_plano: "12", matricula: "000", validade: "2026-01-31" },
};

test("mapearCadastro normaliza e não inventa campos", () => {
  const c = mapearCadastro(KLINGO);
  assert.equal(c.pessoais.cpf, "52998224725");
  assert.equal(c.pessoais.sexo, "F");
  assert.equal(c.contato.celular, "71900000000");
  assert.equal(c.contato.telefone, "");
  assert.equal(c.contato.email, "teste@exemplo.com");
  assert.equal(c.endereco.uf, "BA");
  assert.equal(c.convenio.operadora, "OPERADORA DE TESTE");
  assert.equal(c.convenio.plano, "");          // formato do plano ainda não provado: vazio, não chute
  assert.equal(c.convenio._planoId, undefined);
  assert.equal(c._planoId, 12);
});

test("mapearCadastro aguenta resposta vazia ou estranha", () => {
  for (const x of [null, undefined, "", 5, [], {}]) { const c = mapearCadastro(x); assert.equal(c.pessoais.nome, ""); assert.equal(c._planoId, null); }
});

test("juntarFicha põe os campos do programa nos grupos certos", () => {
  const j = juntarFicha(mapearCadastro(KLINGO), { nome_social: "ANA", cartao_sus: "123456789012345", tipo_logradouro: "RUA", redes_sociais: "@a", orgao_rg: null, nao_tem: ["pessoais.rg", 5] });
  assert.equal(j.pessoais.nome_social, "ANA");
  assert.equal(j.pessoais.orgao_rg, "");
  assert.equal(j.contato.redes_sociais, "@a");
  assert.equal(j.endereco.tipo_logradouro, "RUA");
  assert.deepEqual(j.nao_tem, ["pessoais.rg"]);   // o número 5 é descartado
  assert.ok(!("_planoId" in j));
  assert.deepEqual(juntarFicha(mapearCadastro(KLINGO), null).nao_tem, []);
});

test("marcacoesDeHoje: só hoje, só status ativos, ordenadas", () => {
  const v = (id: number, data: string, hora: string, proc: string, status = "agendado") => ({ id, status, data, hora, procedimento: { id: 10 + id, descr: proc }, unidade: { nome: "U" }, realizador: { nome: "Dr. T" } });
  const r = marcacoesDeHoje([v(2, "2026-12-14", "09:00", "CONSULTA X"), v(1, "2026-12-14", "08:00", "ULTRASSOM"), v(3, "2026-12-15", "08:00", "ULTRASSOM"), v(4, "2026-12-14", "10:00", "RX", "cancelado"), { id: "x", data: "2026-12-14" }], "2026-12-14");
  assert.deepEqual(r.map((m) => m.id), [1, 2]);
  assert.equal(r[0].tipo, "exame"); assert.equal(r[1].tipo, "consulta");
  assert.equal(r[0].procedimentoId, "11");
  assert.deepEqual(marcacoesDeHoje(null, "2026-12-14"), []);
});

test("tipoDaMarcacao", () => {
  assert.equal(tipoDaMarcacao("CONSULTA EM NEUROLOGIA"), "consulta");
  assert.equal(tipoDaMarcacao("TELECONSULTA"), "consulta");
  assert.equal(tipoDaMarcacao("RETORNO"), "consulta");
  assert.equal(tipoDaMarcacao("RESSONANCIA DE CRANIO"), "exame");
  assert.equal(tipoDaMarcacao(null), "exame");
});

test("idade e hoje no fuso do Brasil", () => {
  assert.equal(idadeEm("2010-12-15", "2026-12-14"), 15);
  assert.equal(idadeEm("2008-12-14", "2026-12-14"), 18);
  assert.equal(idadeEm("lixo", "2026-12-14"), null);
  assert.equal(hojeBahia(new Date("2026-12-15T02:30:00Z")), "2026-12-14");   // 23:30 em Salvador
});

const REGRAS: Regra[] = [
  { tipo: "identidade", rotulo: "Doc", ajuda: "a", por_marcacao: false, quando: "sempre", ordem: 1 },
  { tipo: "responsavel", rotulo: "Resp", ajuda: "a", por_marcacao: false, quando: "menor", ordem: 2 },
  { tipo: "carteirinha", rotulo: "Cart", ajuda: "a", por_marcacao: false, quando: "convenio", ordem: 3 },
  { tipo: "pedido", rotulo: "Pedido", ajuda: "a", por_marcacao: true, quando: "exame", ordem: 4 },
  { tipo: "autorizacao", rotulo: "Guia", ajuda: "a", por_marcacao: true, quando: "exame_convenio", ordem: 5 },
  { tipo: "velha", rotulo: "Velha", ajuda: "a", por_marcacao: false, quando: "sempre", ordem: 6, ativo: false },
  { tipo: "estranha", rotulo: "X", ajuda: "a", por_marcacao: false, quando: "regra_nova", ordem: 7 },
];
const M = (id: number, tipo: "exame" | "consulta", procId: string) => ({ id, hora: "08:00", procedimento: "P", tipo, unidade: "U", profissional: "D", status: "agendado", procedimentoId: procId });

test("documentosExigidos: adulto com convênio, exame com guia no Klingo e consulta", () => {
  const it = documentosExigidos(REGRAS, { comConvenio: true, idade: 36 }, [M(1, "exame", "11"), M(2, "consulta", "12")],
    { lista: [] }.lista.concat([{ procedimento: { id: 11 }, autorizacao: { validade_termino: "2026-12-31" } }] as never), "2026-12-14");
  assert.deepEqual(it.map((i) => `${i.chave}=${i.situacao}`), ["identidade=falta", "carteirinha=falta", "pedido:1=falta", "autorizacao:1=ja_tem"]);
});

test("documentosExigidos: guia vencida não conta; menor pede responsável; particular não pede carteirinha nem guia", () => {
  const venc = [{ procedimento: { id: 11 }, autorizacao: { validade_termino: "2026-12-01" } }];
  assert.equal(documentosExigidos(REGRAS, { comConvenio: true, idade: 10 }, [M(1, "exame", "11")], venc, "2026-12-14").find((i) => i.tipo === "autorizacao")?.situacao, "falta");
  const part = documentosExigidos(REGRAS, { comConvenio: false, idade: 10 }, [M(1, "exame", "11")], [], "2026-12-14").map((i) => i.tipo);
  assert.deepEqual(part, ["identidade", "responsavel", "pedido"]);
});

test("documentosExigidos: sem marcação escolhida só pede o da visita", () => {
  assert.deepEqual(documentosExigidos(REGRAS, { comConvenio: false, idade: 30 }, [], null, "2026-12-14").map((i) => i.tipo), ["identidade"]);
});

test("lerChaveDocumento", () => {
  assert.deepEqual(lerChaveDocumento("pedido:900001"), { tipo: "pedido", marcacao: "900001" });
  assert.deepEqual(lerChaveDocumento("identidade"), { tipo: "identidade", marcacao: null });
  for (const x of ["", "Pedido:1", "pedido:abc", "../x", "pedido:1:2", null, 5]) assert.equal(lerChaveDocumento(x), null);
});

const b64 = (s: string) => btoa(s);
test("validarArquivo confere os primeiros bytes", () => {
  assert.equal(validarArquivo("application/pdf", b64("%PDF-1.4 teste")).ok, true);
  assert.equal(validarArquivo("image/png", b64("\x89PNG\r\n\x1a\nxxxx")).ok, true);
  assert.equal(validarArquivo("image/jpeg", b64("\xff\xd8\xff\xe0xxxxxx")).ok, true);
  assert.equal(validarArquivo("image/webp", b64("RIFFabcdWEBPxxxx")).ok, true);
  assert.deepEqual(validarArquivo("image/jpeg", b64("isto é texto puro")), { ok: false, motivo: "tipo" });   // .txt disfarçado
  assert.deepEqual(validarArquivo("text/plain", b64("oi oi oi oi oi")), { ok: false, motivo: "tipo" });
  assert.deepEqual(validarArquivo("application/pdf", "###"), { ok: false, motivo: "erro" });
  assert.deepEqual(validarArquivo("application/pdf", "A".repeat(8_000_000)), { ok: false, motivo: "tamanho" });
});

test("limparLista e limparNaoTem só aceitam campos conhecidos", () => {
  assert.deepEqual(limparLista({ "contato.celular": " 71 ", "contato.hack": "x", "pessoais.cpf": "1", "pessoais.rg": "a".repeat(201), "pessoais.mae": 5 }, ["contato.celular", "pessoais.rg", "pessoais.mae"]), { "contato.celular": "71" });
  assert.deepEqual(limparNaoTem(["pessoais.rg", "pessoais.cpf", 3, "contato.email"]), ["pessoais.rg", "contato.email"]);
  assert.deepEqual(limparNaoTem("x"), []);
});
