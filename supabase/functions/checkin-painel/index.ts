// FLUXOGRAMA: entrada (POST JSON da página /painel; ou POST com x-sync-key para conferir a ESTRUTURA do relatório) -> validação (origem; corpo até 8 KB; sessão no banco)
//   -> lógica (painel.ts) -> saída (JSON; nada de dado de paciente ou de funcionário em log).
// Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
// Publicar com verify_jwt=false (quem protege é o token de sessão do painel). Secret: KLINGO_APP_TOKEN. Banco: parte 4.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { colunas, modulosDe, type Relatorio, tratar } from "./painel.ts";

const RELATORIO = "https://api-externa.klingo.app/api/info/relatorio?id=15662";
const ORIGENS = ["https://clinicacsiia.github.io", "http://localhost:8000", "http://localhost:8080", "http://127.0.0.1:8000", "http://127.0.0.1:8080"];
const cors = (o: string | null): Record<string, string> => ({
  ...(o && ORIGENS.includes(o) ? { "Access-Control-Allow-Origin": o, Vary: "Origin" } : {}),
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store",
});
const json = (b: unknown, status: number, o: string | null) => new Response(JSON.stringify(b), { status, headers: { ...cors(o), "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origem) });
  if (req.method !== "POST") return json({ ok: false, motivo: "metodo" }, 405, origem);
  const token = Deno.env.get("KLINGO_APP_TOKEN");
  if (!token) return json({ ok: false, motivo: "erro" }, 500, origem);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const relatorio = async (): Promise<Relatorio> => {
    const r = await fetch(RELATORIO, { headers: { "X-APP-TOKEN": token }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error("relatorio");
    return await r.json();
  };
  // conferência da estrutura (títulos de coluna, quantas linhas e a contagem por módulo; nada de nome, CPF ou nascimento), como em klingo-inspecionar-chat
  if (req.headers.get("x-sync-key")) {
    const { data: seg } = await supabase.from("config").select("valor").eq("chave", "ia_segredo").maybeSingle();
    if (!seg?.valor || req.headers.get("x-sync-key") !== seg.valor) return json({ ok: false }, 403, origem);
    try {
      const r = await relatorio(), c = colunas(r);
      const modulos: Record<string, number> = {};   // nome do módulo -> quantos têm (sem dizer quem)
      for (const l of (Array.isArray(r.result?.data) ? r.result.data : []) as Record<string, unknown>[]) for (const m of new Set(modulosDe(l[c.modulos]))) modulos[m.slice(0, 40)] = (modulos[m.slice(0, 40)] ?? 0) + 1;
      // por que um login foi negado: recebe só o SHA-256 do CPF e do nascimento, devolve sim/não e os módulos daquele cadastro
      const pedido = await req.json().catch(() => ({})) as { cpf_sha256?: string; nasc_sha256?: string };
      if (pedido.cpf_sha256) {
        const sha = async (v: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))), (b) => b.toString(16).padStart(2, "0")).join("");
        const todas = (Array.isArray(r.result?.data) ? r.result.data : []) as Record<string, unknown>[];
        const meus = [], mesmaData = [];
        for (const l of todas) {
          const cpf = String(l[c.cpf] ?? "").replace(/\D/g, ""), nasc = String(l[c.nascimento] ?? "").slice(0, 10);
          const item = { tem_cpf: !!cpf, tem_nascimento: !!nasc, nascimento_confere: !!nasc && await sha(nasc) === pedido.nasc_sha256, modulos: modulosDe(l[c.modulos]) };
          if (cpf && await sha(cpf.padStart(11, "0")) === pedido.cpf_sha256) meus.push(item);
          else if (item.nascimento_confere) mesmaData.push(item);
        }
        return json({ ok: true, com_esse_cpf: meus, com_esse_nascimento_e_outro_cpf: mesmaData }, 200, origem);
      }
      const linhas = (Array.isArray(r.result?.data) ? r.result.data : []) as Record<string, unknown>[];
      const moldes = (col: string) => {   // só o desenho do valor (número vira 9, letra vira A), com quantos têm cada desenho
        const m: Record<string, number> = {};
        for (const l of linhas) { const k = `${typeof l[col]}:${String(l[col] ?? "").replace(/\d/g, "9").replace(/\p{L}/gu, "A").slice(0, 40)}`; m[k] = (m[k] ?? 0) + 1; }
        return Object.fromEntries(Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, 10));
      };
      return json({ ok: true, formatos: { cpf: moldes(c.cpf), nascimento: moldes(c.nascimento) }, modulos: Object.fromEntries(Object.entries(modulos).sort((a, b) => b[1] - a[1]).slice(0, 80)), titulos: c.todas.map((x) => x.titulo), achou: { cpf: !!c.cpf, nascimento: !!c.nascimento, nome: !!c.nome, situacao: !!c.situacao }, linhas: Array.isArray(r.result?.data) ? r.result.data.length : null }, 200, origem);
    } catch { return json({ ok: false, motivo: "relatorio" }, 502, origem); }
  }
  if (!origem || !ORIGENS.includes(origem)) return json({ ok: false, motivo: "origem" }, 403, origem);
  const texto = await req.text().catch(() => "");
  if (texto.length > 8192) return json({ ok: false, motivo: "formato" }, 413, origem);
  let c: Record<string, unknown> = {};
  try { c = JSON.parse(texto); } catch { return json({ ok: false, motivo: "formato" }, 400, origem); }
  const balde = supabase.storage.from("checkin-docs");
  const r = await tratar(c, {
    rpc: (n, a) => supabase.rpc(n, a), relatorio,
    fotos: { link: async (p) => (await balde.createSignedUrl(p, 300)).data?.signedUrl ?? null, apagar: async (p) => !(await balde.remove(p)).error },
  });
  return json(r.corpo, r.status, origem);
});
