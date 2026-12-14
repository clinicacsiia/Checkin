// FLUXOGRAMA: entrada (POST JSON do navegador do paciente, GitHub Pages) -> validação (origem CORS, tamanho do corpo, chave de desligamento em public.config,
//   trava de tentativas por CPF e por aparelho, formato de cada campo e do arquivo) -> lógica (CPF + nascimento conferidos no Klingo; sessão curta guardada no banco;
//   leitura do cadastro, das marcações de hoje e das guias no Klingo; ficha, pendências e documentos guardados no banco do programa)
//   -> saída (JSON enxuto; nunca o token do Klingo, o id "P…" ou o corpo de erro do Klingo; nada de dado de paciente no log).
// Versão 1.0 — 14/12/2026 / Mudança: primeira versão (Fase 2: leitura real). NÃO ESCREVE NO KLINGO: alterações viram pendência para a recepção e a chegada continua com a recepção
//   (PUT /paciente e POST /checkin entram na Fase 3/4, depois da prova da Fase 0).
//
// Publicar SÓ depois de aplicar supabase/checkin-parte1-ficha-e-documentos.sql e supabase/checkin-parte2-sessao.sql, e com o OK do dono.
// Publicar com verify_jwt=false (a página não tem login do Supabase; quem protege é CPF + nascimento conferidos no Klingo, a trava de tentativas e a chave checkin_ligado).
// Secret: KLINGO_APP_TOKEN (o mesmo das outras funções). RPCs usadas (só do service_role): klingo_hash, klingo_cota_pegar, klingo_cota_429.
// Ações: identificar | marcacoes | cadastro | documentos | enviar_documento | confirmar | encerrar.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { cotaGlobal, KlingoApi, KlingoErro, resumoPaciente } from "./klingo-api.ts";
import {
  CAMPOS_KLINGO, CAMPOS_PROGRAMA, cpfDigitos, dataIso, documentosExigidos, FICHA_CAMPOS, hojeBahia, idadeEm, juntarFicha, lerChaveDocumento, limparLista, limparNaoTem,
  mapearCadastro, marcacoesDeHoje, validarArquivo,
} from "./mapa.ts";

const ORIGENS = ["https://clinicacsiia.github.io", "http://localhost:8000", "http://localhost:8080", "http://127.0.0.1:8000", "http://127.0.0.1:8080"];
const MAX_CORPO = 4 * 1024;
const MAX_CORPO_ARQUIVO = 7_200_000;          // 5 MB em base64 + folga
const SESSAO_MIN = 15;                         // vale 15 minutos sem uso; cada chamada renova
const FALHAS_CPF_HORA = 5, FALHAS_APARELHO_HORA = 20, MAX_DOCUMENTOS = 20;

const cors = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGENS.includes(origem) ? { "Access-Control-Allow-Origin": origem, Vary: "Origin" } : {}),
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
});
const json = (b: unknown, status: number, origem: string | null) => new Response(JSON.stringify(b), { status, headers: { ...cors(origem), "Content-Type": "application/json" } });

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (t: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));
const tokenNovo = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const umaHoraAtras = () => new Date(Date.now() - 3600_000).toISOString();
const numeros = (v: unknown): number[] => (Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);

