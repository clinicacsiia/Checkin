// Regras do check-in (sem Deno e sem rede própria: o banco e a API entram por parâmetro, para testar com dados inventados).
// FLUXOGRAMA: entrada (ação + dados da tela) -> validação (formato; modo e limites no BANCO: checkin_tentativa) -> lógica
//   identificar: GET /paciente/cpf + nascimento (identificar.ts) -> klingo_identidade_registrar -> checkin_sessao_abrir (token de 15 min)
//   marcacoes/cadastro: checkin_sessao_validar (token -> id P…) -> POST /externo/login -> confere user.id -> GET /vouchers ou GET /paciente
//   filhos/escolher: filhos do responsável (tabela app_filho do webchat) e troca de quem está em atendimento; o filho só é aceito se o Klingo confirmar NOME + NASCIMENTO
//   confirmar: grava no Klingo SÓ o que mudou, SÓ campos liberados em checkin_campos_gravaveis e SÓ com checkin_grava_klingo = direto; lê de novo (GET /paciente) e
//     o que o Klingo não devolveu igual vira pendência da recepção. Check-in (POST /checkin) só com checkin_faz_checkin = sim, só no dia, só de voucher achado em GET /vouchers.
//     Cada escrita passa por checkin_operacao (chave única: clique duplo = uma escrita; resultado incerto nunca é refeito).
//   fila_entrar: quem chegou SEM marcação (nada do Klingo é lido): nome, assunto (lista fechada) e contato → checkin_fila_entrar → senha + posição. confirmar: com `contato`, entra na fila certa (com/sem marcação).
//   -> saída (JSON enxuto; o id P…, o token do Klingo e o cadastro nunca vão para log nem para o banco; no banco só NOMES de campos e números de marcação)
// Versão 4.0 — 28/12/2026 / Mudança: fichas para a recepção ("não sou paciente" e fotos do pedido/carteirinha), ver ficha.ts. Parte 4 do banco.
// Versão 3.0 — 21/12/2026 / Mudança: duas filas (checkin_fila): porta "sem marcação" (acao fila_entrar) e entrada na fila de quem fez o check-in (confirmar devolve `fila`). Parte 3 do banco.
// Versão 2.0 — 04/12/2026 / Mudança: filhos do responsável, gravação no Klingo com leitura de volta, check-in pela API e pendências da recepção (Fases 3 e 4).
// Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2, só leitura).
import { dataIso, KlingoApi, KlingoErro, nomeConfere, resumoPaciente, resumoVoucher } from "./klingo-api.ts";
import { identificar } from "./identificar.ts";
import { fichaAchar, fichaCompletar, fichaNaoPaciente, type Fotos, gravarFicha, lerFotos } from "./ficha.ts";

export type Rpc = (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error?: unknown }>;
export type Deps = { rpc: Rpc; api: KlingoApi; hoje: () => string; fotos?: Fotos };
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
    pessoais: { nome: txt(o.nome), cpf: dig(docs.cpf), nascimento: dataIso(o.dt_nasc) ?? "", sexo: sexo === "M" || sexo === "F" ? sexo : "", nome_social: txt(o.nome_social), mae: txt(o.mae), rg: txt(docs.rg) },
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

