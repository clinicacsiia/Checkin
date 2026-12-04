// Regras do check-in (sem Deno e sem rede própria: o banco e a API entram por parâmetro, para testar com dados inventados).
// FLUXOGRAMA: entrada (ação + dados da tela) -> validação (formato; modo e limites no BANCO: checkin_tentativa) -> lógica
//   identificar: GET /paciente/cpf + nascimento (identificar.ts) -> klingo_identidade_registrar -> checkin_sessao_abrir (token de 15 min)
//   marcacoes/cadastro: checkin_sessao_validar (token -> id P…) -> POST /externo/login -> confere user.id -> GET /vouchers ou GET /paciente
//   confirmar: SÓ LEITURA nesta fase: registra quais campos o paciente quis mudar (sem valores); nada vai ao Klingo
//   -> saída (JSON enxuto; o id P…, o token do Klingo e o cadastro nunca vão para log nem para o banco)
// Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2, só leitura).
import { dataIso, KlingoApi, KlingoErro, resumoVoucher } from "./klingo-api.ts";
import { identificar } from "./identificar.ts";

export type Rpc = (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error?: unknown }>;
export type Deps = { rpc: Rpc; api: KlingoApi; hoje: () => string };
export type Resp = { status: number; corpo: Record<string, unknown> };

const ok = (corpo: Record<string, unknown> = {}): Resp => ({ status: 200, corpo: { ok: true, ...corpo } });
const falha = (motivo: string, status = 200): Resp => ({ status, corpo: { ok: false, motivo } });
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const dig = (v: unknown) => txt(v).replace(/\D/g, "");
const obj = (v: unknown) => (typeof v === "object" && v && !Array.isArray(v) ? v as Record<string, unknown> : {});

export const hojeBrasilia = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);

/** Contrato de js/integracao-simulada.js (lerCadastro). Formato do GET /paciente conforme docs/campos-cadastro.md; campo ausente vira texto vazio. */
export function mapearCadastro(r: unknown) {
  const o = obj(r), docs = obj(o.docs), ct = obj(o.contatos), en = obj(o.endereco), cv = obj(o.convenio), pl = obj(cv.plano);
  const sexo = txt(o.sexo).toUpperCase().slice(0, 1);
  return {
    pessoais: { nome: txt(o.nome), cpf: dig(docs.cpf), nascimento: dataIso(o.dt_nasc) ?? "", sexo: sexo === "M" || sexo === "F" ? sexo : "", mae: txt(o.mae), rg: txt(docs.rg) },
    contato: { celular: dig(ct.celular), telefone: dig(ct.telefone), email: txt(ct.email) },
    endereco: { cep: dig(en.cep), endereco: txt(en.endereco), numero: txt(en.numero), complemento: txt(en.complemento), bairro: txt(en.bairro), cidade: txt(en.cidade), uf: txt(en.uf).toUpperCase().slice(0, 2) },
    convenio: { operadora: txt(cv.nome), plano: txt(pl.nome ?? cv.plano_nome), matricula: txt(cv.matricula), validade: dataIso(cv.validade) ?? "" },
  };
}

/** Marcações DE HOJE (data de Brasília). O `id` do voucher é o número que a recepção vê (a provar na Fase 0). */
export function mapearMarcacoes(vouchers: unknown, hoje: string) {
  return (Array.isArray(vouchers) ? vouchers : []).map((v) => resumoVoucher(obj(v))).filter((v) => v.id && dataIso(v.data) === hoje)
    .map((v) => ({ id: v.id, hora: v.hora ?? "", procedimento: v.procedimento ?? "", unidade: v.unidade ?? "", profissional: v.profissional ?? "", status: v.status === "checkin" || v.status === "atendido" ? v.status : "agendado" }))
    .sort((a, b) => a.hora.localeCompare(b.hora));
}

