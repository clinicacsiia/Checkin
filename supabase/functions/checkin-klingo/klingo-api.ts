// Cliente da API externa do Klingo (host api-externa.klingo.app, base /api) usado pelo autoatendimento.
// Cópia usada pelo Checkin (04/12/2026): versão ENXUTA da do webchat (v1.6) só com o que o check-in usa + o método paciente() (GET /paciente com a sessão do próprio paciente).
// Sem dependência do Deno: o `fetch` entra por parâmetro para testar com dados inventados.
//
// Regras que este cliente cumpre (ver docs/klingo-api-externa/GUIA-COMPLETO.md):
//  - NUNCA devolve nem registra o corpo de um erro (pode ter CPF ou nome). Só status, caminho e um tipo interno (`KlingoErro.tipo`).
//    Exceção (v1.2, 14/11/2026): em GET /agenda/horarios|consultas|especialidades|exames (sem dado de paciente) guarda `resumo`: a mensagem sem números longos.
//  - 429 (limite): espera e tenta de novo até 3 vezes, avisando quem chamou (`aoLimite`) para pausar a cota global.
//  - Resposta HTML no lugar de JSON (403 de laudo, 429) é erro, nunca é lida como JSON.
//  - Antes de cada chamada, pede uma ficha da cota global (`antes`).

export const KLINGO_API = "https://api-externa.klingo.app/api";

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export type Query = Record<string, string | number | boolean | undefined | null>;

export type TipoErro =
  | "limite" | "plano_inativo" | "plano_desconhecido" | "sem_medico" | "horario_ocupado" | "ja_cancelado" | "paciente_nao_identificado"
  | "outra_data" | "html" | "nao_autorizado" | "servidor" | "timeout" | "rede" | "sem_token" | "outro";

export class KlingoErro extends Error {
  status: number;
  caminho: string;
  tipo: TipoErro;
  resumo?: string;
  constructor(status: number, caminho: string, tipo: TipoErro = "outro", resumo?: string) {
    super(`Klingo ${status} em ${caminho} (${tipo})`);
    this.status = status;
    this.caminho = caminho;
    this.tipo = tipo;
    if (resumo) this.resumo = resumo;
  }
  /** Depois de um POST que cria algo, estes erros não dizem se o Klingo criou ou não: o resultado é INCERTO. */
  get incerto() { return this.tipo === "timeout" || this.tipo === "rede" || this.tipo === "servidor" || this.tipo === "html" || this.tipo === "limite"; }
}

/** Olha o texto do erro SÓ para classificar; o texto nunca sai daqui. */
export function classificar(status: number, texto: string): TipoErro {
  if (status === 429) return "limite";
  if (/Plano .{0,80}inativ/i.test(texto)) return "plano_inativo";
  if (/Operadora .{0,80}suspens/i.test(texto)) return "plano_inativo";   // 16/11/2026: "Operadora GEAP com atendimento suspenso" (403) é regra do convênio, não falha da API
  if (/Plano n[ãa]o identificado/i.test(texto)) return "plano_desconhecido";
  if (/Nenhum m[ée]dico credenciado/i.test(texto)) return "sem_medico";
  if (/Hor[áa]rio j[áa] ocupado/i.test(texto)) return "horario_ocupado";
  if (/j[áa] cancelado/i.test(texto)) return "ja_cancelado";
  if (/PACIENTE_NAO_IDENTIFICADO/.test(texto)) return "paciente_nao_identificado";
  if (/outra data/i.test(texto)) return "outra_data";
  if (/^\s*</.test(texto)) return "html";
  if (status === 401) return "nao_autorizado";
  if (status >= 500) return "servidor";
  return "outro";
}

export type Opcoes = {
  /** Chamado antes de CADA requisição (aqui entra a cota global). Pode esperar. */
  antes?: () => Promise<void>;
  /** Chamado quando o Klingo responde 429 (aqui a cota global pausa todo mundo). */
  aoLimite?: () => Promise<void> | void;
  esperar?: (ms: number) => Promise<void>;
  base?: string;
  timeoutMs?: number;
  tentativas429?: number;
};

const texto = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
export const cpfDigitos = (v: unknown): string | null => { const d = String(v ?? "").replace(/\D/g, ""); return d.length === 11 ? d : null; };
export const dataIso = (v: unknown): string | null => {
  const s = String(v ?? "").trim(); const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/) ?? s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [a, b, c] = s.includes("/") ? [m[3], m[2], m[1]] : [m[1], m[2], m[3]];
  const d = new Date(`${a}-${b}-${c}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${a}-${b}-${c}` ? null : `${a}-${b}-${c}`;
};
export const semAcento = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();