Deno.serve(async (req: Request) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origem) });
  if (req.method !== "POST") return json({ ok: false, motivo: "metodo" }, 405, origem);
  const appToken = Deno.env.get("KLINGO_APP_TOKEN");
  if (!appToken) return json({ ok: false, motivo: "erro" }, 500, origem);

  const bruto = await req.text().catch(() => "");
  let c: Record<string, unknown> = {};
  try { c = JSON.parse(bruto) ?? {}; } catch { return json({ ok: false, motivo: "erro" }, 400, origem); }
  const acao = String(c.acao ?? "");
  if (bruto.length > (acao === "enviar_documento" ? MAX_CORPO_ARQUIVO : MAX_CORPO)) return json({ ok: false, motivo: "tamanho" }, 413, origem);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const rpc = (n: string, a: Record<string, unknown>) => supabase.rpc(n, a);
  const api = new KlingoApi(appToken, (u, i) => fetch(u, i), { antes: cotaGlobal(rpc), aoLimite: async () => { await supabase.rpc("klingo_cota_429"); } });
  const hash = async (t: string): Promise<string> => { const { data, error } = await rpc("klingo_hash", { p_texto: t }); if (error || typeof data !== "string") throw new Error("hash"); return data; };

  try {
    const { data: linhas } = await supabase.from("config").select("chave, valor").in("chave", ["checkin_ligado", "checkin_grava_klingo", "checkin_faz_checkin", "checkin_guarda_ficha", "checkin_pede_documentos", "checkin_documento_dias"]);
    const cfg: Record<string, string> = Object.fromEntries((linhas ?? []).map((l: { chave: string; valor: string }) => [l.chave, l.valor]));
    const ligado = cfg.checkin_ligado ?? "nao";

    // ---------- identificar: CPF + nascimento conferidos no Klingo, abre a sessão ----------
    if (acao === "identificar") {
      if (ligado !== "teste" && ligado !== "sim") return json({ ok: false, motivo: "desligado" }, 200, origem);
      const cpf = cpfDigitos(c.cpf), nasc = dataIso(c.nascimento);
      if (!cpf || !nasc) return json({ ok: false, motivo: "erro" }, 400, origem);
      const cpfHash = await hash(cpf);
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "sem-ip";
      const aparelho = await hash("ip|" + ip);
      if (ligado === "teste") {
        const { data: aut } = await supabase.from("checkin_teste_autorizado").select("cpf_hash").eq("cpf_hash", cpfHash).maybeSingle();
        if (!aut) return json({ ok: false, motivo: "desligado" }, 200, origem);
      }
      // limpeza barata de sessões e tentativas velhas
      await supabase.from("checkin_sessao").delete().lt("expira_em", new Date().toISOString());
      await supabase.from("checkin_tentativa").delete().lt("em", new Date(Date.now() - 2 * 86400_000).toISOString());
      // trava: CPF + nascimento têm ~36 mil combinações; sem limite daria para adivinhar
      const falhasDe = async (coluna: "cpf_hash" | "aparelho_hash", valor: string) =>
        (await supabase.from("checkin_tentativa").select("id", { count: "exact", head: true }).eq(coluna, coluna === "cpf_hash" ? cpfHash : valor).eq("ok", false).gte("em", umaHoraAtras())).count ?? 0;
      if ((await falhasDe("cpf_hash", cpfHash)) >= FALHAS_CPF_HORA || (await falhasDe("aparelho_hash", aparelho)) >= FALHAS_APARELHO_HORA) return json({ ok: false, motivo: "bloqueado" }, 200, origem);
      const falha = async (motivo: string) => { await supabase.from("checkin_tentativa").insert({ cpf_hash: cpfHash, aparelho_hash: aparelho, ok: false }); return json({ ok: false, motivo }, 200, origem); };

      let r: Record<string, unknown> | null;
      try { r = await api.pacientePorCpf(cpf); } catch (e) {
        if (e instanceof KlingoErro && e.tipo === "paciente_nao_identificado") return await falha("nao_encontrado");
        return json({ ok: false, motivo: "erro" }, 200, origem);
      }
      const s = resumoPaciente(r);
      if (!s.id) return await falha("nao_encontrado");
      if (s.nascimento !== nasc) return await falha("divergente");
      if (!/^P\d+$/.test(s.id)) return await falha("pre_cadastro");
      let sessaoKlingo: { token: string; user: Record<string, unknown> };
      try { sessaoKlingo = await api.login(s.id); } catch { return json({ ok: false, motivo: "erro" }, 200, origem); }
      const nascUser = dataIso(sessaoKlingo.user?.dt_nasc);
      if (nascUser && nascUser !== nasc) return await falha("divergente");   // a sessão abriu OUTRO paciente: nunca usar
      const token = tokenNovo();
      const { error } = await supabase.from("checkin_sessao").insert({ token_hash: await sha256(token), cpf_hash: cpfHash, klingo_id: s.id, klingo_token: sessaoKlingo.token, nascimento: nasc, expira_em: new Date(Date.now() + SESSAO_MIN * 60_000).toISOString() });
      if (error) return json({ ok: false, motivo: "erro" }, 200, origem);
      await supabase.from("checkin_tentativa").insert({ cpf_hash: cpfHash, aparelho_hash: aparelho, ok: true });
      return json({ ok: true, sessao: token }, 200, origem);
    }

    // ---------- daqui em diante precisa de sessão válida ----------
    const tokenSessao = String(c.sessao ?? "");
    if (!/^[0-9a-f]{64}$/.test(tokenSessao)) return json({ ok: false, motivo: "sessao" }, 401, origem);
    const tokenHash = await sha256(tokenSessao);
    const { data: sess } = await supabase.from("checkin_sessao").select("cpf_hash, klingo_token, nascimento, expira_em").eq("token_hash", tokenHash).gt("expira_em", new Date().toISOString()).maybeSingle();
    if (!sess) return json({ ok: false, motivo: "sessao" }, 401, origem);
    await supabase.from("checkin_sessao").update({ expira_em: new Date(Date.now() + SESSAO_MIN * 60_000).toISOString() }).eq("token_hash", tokenHash);
    const cpfHash: string = sess.cpf_hash, bearer: string = sess.klingo_token;
    const hoje = hojeBahia();

    if (acao === "encerrar") { await supabase.from("checkin_sessao").delete().eq("token_hash", tokenHash); return json({ ok: true }, 200, origem); }

    if (acao === "marcacoes") {
      const m = marcacoesDeHoje(await api.vouchers(bearer), hoje).map(({ procedimentoId: _p, ...tela }) => tela);
      return json({ ok: true, marcacoes: m }, 200, origem);
    }

    // o cadastro lido precisa ser do MESMO paciente que se identificou (confere o hash do CPF e o nascimento)
    const lerCadastro = async () => {
      const cad = mapearCadastro(await api.paciente(bearer));
      if ((cad.pessoais.cpf && (await hash(cad.pessoais.cpf)) !== cpfHash) || (cad.pessoais.nascimento && cad.pessoais.nascimento !== sess.nascimento)) throw new Error("outro_paciente");
      return cad;
    };

    if (acao === "cadastro") {
      const cad = await lerCadastro();
      const { data: ficha } = await supabase.from("checkin_ficha").select("*").eq("cpf_hash", cpfHash).maybeSingle();
      return json({ ok: true, cadastro: juntarFicha(cad, ficha) }, 200, origem);
    }

    if (acao === "documentos") {
      if (cfg.checkin_pede_documentos !== "sim") return json({ ok: true, itens: [] }, 200, origem);
      const ids = numeros(c.marcacoes);
      const [cad, vouchers, { data: regras }] = await Promise.all([lerCadastro(), api.vouchers(bearer), supabase.from("checkin_regra_documento").select("tipo, rotulo, ajuda, por_marcacao, quando, ordem, ativo").eq("ativo", true)]);
      let guias: Array<Record<string, unknown>> = [];
      try { guias = await api.autorizacoes(bearer); } catch { /* sem a lista, a guia é pedida ao paciente */ }
      const marcs = marcacoesDeHoje(vouchers, hoje).filter((m) => ids.includes(m.id));
      const comConvenio = !!cad.convenio.operadora && !/PARTICULAR/i.test(cad.convenio.operadora) && cad._planoId !== 1;
      return json({ ok: true, itens: documentosExigidos(regras ?? [], { comConvenio, idade: idadeEm(cad.pessoais.nascimento, hoje) }, marcs, guias, hoje) }, 200, origem);
    }

    if (acao === "enviar_documento") {
      if (cfg.checkin_pede_documentos !== "sim") return json({ ok: false, motivo: "erro" }, 200, origem);
      const chave = lerChaveDocumento(c.chave);
      if (!chave) return json({ ok: false, motivo: "erro" }, 200, origem);
      const arq = validarArquivo(c.mime, c.base64);
      if (!arq.ok) return json({ ok: false, motivo: arq.motivo }, 200, origem);
      if (chave.marcacao && !marcacoesDeHoje(await api.vouchers(bearer), hoje).some((m) => String(m.id) === chave.marcacao)) return json({ ok: false, motivo: "erro" }, 200, origem);
      const { count } = await supabase.from("checkin_documento").select("id", { count: "exact", head: true }).eq("cpf_hash", cpfHash);
      if ((count ?? 0) >= MAX_DOCUMENTOS) return json({ ok: false, motivo: "erro" }, 200, origem);
      const nome = String(c.nome ?? "").replace(/[\u0000-\u001f<>"\\/]/g, "").trim().slice(0, 120) || "arquivo";
      const dias = Math.min(Math.max(Number(cfg.checkin_documento_dias) || 30, 1), 365);
      await apagarDocumento(supabase, cpfHash, chave.tipo, chave.marcacao);
      const { error } = await supabase.from("checkin_documento").insert({
        cpf_hash: cpfHash, marcacao_id: chave.marcacao, tipo: chave.tipo, situacao: "recebido", nome, mime: arq.mime, tamanho: arq.bytes.length,
        dados: "\\x" + hex(arq.bytes), apagar_em: new Date(Date.now() + dias * 86400_000).toISOString(),
      });
      return json({ ok: !error, ...(error ? { motivo: "erro" } : {}) }, 200, origem);
    }

    if (acao === "confirmar") {
      const alteracoes = limparLista(c.alteracoes, CAMPOS_KLINGO), programa = limparLista(c.programa, CAMPOS_PROGRAMA), naoTem = limparNaoTem(c.nao_tem);
      const sus = programa["pessoais.cartao_sus"];
      if (sus !== undefined && sus !== "" && !/^\d{15}$/.test(sus)) return json({ ok: false, motivo: "dados" }, 200, origem);
      const programaMudou = Object.keys(programa).length > 0;
      // nada some em silêncio: se o programa precisa guardar e a chave está desligada, não confirma
      if ((programaMudou || naoTem.length) && cfg.checkin_guarda_ficha !== "sim") return json({ ok: false, motivo: "ficha_desligada" }, 200, origem);

      // 1) ficha do programa (só os campos que o Klingo não tem + os "não tenho")
      const salvos: string[] = [];
      if (cfg.checkin_guarda_ficha === "sim") {
        const linha: Record<string, unknown> = { cpf_hash: cpfHash, nao_tem: naoTem, confirmado_em: new Date().toISOString(), atualizado_em: new Date().toISOString() };
        for (const [k, v] of Object.entries(programa)) linha[k.split(".")[1]] = v === "" ? null : v;
        const { error } = await supabase.from("checkin_ficha").upsert(linha, { onConflict: "cpf_hash" });
        if (error) return json({ ok: false, motivo: "erro" }, 200, origem);
        salvos.push(...Object.keys(programa).filter((k) => FICHA_CAMPOS.includes(k.split(".")[1] as never)));
      }

      // 2) o que o Klingo tem: NESTA VERSÃO não grava. Vira pendência (aprovação da recepção); o valor fica só até a recepção resolver.
      const pendentes = Object.keys(alteracoes);
      if (pendentes.length) {
        await supabase.from("checkin_pendencia").delete().eq("cpf_hash", cpfHash).is("resolvido_em", null).in("campo", pendentes);
        const { error } = await supabase.from("checkin_pendencia").insert(pendentes.map((campo) => ({ cpf_hash: cpfHash, campo, valor: alteracoes[campo], motivo: "aguardando_aprovacao" })));
        if (error) return json({ ok: false, motivo: "erro" }, 200, origem);
      }

      // 3) documentos que o paciente vai levar à recepção
      const levar = (Array.isArray(c.documentos_recepcao) ? c.documentos_recepcao : []).map(lerChaveDocumento).filter((x): x is { tipo: string; marcacao: string | null } => !!x).slice(0, 10);
      if (cfg.checkin_pede_documentos === "sim") {
        for (const d of levar) {
          await apagarDocumento(supabase, cpfHash, d.tipo, d.marcacao);
          await supabase.from("checkin_documento").insert({ cpf_hash: cpfHash, marcacao_id: d.marcacao, tipo: d.tipo, situacao: "levo_recepcao" });
        }
      }

      // 4) chegada: NESTA VERSÃO a recepção registra (POST /checkin só entra na Fase 4, depois do teste real autorizado)
      const marcacoes = numeros(c.marcacoes);
      const { count: enviados } = await supabase.from("checkin_documento").select("id", { count: "exact", head: true }).eq("cpf_hash", cpfHash).eq("situacao", "recebido");
      await supabase.from("checkin_evento").insert({ cpf_hash: cpfHash, campos_klingo: pendentes, campos_programa: Object.keys(programa), documentos: enviados ?? 0, marcacoes: marcacoes.length });
      await supabase.from("checkin_sessao").delete().eq("token_hash", tokenHash);
      return json({ ok: true, gravados: [], pendentes, salvos, checkin: marcacoes.map((id) => ({ id, ok: false, motivo: "desligado" })) }, 200, origem);
    }

    return json({ ok: false, motivo: "acao" }, 400, origem);
  } catch {
    return json({ ok: false, motivo: "erro" }, 500, origem);   // nunca devolve nem registra o erro (pode ter dado de paciente)
  }
});

async function apagarDocumento(supabase: ReturnType<typeof createClient>, cpfHash: string, tipo: string, marcacao: string | null) {
  const q = supabase.from("checkin_documento").delete().eq("cpf_hash", cpfHash).eq("tipo", tipo);
  await (marcacao === null ? q.is("marcacao_id", null) : q.eq("marcacao_id", marcacao));
}
