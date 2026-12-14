// Regras do check-in SEM rede e SEM Deno (para testar com dados inventados): mapeia o cadastro do Klingo para a tela, escolhe as marcações de hoje,
// decide quais documentos pedir e valida o arquivo enviado.
// FLUXOGRAMA: entrada (resposta crua do Klingo / linhas do banco) -> validação (formatos; arquivo por tipo, tamanho e primeiros bytes)
//   -> lógica (mapear, filtrar o dia, aplicar regras de documento) -> saída (objetos no formato do contrato de js/integracao-simulada.js).
// Versão 1.0 — 14/12/2026 / Mudança: primeira versão (leitura real, Fase 2).
//
// Só o que a documentação da API garante é mapeado. O formato real de `convenio` em GET /paciente AINDA NÃO FOI PROVADO (Fase 0):
// por isso cada campo do convênio aceita mais de um nome possível e, se o Klingo mandar outro, o campo vem vazio e a tela pede ao paciente (nunca inventa).
import { cpfDigitos, dataIso, resumoVoucher } from "./klingo-api.ts";

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const dig = (v: unknown): string => txt(v).replace(/\D/g, "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

export type Cadastro = {
  pessoais: { nome: string; cpf: string; nascimento: string; sexo: string; mae: string; rg: string };
  contato: { celular: string; telefone: string; email: string };
  endereco: { cep: string; endereco: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
  convenio: { operadora: string; plano: string; matricula: string; validade: string };
  /** Só para decidir regras (não vai para a tela): plano 1 = Particular no Klingo. */
  _planoId: number | null;
};

/** GET /paciente -> grupos da tela. Campos que o Klingo não tem ficam de fora (vêm da ficha do programa). */
export function mapearCadastro(r: unknown): Cadastro {
  const o = obj(r), d = obj(o.docs), c = obj(o.contatos), e = obj(o.endereco), cv = obj(o.convenio);
  const pl = obj(cv.plano), op = obj(cv.operadora);
  const sexo = txt(o.sexo).toUpperCase().slice(0, 1);
  const planoNum = Number(cv.id_plano ?? pl.id);
  return {
    pessoais: { nome: txt(o.nome), cpf: dig(d.cpf), nascimento: dataIso(o.dt_nasc) ?? "", sexo: sexo === "M" || sexo === "F" ? sexo : "", mae: txt(o.mae), rg: txt(d.rg) },
    contato: { celular: dig(c.celular), telefone: dig(c.telefone), email: txt(c.email).toLowerCase() },
    endereco: { cep: dig(e.cep), endereco: txt(e.endereco), numero: txt(e.numero), complemento: txt(e.complemento), bairro: txt(e.bairro), cidade: txt(e.cidade), uf: txt(e.uf).toUpperCase().slice(0, 2) },
    convenio: {
      operadora: txt(cv.nome ?? op.nome), plano: txt(pl.nome ?? cv.nome_plano), matricula: txt(cv.matricula),
      validade: dataIso(cv.validade) ?? "",
    },
    _planoId: Number.isInteger(planoNum) && planoNum > 0 ? planoNum : null,
  };
}

export const FICHA_CAMPOS = ["nome_social", "orgao_rg", "cartao_sus", "redes_sociais", "tipo_logradouro"] as const;
/** Campo da ficha do programa -> grupo da tela. */
export const FICHA_GRUPO: Record<(typeof FICHA_CAMPOS)[number], "pessoais" | "contato" | "endereco"> = {
  nome_social: "pessoais", orgao_rg: "pessoais", cartao_sus: "pessoais", redes_sociais: "contato", tipo_logradouro: "endereco",
};

/** Junta o cadastro do Klingo com a ficha do programa (linha de checkin_ficha, ou null) no formato de lerCadastro(). */
export function juntarFicha(cad: Cadastro, ficha: Record<string, unknown> | null) {
  const { _planoId, ...grupos } = cad;
  const out = JSON.parse(JSON.stringify(grupos)) as Record<string, Record<string, string>>;
  for (const campo of FICHA_CAMPOS) out[FICHA_GRUPO[campo]][campo] = txt(ficha?.[campo]);
  const naoTem = Array.isArray(ficha?.nao_tem) ? (ficha!.nao_tem as unknown[]).filter((k): k is string => typeof k === "string" && k !== "") : [];
  return { ...out, nao_tem: naoTem };
}

export const hojeBahia = (agora = new Date()): string => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bahia" }).format(agora);

export function idadeEm(nascimentoIso: string, hoje: string): number | null {
  const n = nascimentoIso.match(/^(\d{4})-(\d{2})-(\d{2})$/), h = hoje.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!n || !h) return null;
  let idade = Number(h[1]) - Number(n[1]);
  if (Number(h[2]) < Number(n[2]) || (Number(h[2]) === Number(n[2]) && Number(h[3]) < Number(n[3]))) idade--;
  return idade;
}

/**
 * HEURÍSTICA A CONFIRMAR COM A RECEPÇÃO: o voucher do Klingo traz `tipo: "A"` para tudo, então consulta x exame é decidido pelo nome do procedimento.
 * Procedimento que começa com CONSULTA, RETORNO ou TELECONSULTA = consulta; o resto = exame (pede pedido médico).
 */
export const tipoDaMarcacao = (procedimento: string | null): "exame" | "consulta" => (/^\s*(TELE)?CONSULTA|^\s*RETORNO/i.test(procedimento ?? "") ? "consulta" : "exame");

export type MarcacaoTela = { id: number; hora: string; procedimento: string; tipo: "exame" | "consulta"; unidade: string; profissional: string; status: string; procedimentoId: string | null };

/** GET /vouchers -> só as marcações de HOJE (data do Brasil), ordenadas por hora. Voucher sem id numérico é ignorado. */
export function marcacoesDeHoje(vouchers: unknown, hoje: string): MarcacaoTela[] {
  const lista = Array.isArray(vouchers) ? vouchers : [];
  const out: MarcacaoTela[] = [];
  for (const v of lista) {
    const r = resumoVoucher(obj(v));
    const id = Number(r.id);
    if (!Number.isInteger(id) || id <= 0 || r.data !== hoje || !["agendado", "checkin", "atendido"].includes(r.status ?? "")) continue;
    out.push({ id, hora: r.hora ?? "", procedimento: r.procedimento ?? "", tipo: tipoDaMarcacao(r.procedimento), unidade: r.unidade ?? "", profissional: r.profissional ?? "", status: r.status as string, procedimentoId: r.procedimentoId });
  }
  return out.sort((a, b) => a.hora.localeCompare(b.hora) || a.id - b.id);
}

export type Regra = { tipo: string; rotulo: string; ajuda: string; por_marcacao: boolean; quando: string; ordem?: number; ativo?: boolean };
export type ItemDocumento = { chave: string; tipo: string; rotulo: string; ajuda: string; marcacao: number | null; para: string; situacao: "falta" | "ja_tem" };

/**
 * Quais documentos pedir. `autorizacoes` = GET /autorizacoes (o que o Klingo já tem). O Klingo NÃO informa pedido médico validado fora da reserva,
 * então o pedido sempre é pedido ao paciente (a recepção confere).
 */
export function documentosExigidos(
  regras: Regra[], ctx: { comConvenio: boolean; idade: number | null }, marcacoes: MarcacaoTela[], autorizacoes: unknown, hoje: string,
): ItemDocumento[] {
  const guias = (Array.isArray(autorizacoes) ? autorizacoes : []).map(obj).filter((a) => {
    const fim = dataIso(obj(a.autorizacao).validade_termino);
    return !fim || fim >= hoje;
  });
  const temGuia = (m: MarcacaoTela) => m.procedimentoId !== null && guias.some((a) => txt(obj(a.procedimento).id) === m.procedimentoId);
  const aplica = (quando: string, m: MarcacaoTela | null): boolean => {
    switch (quando) {
      case "sempre": return true;
      case "menor": return ctx.idade !== null && ctx.idade < 18;
      case "convenio": return ctx.comConvenio;
      case "exame": return !!m && m.tipo === "exame";
      case "exame_convenio": return !!m && m.tipo === "exame" && ctx.comConvenio;
      default: return false;   // regra desconhecida: não pede (melhor faltar documento do que pedir errado)
    }
  };
  const itens: ItemDocumento[] = [];
  for (const r of [...regras].filter((x) => x.ativo !== false).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))) {
    if (!r.por_marcacao) {
      if (aplica(r.quando, null)) itens.push({ chave: r.tipo, tipo: r.tipo, rotulo: r.rotulo, ajuda: r.ajuda, marcacao: null, para: "", situacao: "falta" });
      continue;
    }
    for (const m of marcacoes) {
      if (!aplica(r.quando, m)) continue;
      itens.push({ chave: `${r.tipo}:${m.id}`, tipo: r.tipo, rotulo: r.rotulo, ajuda: r.ajuda, marcacao: m.id, para: `${m.hora} · ${m.procedimento}`, situacao: r.tipo === "autorizacao" && temGuia(m) ? "ja_tem" : "falta" });
    }
  }
  return itens;
}

