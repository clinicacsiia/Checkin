// Painel da recepção: login por CPF + nascimento conferidos no relatório #15662 do Klingo, e as ações nas fichas. Sem Deno: banco, relatório e Storage entram por parâmetro.
// FLUXOGRAMA: entrada (ação + token ou CPF/nascimento) -> validação (formato; limite de tentativas no BANCO) -> lógica (login: lê o relatório na memória e procura a linha;
//   demais ações: sessão válida) -> saída (JSON enxuto). Nunca devolve nem registra linha do relatório. Coluna não encontrada = acesso NEGADO.
// Versão 1.1 — 28/12/2026 / Mudança: só entra quem tem o módulo da recepção (coluna "Usuário - Módulos").
// Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
export type Rpc = (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error?: unknown }>;
export type Relatorio = { error?: unknown; result?: { columns?: unknown; group_cols?: unknown; data?: unknown } };
export type Fotos = { link(caminho: string): Promise<string | null>; apagar(caminhos: string[]): Promise<boolean> };
export type Deps = { rpc: Rpc; relatorio: () => Promise<Relatorio>; fotos: Fotos };
export type Resp = { status: number; corpo: Record<string, unknown> };

const ok = (corpo: Record<string, unknown> = {}): Resp => ({ status: 200, corpo: { ok: true, ...corpo } });
const falha = (motivo: string, status = 200): Resp => ({ status, corpo: { ok: false, motivo } });
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const obj = (v: unknown) => (typeof v === "object" && v && !Array.isArray(v) ? v as Record<string, unknown> : {});
const lista = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);
const semAcento = (v: unknown) => txt(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const data = (v: unknown) => {
  const t = txt(v), br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : "";
};

export function colunas(r: Relatorio) {
  const cols = [...lista(r.result?.group_cols), ...lista(r.result?.columns)].map((c) => ({ nome: txt(c.name), titulo: semAcento(c.title ?? c.name) }));
  const achar = (re: RegExp) => cols.filter((c) => re.test(c.titulo));
  const um = (re: RegExp) => { const a = achar(re); return a.length === 1 ? a[0].nome : ""; };
  return { todas: cols, cpf: um(/\bcpf\b/), nascimento: um(/nasc/), nome: (achar(/\bnome\b/)[0] ?? achar(/funcionario|colaborador/)[0])?.nome ?? "", modulos: um(/modulo/), situacao: um(/^(ativo|situacao|status)\b/) };
}

/** Os módulos de uma célula, um por item, sem acento e em minúsculas (lista, ou texto separado por vírgula, ponto e vírgula, barra ou linha). */
export const modulosDe = (v: unknown) => (Array.isArray(v) ? v : txt(v).split(/[,;|\n]|<br\s*\/?>/i)).map(semAcento).filter(Boolean);

/** Acha o funcionário. null = não está, não tem o módulo da recepção ou está inativo. Lança se o relatório não tem as colunas CPF, nascimento e módulos. */
export function procurar(r: Relatorio, cpf: string, nascimento: string): { nome: string } | null {
  if (r.error || !Array.isArray(r.result?.data)) throw new Error("relatorio");
  const c = colunas(r);
  if (!c.cpf || !c.nascimento || !c.modulos) throw new Error("colunas");
  for (const l of lista(r.result.data)) {
    const d = txt(l[c.cpf]).replace(/\D/g, "");
    if (!d || d.padStart(11, "0") !== cpf || data(l[c.nascimento]) !== nascimento) continue;
    if (!modulosDe(l[c.modulos]).some((m) => /\brecepcao\b/.test(m))) continue;   // só quem tem o módulo da recepção
    if (c.situacao && /^(n|nao|0|false|i|inativo|desligado|bloqueado)$/.test(semAcento(l[c.situacao]))) continue;
    return { nome: (c.nome ? txt(l[c.nome]).split(/\s+/)[0] : "").toUpperCase() || "EQUIPE" };
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITAVEIS = ["nome", "cpf", "nascimento", "sexo", "mae", "celular", "whatsapp", "telefone", "email", "cep", "endereco", "numero", "complemento", "bairro", "cidade", "uf", "convenio", "matricula", "validade", "obs"];

export async function tratar(c: Record<string, unknown>, d: Deps): Promise<Resp> {
  const acao = txt(c.acao);
  try {
    if (acao === "entrar") {
      const cpf = txt(c.cpf).replace(/\D/g, ""), nasc = data(c.nascimento);
      if (cpf.length !== 11 || !nasc) return falha("formato", 400);
      if (obj((await d.rpc("checkin_painel_tentativa", { p_cpf: cpf })).data).ok !== true) return falha("bloqueado");
      const f = procurar(await d.relatorio(), cpf, nasc);
      if (!f) return falha("negado");
      const s = obj((await d.rpc("checkin_painel_abrir", { p_cpf: cpf, p_nome: f.nome })).data);
      return s.ok === true ? ok({ token: s.token, nome: f.nome }) : falha("erro");
    }
    const s = obj((await d.rpc("checkin_painel_sessao", { p_token: txt(c.token) })).data);
    if (s.ok !== true) return falha("sessao", 401);
    const quem = txt(s.quem), id = txt(c.id);
    if (acao === "sair") { await d.rpc("checkin_painel_sair", { p_token: txt(c.token) }); return ok(); }
    if (acao === "listar") return ok({ fichas: (await d.rpc("checkin_ficha_listar", { p_quem: quem })).data ?? [] });
    if (!UUID.test(id)) return falha("formato", 400);
    if (acao === "foto") {
      // só foto de ficha aberta que existe na lista: nunca um caminho qualquer do Storage
      const f = lista((await d.rpc("checkin_ficha_listar", { p_quem: quem })).data).find((x) => x.id === id && x.status !== "concluida");
      const caminho = txt(c.arquivo);
      if (!f || !Array.isArray(f.arquivos) || !f.arquivos.includes(caminho)) return falha("nao_existe", 404);
      const url = await d.fotos.link(caminho);
      return url ? ok({ url }) : falha("erro");
    }
    let r: Record<string, unknown>;
    if (acao === "pegar") r = obj((await d.rpc("checkin_ficha_pegar", { p_id: id, p_quem: quem, p_nome: txt(s.nome), p_forcar: c.forcar === true })).data);
    else if (acao === "salvar") {
      const dados = Object.fromEntries(Object.entries(obj(c.dados)).filter(([k]) => EDITAVEIS.includes(k)).map(([k, v]) => [k, txt(v).slice(0, 120)]));
      r = obj((await d.rpc("checkin_ficha_salvar", { p_id: id, p_quem: quem, p_dados: dados })).data);
    } else if (acao === "concluir") {
      r = obj((await d.rpc("checkin_ficha_concluir", { p_id: id, p_quem: quem })).data);
      const arq = Array.isArray(r.arquivos) ? r.arquivos.map(String) : [];
      if (r.ok === true && arq.length) await d.fotos.apagar(arq).catch(() => false);   // se falhar, a limpeza automática apaga depois
    } else return falha("acao", 400);
    return r.ok === true ? ok() : falha(txt(r.motivo) || "erro");
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return falha(m === "colunas" || m === "relatorio" ? m : "erro", 502);   // nunca devolve a mensagem do erro
  }
}