// ---------------------------------------------------------------- gravação: o que pode ir ao Klingo e como
const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const limpo = (v: string, max: number) => v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const emailOk = (v: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(v);
type Regra = { caminho: string[]; normalizar: (v: string) => string | null };
const texto = (max: number) => (v: string) => { const t = limpo(v, max + 1); return t && t.length <= max ? t.toUpperCase() : null; };
/** Campos que a tela pode pedir para gravar → onde ficam no Klingo e como o valor é conferido. Qualquer outra chave é recusada (vira pendência). */
export const REGRAS: Record<string, Regra> = {
  "pessoais.sexo": { caminho: ["sexo"], normalizar: (v) => (v === "M" || v === "F" ? v : null) },
  "pessoais.nome_social": { caminho: ["nome_social"], normalizar: texto(60) },
  "pessoais.rg": { caminho: ["docs", "rg"], normalizar: texto(20) },
  "pessoais.mae": { caminho: ["mae"], normalizar: texto(120) },
  "contato.celular": { caminho: ["contatos", "celular"], normalizar: (v) => { const d = dig(v); return d.length === 11 && d[2] === "9" ? d : null; } },
  "contato.telefone": { caminho: ["contatos", "telefone"], normalizar: (v) => { const d = dig(v); return d.length === 10 || d.length === 11 ? d : null; } },
  "contato.email": { caminho: ["contatos", "email"], normalizar: (v) => { const e = limpo(v, 255).toLowerCase(); return emailOk(e) ? e : null; } },
  "endereco.cep": { caminho: ["endereco", "cep"], normalizar: (v) => { const d = dig(v); return d.length === 8 ? d : null; } },
  "endereco.uf": { caminho: ["endereco", "uf"], normalizar: (v) => { const u = txt(v).toUpperCase(); return UFS.has(u) ? u : null; } },
  "endereco.endereco": { caminho: ["endereco", "endereco"], normalizar: texto(120) },
  "endereco.numero": { caminho: ["endereco", "numero"], normalizar: texto(10) },
  "endereco.complemento": { caminho: ["endereco", "complemento"], normalizar: texto(60) },
  "endereco.bairro": { caminho: ["endereco", "bairro"], normalizar: texto(60) },
  "endereco.cidade": { caminho: ["endereco", "cidade"], normalizar: texto(60) },
  "convenio.matricula": { caminho: ["convenio", "matricula"], normalizar: texto(30) },
  "convenio.validade": { caminho: ["convenio", "validade"], normalizar: (v) => dataIso(v) },
};
const nomeEvento = (chave: string) => chave.replace(".", "_");

// ---------------------------------------------------------------- filas (parte 3 do banco)
export const ASSUNTOS = new Set(["exame", "marcar", "resultado", "outro"]);
export type Contato = { celular: string; telefone: string; email: string; whatsapp: string };
/** Contato vindo da tela, conferido e só com dígitos. null = inválido (a fila não recebe lixo). WhatsApp vazio = não usa. */
export function lerContato(v: unknown): Contato | null {
  const o = obj(v), celular = dig(o.celular), telefone = dig(o.telefone), whatsapp = dig(o.whatsapp), email = txt(o.email).toLowerCase();
  if (celular.length !== 11 || celular[2] !== "9") return null;
  if (telefone && telefone.length !== 10 && telefone.length !== 11) return null;
  if (whatsapp && whatsapp.length !== 10 && whatsapp.length !== 11) return null;
  if (email && !emailOk(email)) return null;
  return { celular, telefone, email, whatsapp };
}
const nomeFila = (v: unknown) => { const n = limpo(txt(v), 121); return n.length <= 120 && n.split(" ").filter((x) => x.length > 1).length >= 2 ? n.toUpperCase() : null; };
export type Fila = { tipo: "com_marcacao" | "sem_marcacao"; senha: number; posicao: number; a_frente: number };
/** Entra na fila (banco confere de novo tudo). null = não entrou; `motivo` diz por quê. */
export async function entrarNaFila(d: Deps, tipo: Fila["tipo"], nome: string, ct: Contato, assunto: string, hora: string): Promise<{ fila?: Fila; motivo?: string }> {
  const { data, error } = await d.rpc("checkin_fila_entrar", { p_tipo: tipo, p_nome: nome, p_telefone: ct.celular, p_email: ct.email, p_whatsapp: ct.whatsapp, p_motivo: assunto, p_hora: hora });
  const r = obj(data);
  if (error || r.ok !== true) return { motivo: txt(r.motivo) || "erro" };
  return { fila: { tipo: r.tipo === "com_marcacao" ? "com_marcacao" : "sem_marcacao", senha: Number(r.senha), posicao: Number(r.posicao), a_frente: Number(r.a_frente) } };
}

export type Plano = { grava: Array<{ chave: string; valor: string; regra: Regra }>; pendentes: string[] };
/**
 * Separa o que PODE ir ao Klingo do que vai para a recepção. Vai para a recepção: chave desconhecida, campo fora de `liberados`, gravação desligada,
 * valor inválido e valor vazio (apagar campo no Klingo nunca foi provado).
 */
export function planejar(alteracoes: Record<string, unknown>, liberados: Set<string>, gravaDireto: boolean): Plano {
  const plano: Plano = { grava: [], pendentes: [] };
  for (const [chave, bruto] of Object.entries(alteracoes)) {
    if (!/^[a-z]+\.[a-z_]+$/.test(chave)) continue;   // nunca devolve texto estranho da tela
    const regra = REGRAS[chave];
    const valor = regra ? regra.normalizar(txt(bruto)) : null;
    if (!gravaDireto || !regra || !liberados.has(nomeEvento(chave)) || !valor) plano.pendentes.push(chave);
    else plano.grava.push({ chave, valor, regra });
  }
  return plano;
}

const CAMPOS_ENDERECO = ["cep", "endereco", "numero", "complemento", "bairro", "cidade", "uf"];

/** Monta o PUT /paciente só com os trechos que mudaram. O convênio leva o id/plano ATUAIS (lidos antes); sem eles o campo vai para a recepção.
 *  ENDEREÇO: o Klingo SUBSTITUI o bloco `endereco` inteiro (provado em 11/12/2026: mandar só `endereco.endereco` apagou CEP, complemento e bairro).
 *  Por isso, se qualquer campo do endereço muda, o bloco vai COMPLETO: o que já está no Klingo + a mudança. */
export function montarCorpo(grava: Plano["grava"], atual: unknown): { corpo: Record<string, unknown>; semConvenio: string[] } {
  const corpo: Record<string, unknown> = {}; const semConvenio: string[] = [];
  const cv = obj(obj(atual).convenio), pl = obj(cv.plano);
  const idConv = txt(cv.id), idPlano = txt(cv.id_plano ?? pl.id);
  for (const g of grava) {
    if (g.regra.caminho[0] === "convenio" && !idConv) { semConvenio.push(g.chave); continue; }
    let no = corpo;
    for (const k of g.regra.caminho.slice(0, -1)) { no[k] = obj(no[k]); no = no[k] as Record<string, unknown>; }
    no[g.regra.caminho[g.regra.caminho.length - 1]] = g.valor;
  }
  if (corpo.endereco) {
    const ant = obj(obj(atual).endereco), novo = corpo.endereco as Record<string, unknown>, cheio: Record<string, unknown> = {};
    for (const k of CAMPOS_ENDERECO) { const v = k in novo ? novo[k] : txt(ant[k]); if (txt(v)) cheio[k] = v; }
    corpo.endereco = cheio;
  }
  if (corpo.convenio) { const c = corpo.convenio as Record<string, unknown>; c.id = idConv; if (idPlano) c.id_plano = idPlano; }
  return { corpo, semConvenio };
}

/** O valor lido de volta é o que foi pedido? */
export function confere(chave: string, lido: Record<string, Record<string, string>>, esperado: string): boolean {
  const [g, c] = chave.split(".");
  const v = txt(lido[g]?.[c]);
  return v === esperado || (REGRAS[chave].normalizar(v) ?? "\u0000") === esperado;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Acha o filho no Klingo. 1) pelo CPF DELE (se tem); só vale se o nascimento E o nome batem (CPF repetido do responsável cai fora aqui).
 * 2) pelo celular do responsável + nascimento da criança (rota do WhatsApp); só vale se nome e nascimento do `user` batem. Nada achado = null (a recepção resolve).
 */
