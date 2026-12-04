// FLUXOGRAMA: entrada (POST do navegador: acao + dados) -> validação (checkin_ligado; formato; limite de 5 erros/hora por CPF)
//   -> lógica (identificar: GET /paciente/cpf + nascimento + id "P…"; depois login no Klingo, GET /paciente e GET /vouchers; NADA é gravado no Klingo nesta versão)
//   -> saída (formatos de js/integracao-simulada.js; nunca o id P, o token do Klingo nem corpo de erro)
// Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2: leitura real). NÃO IMPLANTADA: depende do OK do dono.
// Rollback: apagar a função; chave checkin_ligado = 'nao'.
// Secret: KLINGO_APP_TOKEN (o mesmo do webchat). Toda chamada ao Klingo passa por klingo_cota_pegar.
import { createClient } from "jsr:@supabase/supabase-js@2";

const BASE = "https://api-externa.klingo.app/api";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: cors });
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const iso = (v: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(txt(v)); return m ? `${m[1]}-${m[2]}-${m[3]}` : ""; };
const hoje = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ ok: false, motivo: "erro" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const appToken = Deno.env.get("KLINGO_APP_TOKEN");
  const c = await req.json().catch(() => ({}));
  try {
    const { data: lig } = await sb.from("config").select("valor").eq("chave", "checkin_ligado").maybeSingle();
    if (!appToken || !["teste", "sim"].includes(String(lig?.valor ?? "nao"))) return json({ ok: false, motivo: "bloqueado" });

    // GET/POST no Klingo sempre pela cota global; devolve null em erro (sem corpo, sem dado pessoal)
    const klingo = async (metodo: string, caminho: string, o: { query?: Record<string, string>; corpo?: unknown; bearer?: string } = {}) => {
      for (let i = 0; i < 8; i++) { const { data } = await sb.rpc("klingo_cota_pegar", { p_n: 1 }); if ((data as { ok?: boolean })?.ok) break; if (i === 7) return null; await new Promise((r) => setTimeout(r, 500)); }
      const q = o.query ? `?${new URLSearchParams(o.query)}` : "";
      const h: Record<string, string> = { "X-APP-TOKEN": appToken, Accept: "application/json" };
      if (o.bearer) h.Authorization = `Bearer ${o.bearer}`;
      if (o.corpo !== undefined) h["Content-Type"] = "application/json";
      const r = await fetch(`${BASE}${caminho}${q}`, { method: metodo, headers: h, body: o.corpo === undefined ? undefined : JSON.stringify(o.corpo), signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (r?.status === 429) await sb.rpc("klingo_cota_429");
      if (!r || !r.ok) return null;
      return await r.json().catch(() => null) as Record<string, unknown> | Array<Record<string, unknown>> | null;
    };
    const sessaoKlingo = async (token: string) => {
      const { data } = await sb.from("checkin_sessao").select("klingo_id").eq("token_hash", await sha(String(token ?? ""))).gt("expira_em", new Date().toISOString()).maybeSingle();
      if (!data) return null;
      const l = await klingo("POST", "/externo/login", { corpo: { id: data.klingo_id } }) as { access_token?: string } | null;
      return l?.access_token ?? null;
    };

    if (c.acao === "identificar") {
      const cpf = dig(c.cpf), nasc = iso(c.nascimento);
      if (cpf.length !== 11 || !nasc) return json({ ok: false, motivo: "erro" });
      const ch = await sha(cpf);
      const { count } = await sb.from("checkin_tentativa").select("*", { count: "exact", head: true }).eq("cpf_hash", ch).eq("ok", false).gt("em", new Date(Date.now() - 3600_000).toISOString());
      if ((count ?? 0) >= 5) return json({ ok: false, motivo: "bloqueado" });
      const r = await klingo("GET", "/paciente/cpf", { query: { cpf } }) as Record<string, unknown> | null;
      const id = txt(r?.id);
      let motivo: string | null = !r ? "nao_encontrado" : iso(r.dt_nasc) !== nasc ? "divergente" : !/^P\d+$/.test(id) ? "pre_cadastro" : null;
      await sb.from("checkin_tentativa").insert({ cpf_hash: ch, ok: motivo === null });
      if (motivo) return json({ ok: false, motivo });
      const token = crypto.randomUUID() + crypto.randomUUID();
      await sb.from("checkin_sessao").insert({ token_hash: await sha(token), klingo_id: id });
      await sb.from("checkin_evento").insert({ tipo: "identificou" });
      return json({ ok: true, sessao: token });
    }

    const bearer = await sessaoKlingo(c.sessao);
    if (!bearer) return json({ ok: false, motivo: "sessao" }, 401);

    if (c.acao === "marcacoes") {
      const v = await klingo("GET", "/vouchers", { bearer });
      const lista = Array.isArray(v) ? v : [];
      return json({ ok: true, marcacoes: lista.filter((x) => iso(x.data) === hoje()).map((x) => {
        const p = x.procedimento as Record<string, unknown> | string | undefined, u = x.unidade as Record<string, unknown> | undefined, re = x.realizador as Record<string, unknown> | undefined;
        return { id: txt(x.id), hora: txt(x.hora).slice(0, 5), procedimento: typeof p === "object" ? txt(p?.descr) : txt(p), unidade: txt(u?.nome), profissional: txt(re?.nome), status: "agendado" };
      }) });
    }

    if (c.acao === "cadastro") {
      const p = await klingo("GET", "/paciente", { bearer }) as Record<string, any> | null;
      if (!p) return json({ ok: false, motivo: "erro" });
      const d = p.docs ?? {}, ct = p.contatos ?? {}, e = p.endereco ?? {}, cv = p.convenio ?? {};
      await sb.from("checkin_evento").insert({ tipo: "leu" });
      // Formato do Klingo ainda NÃO provado campo a campo (Fase 0): campos ausentes voltam vazios e a tela mostra "não informado".
      return json({ ok: true, cadastro: {
        pessoais: { nome: txt(p.nome), cpf: dig(d.cpf), nascimento: iso(p.dt_nasc), sexo: txt(p.sexo).toUpperCase().slice(0, 1), mae: txt(p.mae), rg: txt(d.rg) },
        contato: { celular: dig(ct.celular), telefone: dig(ct.telefone), email: txt(ct.email) },
        endereco: { cep: dig(e.cep), endereco: txt(e.endereco ?? e.logradouro), numero: txt(e.numero), complemento: txt(e.complemento), bairro: txt(e.bairro), cidade: txt(e.cidade), uf: txt(e.uf).toUpperCase() },
        convenio: { operadora: txt(cv.nome), plano: txt(cv.plano?.nome ?? cv.plano_nome), matricula: txt(cv.id_paciente), validade: iso(cv.validade) },
      } });
    }

    if (c.acao === "confirmar") {
      // Fase 2: NADA é gravado no Klingo e NENHUM check-in é feito. Tudo vira pendência para a recepção (nunca "sucesso" falso).
      const campos = Object.keys(c.alteracoes ?? {}).filter((k) => /^[a-z]+\.[a-z]+$/.test(k));
      const ids = Array.isArray(c.marcacoes) ? c.marcacoes.map(txt) : [];
      await sb.from("checkin_evento").insert({ tipo: "confirmou", campos, marcacoes: ids.length });
      return json({ ok: true, gravados: [], pendentes: campos, checkin: ids.map((id: string) => ({ id, ok: false })) });
    }
    return json({ ok: false, motivo: "erro" }, 400);
  } catch {
    return json({ ok: false, motivo: "erro" }, 500);
  }
});