/** "tipo" ou "tipo:marcação" -> partes (marcação só com dígitos). null se o formato for inválido. */
export function lerChaveDocumento(chave: unknown): { tipo: string; marcacao: string | null } | null {
  const m = /^([a-z_]{2,30})(?::(\d{1,12}))?$/.exec(String(chave ?? ""));
  return m ? { tipo: m[1], marcacao: m[2] ?? null } : null;
}

export const MAX_ARQUIVO = 5 * 1024 * 1024;
export type ArquivoOk = { ok: true; mime: string; bytes: Uint8Array } | { ok: false; motivo: "tipo" | "tamanho" | "erro" };

/** Confere o tipo declarado, o tamanho e os PRIMEIROS BYTES (um .txt renomeado para .jpg é recusado). */
export function validarArquivo(mime: unknown, base64: unknown): ArquivoOk {
  const m = String(mime ?? "");
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(m)) return { ok: false, motivo: "tipo" };
  const b64 = String(base64 ?? "").replace(/^data:[^,]*,/, "");
  if (b64.length > Math.ceil(MAX_ARQUIVO * 4 / 3) + 8) return { ok: false, motivo: "tamanho" };
  let bin: string;
  try { bin = atob(b64); } catch { return { ok: false, motivo: "erro" }; }
  if (bin.length < 8) return { ok: false, motivo: "erro" };
  if (bin.length > MAX_ARQUIVO) return { ok: false, motivo: "tamanho" };
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const cab = (n: number) => bin.slice(0, n);
  const confere = m === "application/pdf" ? cab(5) === "%PDF-"
    : m === "image/png" ? cab(4) === "\x89PNG"
    : m === "image/jpeg" ? cab(2) === "\xff\xd8"
    : cab(4) === "RIFF" && bin.slice(8, 12) === "WEBP";
  return confere ? { ok: true, mime: m, bytes } : { ok: false, motivo: "tipo" };
}