export async function acharFilho(api: KlingoApi, f: { nome: string; nascimento: string; cpf: string; telefone: string }): Promise<string | null> {
  const nasc = dataIso(f.nascimento); if (!nasc) return null;
  const cpf = dig(f.cpf);
  if (cpf.length === 11) {
    try {
      const r = obj(await api.pacientePorCpf(cpf)); const s = resumoPaciente(r);
      if (s.id && /^P\d+$/.test(s.id) && s.nascimento === nasc && nomeConfere(r.nome, f.nome)) return s.id;
    } catch (e) { if (!(e instanceof KlingoErro && e.tipo === "paciente_nao_identificado")) throw e; }
  }
  const tel = dig(f.telefone);
  if (tel.length === 11) {
    const r = await api.pacientePorTelefone(tel, nasc);
    if (r) { const u = obj(r.user), id = txt(u.id); if (/^P\d+$/.test(id) && dataIso(u.nascimento) === nasc && nomeConfere(u.nome, f.nome)) return id; }
  }
  return null;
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

async function confirmar(c: Record<string, unknown>, d: Deps): Promise<Resp> {
  const s = await sessaoDoPaciente(d, c.sessao); if (s.erro) return s.erro;
  const token = c.sessao as string;
  const op = obj((await d.rpc("checkin_opcoes", {})).data);
  const liberados = new Set((Array.isArray(op.campos) ? op.campos : []).map(txt));
  const alteracoes = obj(c.alteracoes);
  const concluir = (tipo: string, alvo: string, estado: string, codigo: string, http: number | null) =>
    d.rpc("checkin_operacao_concluir", { p_token: token, p_tipo: tipo, p_alvo: alvo, p_estado: estado, p_codigo: codigo, p_http: http });

  // ---- 1) cadastro
  const plano = planejar(alteracoes, liberados, op.grava === "direto");
  const gravados: string[] = [], pendentes: string[] = [...plano.pendentes];
  if (plano.grava.length) {
    const ini = obj((await d.rpc("checkin_operacao_iniciar", { p_token: token, p_tipo: "atualizar_cadastro", p_alvo: "cad", p_campos: plano.grava.map((g) => nomeEvento(g.chave)) })).data);
    if (ini.ok !== true) return falha("sessao", 401);
    if (ini.nova !== true) pendentes.push(...plano.grava.map((g) => g.chave));   // já gravou, está gravando ou ficou incerto: não repete
    else {
      let codigo = "", http: number | null = null, estado = "falha";
      try {
        const atual = plano.grava.some((g) => g.regra.caminho[0] === "convenio" || g.regra.caminho[0] === "endereco") ? await d.api.paciente(s.klingo!) : null;
        const { corpo, semConvenio } = montarCorpo(plano.grava, atual);
        const vai = plano.grava.filter((g) => !semConvenio.includes(g.chave));
        pendentes.push(...semConvenio);
        if (!vai.length) { codigo = "sem_convenio"; }
        else {
          await d.api.atualizarPaciente(s.klingo!, corpo);
          const depois = mapearCadastro(await d.api.paciente(s.klingo!)) as unknown as Record<string, Record<string, string>>;
          for (const g of vai) (confere(g.chave, depois, g.valor) ? gravados : pendentes).push(g.chave);
          estado = gravados.length === vai.length ? "sucesso" : "falha"; codigo = estado === "sucesso" ? "" : "nao_gravou";
        }
      } catch (e) {
        for (const g of plano.grava) if (!gravados.includes(g.chave) && !pendentes.includes(g.chave)) pendentes.push(g.chave);
        estado = e instanceof KlingoErro && e.incerto ? "incerto" : "falha"; codigo = e instanceof KlingoErro ? e.tipo : "erro"; http = e instanceof KlingoErro ? e.status : null;
      }
      await concluir("atualizar_cadastro", "cad", estado, codigo, http);
    }
  }

  // ---- 2) check-in (só se a chave estiver em "sim"; só voucher de HOJE achado na lista do próprio paciente)
  const ids = [...new Set((Array.isArray(c.marcacoes) ? c.marcacoes : []).map(txt).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, 10);
  const desligado = op.faz_checkin !== "sim";
  const checkin: Array<{ id: string; ok: boolean }> = [];
  let lista: ReturnType<typeof mapearMarcacoes> | null = null;
  if (ids.length && desligado) for (const id of ids) checkin.push({ id, ok: false });
  else if (ids.length) {
    try { lista = mapearMarcacoes(await d.api.vouchers(s.klingo!), d.hoje()); } catch { lista = null; }
    for (const id of ids) {
      const v = lista?.find((x) => x.id === id);
      if (!v) { checkin.push({ id, ok: false }); continue; }
      if (v.status !== "agendado") { checkin.push({ id, ok: true }); continue; }   // o Klingo já mostra a chegada
      const ini = obj((await d.rpc("checkin_operacao_iniciar", { p_token: token, p_tipo: "checkin", p_alvo: id, p_campos: [id] })).data);
      if (ini.nova !== true) { checkin.push({ id, ok: ini.estado === "sucesso" }); continue; }
      let estado = "falha", codigo = "", http: number | null = null, feito = false;
      try {
        await d.api.checkin(s.klingo!, id);
        const dep = mapearMarcacoes(await d.api.vouchers(s.klingo!), d.hoje()).find((x) => x.id === id);
        feito = dep?.status === "checkin" || dep?.status === "atendido";
        estado = feito ? "sucesso" : "incerto"; codigo = feito ? "" : "sem_confirmacao";
      } catch (e) { estado = e instanceof KlingoErro && e.incerto ? "incerto" : "falha"; codigo = e instanceof KlingoErro ? e.tipo : "erro"; http = e instanceof KlingoErro ? e.status : null; }
      await concluir("checkin", id, estado, codigo, http);
      checkin.push({ id, ok: feito });
    }
  }

  // ---- 2b) fila (só com checkin_fila = sim e com o contato da tela). Quem tem marcação de HOJE (conferida no Klingo) entra na fila com marcação; senão, na sem marcação.
  //      Falha aqui NUNCA derruba o resto: a tela avisa "procure a recepção" e o paciente já tem o cadastro e o check-in feitos.
  let fila: Fila | null = null;
  const contato = lerContato(c.contato);
  if (op.fila === "sim" && contato) {
    try {
      if (ids.length && !lista) lista = mapearMarcacoes(await d.api.vouchers(s.klingo!), d.hoje());
      const minhas = (lista ?? []).filter((v) => ids.includes(v.id));
      const nome = nomeFila(mapearCadastro(await d.api.paciente(s.klingo!)).pessoais.nome);
      if (nome) fila = (await entrarNaFila(d, minhas.length ? "com_marcacao" : "sem_marcacao", nome, contato, minhas.length ? "" : "outro", minhas.map((v) => v.hora).filter(Boolean).sort()[0] ?? "")).fila ?? null;
    } catch { fila = null; }
  }

  // ---- 3) o que a recepção precisa terminar (só nomes e números) e fim da sessão
  await d.rpc("checkin_evento_gravar", { p_token: token, p_tipo: "correcao", p_campos: Object.keys(alteracoes).map(nomeEvento).filter((k) => /^[a-z][a-z_]{0,39}$/.test(k)) });
  await d.rpc("checkin_pendencia_registrar", { p_token: token, p_campos: pendentes.map(nomeEvento), p_marcacoes: checkin.filter((x) => !x.ok).map((x) => x.id) });
  if (c.manter !== true) await d.rpc("checkin_sessao_encerrar", { p_token: token });   // manter: o responsável ainda vai atender outro filho (a sessão vence em 15 min de qualquer jeito)
  return ok({ gravados, pendentes, checkin, checkin_desligado: desligado && ids.length > 0, ...(op.fila === "sim" ? { fila } : {}) });   // `fila` só aparece com a chave ligada: a resposta antiga não muda
}

/** Fotos de quem JÁ é paciente (antes do confirmar): a ficha leva só nome, contato, números das marcações e as fotos. A fila é a do confirmar. */
async function documentos(c: Record<string, unknown>, d: Deps): Promise<Resp> {
  const contato = lerContato(c.contato), fotos = lerFotos(c.fotos);
  if (!fotos?.length || !d.fotos) return falha("formato", 400);
  const s = await sessaoDoPaciente(d, c.sessao); if (s.erro) return s.erro;
  const cad = mapearCadastro(await d.api.paciente(s.klingo!));
  const marcacoes = (Array.isArray(c.marcacoes) ? c.marcacoes : []).map(txt).filter((x) => /^\d{1,12}$/.test(x)).slice(0, 10).join(", ");
  const dados = { nome: cad.pessoais.nome.slice(0, 120), ...(contato ?? { celular: cad.contato.celular, telefone: "", email: "", whatsapp: "" }), marcacoes };
  return await gravarFicha(d, d.fotos, "paciente", dados, fotos, async () => null);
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
    if (acao === "estado") {   // o que está ligado (a tela mostra avisos honestos); nenhum dado de paciente
      const o = obj((await d.rpc("checkin_opcoes", {})).data);
      return ok({ modo: ["sim", "teste"].includes(txt(o.modo)) ? txt(o.modo) : "nao", grava: txt(o.grava) === "direto" ? "direto" : "nao", faz_checkin: txt(o.faz_checkin) === "sim" ? "sim" : "nao", fila: txt(o.fila) === "sim" ? "sim" : "nao", ...(txt(o.ficha) === "sim" ? { ficha: "sim" } : {}) });
    }
    if (acao === "fila_entrar") {   // "vim sem marcação": não identifica no Klingo e não lê nada dele; só nome, assunto e contato vão para a fila
      const nome = nomeFila(c.nome), contato = lerContato(c.contato), assunto = txt(c.motivo);
      if (!nome || !contato || !ASSUNTOS.has(assunto)) return falha("formato", 400);
      if (c.fotos !== undefined) {   // com foto do pedido/carteirinha: vira também uma ficha para a recepção
        const fotos = lerFotos(c.fotos);
        if (!fotos?.length || !d.fotos) return falha("formato", 400);
        return await gravarFicha(d, d.fotos, "paciente", { nome, assunto, ...contato }, fotos, async () => (await entrarNaFila(d, "sem_marcacao", nome, contato, assunto, "")).fila ?? null);
      }
      const r = await entrarNaFila(d, "sem_marcacao", nome, contato, assunto, "");
      if (r.fila) return ok({ fila: r.fila });
      return falha(r.motivo === "desligado" ? "desligado" : r.motivo === "limite" ? "bloqueado" : r.motivo === "erro" ? "erro" : "formato");
    }
    if (acao === "ficha") return d.fotos ? await fichaNaoPaciente(c, d, d.fotos) : falha("erro");
    if (acao === "documentos") return await documentos(c, d);
    if (acao === "ficha_achar") return await fichaAchar(c, d);
    if (acao === "ficha_completar") return d.fotos ? await fichaCompletar(c, d, d.fotos) : falha("erro");
    if (acao === "filhos") {
      const f = obj((await d.rpc("checkin_filhos_listar", { p_token: c.sessao })).data);
      if (f.ok !== true) return falha(txt(f.motivo) === "expirada" ? "expirada" : "sessao", 401);
      const lista = (Array.isArray(f.filhos) ? f.filhos : []).map((x) => obj(x)).filter((x) => UUID.test(txt(x.id)))
        .map((x) => ({ id: txt(x.id), nome: txt(x.nome).slice(0, 40), nascimento: dataIso(x.nascimento) ?? "" }));
      return ok({ filhos: lista });
    }
    if (acao === "escolher") {
      const v = obj((await d.rpc("checkin_sessao_validar", { p_token: c.sessao })).data);
      if (v.ok !== true) return falha(txt(v.motivo) === "expirada" ? "expirada" : "sessao", 401);
      const alvo = c.filho === null || c.filho === undefined || c.filho === "" || c.filho === "eu" ? null : txt(c.filho);
      if (alvo === null) { const g = obj((await d.rpc("checkin_sessao_filho", { p_token: c.sessao, p_filho: null, p_klingo_id: null })).data); return g.ok === true ? ok() : falha("erro"); }
      if (!UUID.test(alvo)) return falha("formato", 400);
      const f = obj((await d.rpc("checkin_filho_dados", { p_token: c.sessao, p_filho: alvo })).data);
      if (f.ok !== true) return falha("filho");
      const id = await acharFilho(d.api, { nome: txt(f.nome), nascimento: txt(f.nascimento), cpf: txt(f.cpf), telefone: txt(f.telefone) });
      if (!id) return falha("filho_sem_cadastro");   // não cria pré-cadastro: a recepção resolve
      const g = obj((await d.rpc("checkin_sessao_filho", { p_token: c.sessao, p_filho: alvo, p_klingo_id: id })).data);
      return g.ok === true ? ok() : falha("erro");
    }
    if (acao === "confirmar") return await confirmar(c, d);
    return falha("acao", 400);
  } catch (e) {
    return falha(e instanceof KlingoErro && e.tipo === "limite" ? "bloqueado" : "erro", 502);   // nunca devolve a mensagem do erro
  }
}
