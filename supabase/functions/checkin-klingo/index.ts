// FLUXOGRAMA: entrada (POST JSON da página do Checkin, ação identificar | marcacoes | cadastro | confirmar | fila_entrar) -> validação (origem permitida; corpo até 4 KB, ou 12 MB nas ações com foto; modo, limite por CPF e limite global conferidos pelo BANCO)
//   -> lógica (checkin.ts: identidade no Klingo, sessão de 15 min no banco, leitura do cadastro e das marcações de hoje só na memória) -> saída (JSON enxuto; nada de dado de paciente em log, erro ou banco)
// Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2, só leitura; não grava nada no Klingo).
// Publicar com verify_jwt=false (a página não tem login do Supabase; quem protege é o token de sessão, conferido pelo banco).
// Secret: KLINGO_APP_TOKEN (o mesmo das outras funções). RPCs (só service_role): checkin_tentativa, checkin_sessao_abrir, checkin_sessao_validar, checkin_evento_gravar, checkin_fila_entrar (parte 3),
// checkin_sessao_encerrar, klingo_identidade_registrar, klingo_cota_pegar, klingo_cota_429. Aplicar supabase/checkin-parte1-leitura.sql ANTES de publicar.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { cotaGlobal, KlingoApi } from "./klingo-api.ts";
import { hojeBrasilia, tratar } from "./checkin.ts";

const ORIGENS = ["https://clinicacsiia.github.io", "http://localhost:8000", "http://localhost:8080", "http://127.0.0.1:8000", "http://127.0.0.1:8080"];
const cors = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGENS.includes(origem) ? { "Access-Control-Allow-Origin": origem, Vary: "Origin" } : {}),
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store",
});
const json = (b: unknown, status: number, origem: string | null) => new Response(JSON.stringify(b), { status, headers: { ...cors(origem), "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origem) });
  if (req.method !== "POST") return json({ ok: false, motivo: "metodo" }, 405, origem);
  if (!origem || !ORIGENS.includes(origem)) return json({ ok: false, motivo: "origem" }, 403, origem);   // navegador de verdade sempre manda a origem
  const token = Deno.env.get("KLINGO_APP_TOKEN");
  if (!token) return json({ ok: false, motivo: "erro" }, 500, origem);
  const texto = await req.text().catch(() => "");
  if (texto.length > 12_000_000) return json({ ok: false, motivo: "formato" }, 413, origem);
  let c: Record<string, unknown> = {};
  try { c = JSON.parse(texto); } catch { return json({ ok: false, motivo: "formato" }, 400, origem); }
  if (texto.length > 4096 && !["ficha", "ficha_completar", "documentos", "fila_entrar"].includes(String(c?.acao))) return json({ ok: false, motivo: "formato" }, 413, origem);   // só quem manda foto pode ser grande
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const rpc = (n: string, a: Record<string, unknown>) => supabase.rpc(n, a);
  const api = new KlingoApi(token, (u, i) => fetch(u, i), { antes: cotaGlobal(rpc), aoLimite: async () => { await supabase.rpc("klingo_cota_429"); } });
  const balde = supabase.storage.from("checkin-docs");
  const fotos = {
    subir: async (p: string, b: Uint8Array) => !(await balde.upload(p, b, { contentType: p.endsWith(".pdf") ? "application/pdf" : "image/jpeg" })).error,
    apagar: async (p: string[]) => !(await balde.remove(p)).error,
  };
  const r = await tratar(c, { rpc, api, hoje: () => hojeBrasilia(), fotos });
  return json(r.corpo, r.status, origem);
});