/** Resumo SEM dado pessoal de GET /paciente/cpf: id, nascimento, quais contatos faltam e o plano cadastrado. */
export function resumoPaciente(r: unknown): { id: string | null; nascimento: string | null; faltando: string[]; planoId: number | null } {
  const o = (r ?? {}) as Record<string, unknown>;
  const ct = (o.contatos ?? {}) as Record<string, unknown>;
  const cv = (o.convenio ?? {}) as Record<string, unknown>;
  const pl = (cv.plano ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const faltando = ["email", "celular", "telefone"].filter((k) => !String(ct[k] ?? "").trim());
  return { id: texto(o.id), nascimento: dataIso(o.dt_nasc), faltando, planoId: num(cv.id_plano) ?? num(pl.id) ?? null };
}

export class KlingoApi {
  private appToken: string;
  private f: Fetcher;
  private o: Required<Pick<Opcoes, "base" | "timeoutMs" | "tentativas429">> & Opcoes;
  constructor(appToken: string, f: Fetcher = (u, i) => fetch(u, i), opcoes: Opcoes = {}) {
    this.appToken = appToken;
    this.f = f;
    this.o = { base: KLINGO_API, timeoutMs: 20_000, tentativas429: 3, ...opcoes };
  }

  private async chamar<T = unknown>(metodo: string, caminho: string, o: { query?: Query; corpo?: unknown; sessao?: string; timeoutMs?: number } = {}): Promise<T> {
    if (!this.appToken) throw new KlingoErro(0, caminho, "sem_token");
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
    const headers: Record<string, string> = { "X-APP-TOKEN": this.appToken, Accept: "application/json" };
    if (o.sessao) headers.Authorization = `Bearer ${o.sessao}`;
    if (o.corpo !== undefined) headers["Content-Type"] = "application/json";
    const esperar = this.o.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let tentativa = 0; ; tentativa++) {
      if (this.o.antes) await this.o.antes();
      let res: Response;
      try {
        res = await this.f(`${this.o.base}${caminho}${q.size ? `?${q}` : ""}`, {
          method: metodo, headers, body: o.corpo === undefined ? undefined : JSON.stringify(o.corpo), signal: AbortSignal.timeout(o.timeoutMs ?? this.o.timeoutMs),
        });
      } catch (e) {
        throw new KlingoErro(0, caminho, (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError" ? "timeout" : "rede");
      }
      const t = await res.text().catch(() => "");
      if (res.status === 429) {
        if (this.o.aoLimite) await this.o.aoLimite();
        if (tentativa < this.o.tentativas429) { await esperar(800 * 2 ** tentativa); continue; }
        throw new KlingoErro(429, caminho, "limite");
      }
      if (!res.ok) throw new KlingoErro(res.status, caminho, classificar(res.status, t));
      if (/^\s*</.test(t) && /html/i.test(res.headers.get("content-type") ?? "html")) throw new KlingoErro(res.status, caminho, "html");
      try { return JSON.parse(t) as T; } catch { return t as unknown as T; }
    }
  }

  /** GET /paciente (Bearer): o cadastro do próprio paciente. Só lido na memória; nunca gravado nem registrado. */
  paciente(sessao: string) { return this.chamar<Record<string, unknown>>("GET", "/paciente", { sessao }); }
  pacientePorCpf(cpf: string) { return this.chamar<Record<string, unknown>>("GET", "/paciente/cpf", { query: { cpf } }); }

  /**
   * POST /externo/login. O id vai EXATAMENTE como o Klingo o devolveu: definitivo "P123456"; pré-cadastro o número puro (com P abre OUTRO paciente).
   * Devolve o token e o `user` para o chamador CONFERIR quem é antes de reservar ou marcar.
   */
  async login(idLogin: string): Promise<{ token: string; user: Record<string, unknown> }> {
    const r = await this.chamar<{ access_token?: string; user?: Record<string, unknown> }>("POST", "/externo/login", { corpo: { id: String(idLogin) } });
    if (!r?.access_token) throw new KlingoErro(0, "/externo/login", "outro");
    return { token: r.access_token, user: r.user ?? {} };
  }

  /** GET /vouchers — marcações ATIVAS da sessão. */
  vouchers(sessao: string) { return this.chamar<Array<Record<string, unknown>>>("GET", "/vouchers", { sessao }); }

  /** PUT /paciente (Bearer) — atualiza SÓ o trecho enviado (ex.: {"contatos":{"celular":"…"}}). Quem chama PRECISA ler de novo (GET /paciente) para confirmar: o Klingo pode responder 200 e ignorar o campo. */
  atualizarPaciente(sessao: string, corpo: Record<string, unknown>) { return this.chamar<unknown>("PUT", "/paciente", { sessao, corpo }); }

  /** POST /checkin — registra a chegada pelo id do VOUCHER (de GET /vouchers). Só vale no dia do atendimento (outro dia = 403 "outra data"). */
  checkin(sessao: string, idVoucher: number | string) { return this.chamar<unknown>("POST", "/checkin", { sessao, corpo: { id: Number(idVoucher), expresso: false } }); }

  /**
   * POST /paciente/identificar com TELEFONE + nascimento (rota do WhatsApp). Só acha quem tem cadastro definitivo. 4xx (menos 429) = não achou (null); queda, 5xx e limite sobem.
   * Quem chama PRECISA conferir nome e nascimento do `user` antes de usar a sessão.
   */
  async pacientePorTelefone(telefone: string, nascimento: string): Promise<{ token: string; user: Record<string, unknown> } | null> {
    try {
      const r = await this.chamar<{ access_token?: string; user?: Record<string, unknown> }>("POST", "/paciente/identificar", { corpo: { telefone: String(telefone).replace(/\D/g, ""), dt_nascimento: nascimento } });
      if (!r?.access_token) return null;
      return { token: r.access_token, user: r.user ?? {} };
    } catch (e) {
      if (e instanceof KlingoErro && e.status >= 400 && e.status < 500 && e.status !== 429) return null;
      throw e;
    }
  }
}

/**
 * O nome do Klingo é o mesmo que o do nosso cadastro? Rígido: nome vazio ou de uma palavra só NÃO conta. Ignora acento, caixa e ligações (de, da, do, e).
 * Igual, começo igual (nome digitado sem o último sobrenome) ou mesmo primeiro e último nome com todos os nomes do mais curto presentes no outro. (Cópia de nomeConfere do webchat v1.6.)
 */
export function nomeConfere(a: unknown, b: unknown): boolean {
  const lig = new Set(["DE", "DA", "DO", "DAS", "DOS", "E"]);
  const toks = (v: unknown) => semAcento(v).split(" ").filter((t) => t && !lig.has(t));
  const x = toks(a), y = toks(b);
  if (x.length < 2 || y.length < 2) return false;
  const [curto, longo] = x.length <= y.length ? [x, y] : [y, x];
  if (curto.every((t, i) => t === longo[i])) return true;
  return x.join(" ") === y.join(" ") || (x[0] === y[0] && x[x.length - 1] === y[y.length - 1] && x.filter((t) => y.includes(t)).length >= Math.min(x.length, y.length));
}

/** Voucher enxuto (sem nome nem dado do paciente). */
export function resumoVoucher(v: Record<string, unknown> | null | undefined) {
  const proc = v?.procedimento as Record<string, unknown> | string | undefined, uni = v?.unidade as Record<string, unknown> | undefined, rea = v?.realizador as Record<string, unknown> | undefined;
  return {
    id: v?.id === undefined || v?.id === null ? null : String(v.id), status: texto(v?.status), data: texto(v?.data), hora: texto(v?.hora)?.slice(0, 5) ?? null,
    procedimento: typeof proc === "object" ? texto(proc?.descr) : texto(proc), unidade: texto(uni?.nome), profissional: texto(rea?.nome), idExterno: texto(v?.id_externo),
    // v1.1 (14/11/2026): id do procedimento (para saber se a marcação pode ser remarcada pelo chat); campo novo, quem já usa o resumo não é afetado
    procedimentoId: typeof proc === "object" && proc?.id !== undefined && proc?.id !== null ? String(proc.id) : null,
  };
}

/**
 * Cota global (tabela klingo_cota no banco): pede 1 ficha antes de cada chamada ao Klingo e espera a reposição (no máximo `maxTentativas` vezes).
 * `rpc` é o supabase.rpc do service_role. Se a cota não liberar a tempo, lança erro "limite" (o chamador cai para o plano B).
 */
export function cotaGlobal(
  rpc: (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown }>,
  o: { maxTentativas?: number; maxEsperaMs?: number; esperar?: (ms: number) => Promise<void> } = {},
) {
  const esperar = o.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return async () => {
    for (let i = 0; i < (o.maxTentativas ?? 8); i++) {
      const { data } = await rpc("klingo_cota_pegar", { p_n: 1 });
      const d = (data ?? {}) as { ok?: boolean; espera_ms?: number };
      if (d.ok) return;
      await esperar(Math.min(Math.max(Number(d.espera_ms ?? 1000), 50), o.maxEsperaMs ?? 5000));
    }
    throw new KlingoErro(0, "cota", "limite");
  };
}