/** Só os campos que existem no Klingo e que o programa aceita como alteração (vai para pendência). Valor com mais de 200 caracteres é descartado. */
export const CAMPOS_KLINGO = [
  "pessoais.sexo", "pessoais.rg", "pessoais.mae",
  "contato.celular", "contato.telefone", "contato.email",
  "endereco.cep", "endereco.endereco", "endereco.numero", "endereco.complemento", "endereco.bairro", "endereco.cidade", "endereco.uf",
  "convenio.matricula", "convenio.validade",
];
export const CAMPOS_PROGRAMA = ["pessoais.nome_social", "pessoais.orgao_rg", "pessoais.cartao_sus", "contato.redes_sociais", "endereco.tipo_logradouro"];
export const CAMPOS_NAO_TEM = [
  "pessoais.nome_social", "pessoais.rg", "pessoais.cartao_sus", "pessoais.mae", "contato.telefone", "contato.email", "contato.redes_sociais",
  "endereco.numero", "endereco.complemento", "convenio.validade",
];

export function limparLista(entrada: unknown, permitidos: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj(entrada))) if (permitidos.includes(k) && typeof v === "string" && v.length <= 200) out[k] = v.trim();
  return out;
}
export const limparNaoTem = (entrada: unknown): string[] => (Array.isArray(entrada) ? entrada : []).filter((k): k is string => typeof k === "string" && CAMPOS_NAO_TEM.includes(k));

export { cpfDigitos, dataIso };