async function sessaoDoPaciente(d: Deps, token: unknown): Promise<{ klingo?: string; sessao?: string; erro?: Resp }> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return { erro: falha("sessao", 401) };
  const { data } = await d.rpc("checkin_sessao_validar", { p_token: token });
  const v = obj(data);
  if (v.ok !== true || !/^P\d+$/.test(txt(v.klingo_id))) return { erro: falha(txt(v.motivo) === "expirada" ? "expirada" : "sessao", 401) };
  try {
    const l = await d.api.login(txt(v.klingo_id));
    if (txt(obj(l.user).id) !== txt(v.klingo_id)) return { erro: falha("erro", 502) };   // conferir quem abriu a sessão (o login aceita qualquer id)
    return { klingo: l.token, sessao: txt(v.sessao) };
  } catch { return { erro: falha("erro", 502) }; }
}

export async function tratar(c: Record<string, unknown>, d: Deps): Promise<Resp> {
  const acao = txt(c.acao);
  try {
    if (acao === "identificar") {
      const cpf = dig(c.cpf), nasc = dataIso(c.nascimento);
      if (cpf.length !== 11 || !nasc) return falha("formato", 400);
      const t = obj((await d.rpc("checkin_tentativa", { p_cpf: cpf, p_nasc: nasc })).data);
      if (t.ok !== true) return falha(txt(t.motivo) === "desligado" ? "desligado" : txt(t.motivo) === "formato" ? "formato" : "bloqueado");
      const r = await identificar(d.api, cpf, nasc);
      const { _plano_achado, _contatos_achados, ...limpo } = r;
      const g = await d.rpc("klingo_identidade_registrar", { p_cpf: cpf, p_nasc: nasc, p_r: limpo, p_conversa: null });
      if (g.error) return falha("erro");
      if (r.situacao === "erro") return falha("erro");
      if (r.situacao === "sem_id_definitivo") return falha("pre_cadastro");
      if (r.situacao !== "confere") return falha("nao_encontrado");   // divergente e não encontrado: a MESMA resposta
      const s = obj((await d.rpc("checkin_sessao_abrir", { p_cpf: cpf, p_nasc: nasc })).data);
      return s.ok === true ? ok({ sessao: s.token }) : falha("erro");
    }
    if (acao === "marcacoes") {
      const s = await sessaoDoPaciente(d, c.sessao); if (s.erro) return s.erro;
      return ok({ marcacoes: mapearMarcacoes(await d.api.vouchers(s.klingo!), d.hoje()) });
    }
    if (acao === "cadastro") {
      const s = await sessaoDoPaciente(d, c.sessao); if (s.erro) return s.erro;
      const cad = mapearCadastro(await d.api.paciente(s.klingo!));
      await d.rpc("checkin_evento_gravar", { p_token: c.sessao, p_tipo: "leitura", p_campos: [] });
      return ok({ cadastro: cad });
    }
    if (acao === "confirmar") {
      // Fase 2 = só leitura: nada vai ao Klingo. Guarda QUAIS campos o paciente quis mudar (nomes, sem valores) e manda a pessoa à recepção.
      const v = obj((await d.rpc("checkin_sessao_validar", { p_token: c.sessao })).data);
      if (v.ok !== true) return falha("sessao", 401);
      const campos = Object.keys(obj(c.alteracoes)).map((k) => k.replace(".", "_")).filter((k) => /^[a-z][a-z_]{0,39}$/.test(k));
      await d.rpc("checkin_evento_gravar", { p_token: c.sessao, p_tipo: "correcao", p_campos: campos });
      const ids = (Array.isArray(c.marcacoes) ? c.marcacoes : []).map(txt).filter((x) => /^\d{1,12}$/.test(x));
      await d.rpc("checkin_sessao_encerrar", { p_token: c.sessao });
      return ok({ gravados: [], pendentes: Object.keys(obj(c.alteracoes)), checkin: ids.map((id) => ({ id, ok: false })) });
    }
    return falha("acao", 400);
  } catch (e) {
    return falha(e instanceof KlingoErro && e.tipo === "limite" ? "bloqueado" : "erro", 502);   // nunca devolve a mensagem do erro
  }
}
