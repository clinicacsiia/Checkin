// Fichas para a recepção: "Não sou paciente" (acao ficha) e fotos de quem já é paciente (acao documentos). Sem Deno: banco e Storage entram por parâmetro.
// FLUXOGRAMA: entrada (dados + fotos JPEG em base64) -> validação (formato, tamanho, assinatura de JPEG; limites no BANCO) -> lógica
//   (cria a ficha, sobe as fotos no bucket privado, entra na fila; falhou o envio = descarta a ficha; apaga o que venceu) -> saída {ok, fila?}. Nada de dado de paciente em log ou erro.
// Versão 1.1 — 28/12/2026 / Mudança: foto do documento principal (obrigatória em "não sou paciente").
// Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
import { dataIso } from "./klingo-api.ts";
import { type Contato, type Deps, entrarNaFila, type Fila, lerContato, type Resp } from "./checkin.ts";

export type Fotos = { subir(caminho: string, bytes: Uint8Array): Promise<boolean>; apagar(caminhos: string[]): Promise<boolean> };

export const MAX_FOTO = 1_500_000;
const LIMITE = { documento: 2, pedido: 3, carteirinha: 2 } as const;
type Foto = { nome: string; bytes: Uint8Array };

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim());
const dig = (v: unknown) => txt(v).replace(/\D/g, "");
const obj = (v: unknown) => (typeof v === "object" && v && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** null = alguma foto inválida ou fotos demais. Só JPEG de verdade (a tela converte antes de enviar). */
export function lerFotos(v: unknown): Foto[] | null {
  const o = obj(v), out: Foto[] = [];
  for (const [tipo, max] of Object.entries(LIMITE)) {
    const lista = o[tipo] ?? [];
    if (!Array.isArray(lista) || lista.length > max) return null;
    for (const [i, b64] of lista.entries()) {
      if (typeof b64 !== "string" || b64.length > MAX_FOTO * 1.4) return null;
      let bin: string;
      try { bin = atob(b64); } catch { return null; }
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      if (bytes.length < 100 || bytes.length > MAX_FOTO || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
      out.push({ nome: `${tipo}-${i + 1}.jpg`, bytes });
    }
  }
  return out;
}

/** Ficha de quem NÃO é paciente: tudo o que a recepção precisa para cadastrar no Klingo. null = inválida. */
export function lerDados(v: unknown): Record<string, string> | null {
  const o = obj(v), ct = lerContato(o);
  const nome = txt(o.nome).toUpperCase(), cpf = dig(o.cpf), nascimento = dataIso(txt(o.nascimento)), assunto = txt(o.assunto);
  if (!ct || nome.length < 3 || nome.length > 120 || nome.split(" ").filter((x) => x.length > 1).length < 2) return null;
  if (cpf.length !== 11 || !nascimento || !["exame", "marcar", "resultado", "outro"].includes(assunto)) return null;
  const c = (k: string, max: number) => txt(o[k]).slice(0, max).toUpperCase();
  const sexo = c("sexo", 1);
  return {
    nome, cpf, nascimento, assunto, ...ct,
    sexo: sexo === "M" || sexo === "F" ? sexo : "", mae: c("mae", 120), cep: dig(o.cep).slice(0, 8), endereco: c("endereco", 120), numero: c("numero", 10),
    complemento: c("complemento", 60), bairro: c("bairro", 60), cidade: c("cidade", 60), uf: c("uf", 2),
    convenio: c("convenio", 60), matricula: c("matricula", 30), validade: c("validade", 10),
  };
}

const ok = (corpo: Record<string, unknown> = {}): Resp => ({ status: 200, corpo: { ok: true, ...corpo } });
const falha = (motivo: string, status = 200): Resp => ({ status, corpo: { ok: false, motivo } });

async function limparVencidas(d: Deps, f: Fotos) {
  try {
    const { data } = await d.rpc("checkin_ficha_vencidas", {});
    const lista = (Array.isArray(data) ? data : []).map(obj);
    if (!lista.length) return;
    const arquivos = lista.flatMap((x) => (Array.isArray(x.arquivos) ? x.arquivos.map(String) : []));
    if (!arquivos.length || await f.apagar(arquivos)) await d.rpc("checkin_ficha_apagar", { p_ids: lista.map((x) => x.id) });
  } catch { /* a limpeza fica para o próximo envio */ }
}

/** Cria a ficha e sobe as fotos (tudo ou nada). `depois` roda só com as fotos salvas (entrada na fila). */
export async function gravarFicha(d: Deps, f: Fotos, tipo: "nao_paciente" | "paciente", dados: Record<string, unknown>, fotos: Foto[], depois: () => Promise<Fila | null>): Promise<Resp> {
  await limparVencidas(d, f);
  const { data } = await d.rpc("checkin_ficha_criar", { p_tipo: tipo, p_dados: dados });
  const r = obj(data);
  if (r.ok !== true) return falha(r.motivo === "desligado" ? "desligado" : r.motivo === "limite" ? "bloqueado" : r.motivo === "formato" ? "formato" : "erro");
  const id = String(r.id), feitos: string[] = [];
  try {
    for (const foto of fotos) {
      const caminho = `${id}/${foto.nome}`;
      if (!await f.subir(caminho, foto.bytes)) throw new Error("foto");
      feitos.push(caminho);
    }
    const fila = await depois().catch(() => null);
    const a = await d.rpc("checkin_ficha_anexar", { p_id: id, p_arquivos: feitos, p_senha: fila?.senha ?? null });
    if (a.error || obj(a.data).ok !== true) throw new Error("anexar");
    return ok({ fila });
  } catch {
    if (feitos.length) await f.apagar(feitos).catch(() => false);
    await d.rpc("checkin_ficha_descartar", { p_id: id });
    return falha("erro");
  }
}

export async function fichaNaoPaciente(c: Record<string, unknown>, d: Deps, f: Fotos): Promise<Resp> {
  const dados = lerDados(c.dados), fotos = lerFotos(c.fotos);
  if (!dados || !fotos?.some((x) => x.nome.startsWith("documento-"))) return falha("formato", 400);   // cadastro novo exige o documento
  const op = obj((await d.rpc("checkin_opcoes", {})).data);
  if (op.ficha !== "sim") return falha("desligado");
  const contato: Contato = { celular: dados.celular, telefone: dados.telefone, email: dados.email, whatsapp: dados.whatsapp };
  return await gravarFicha(d, f, "nao_paciente", dados, fotos, async () => op.fila === "sim" ? (await entrarNaFila(d, "sem_marcacao", dados.nome, contato, dados.assunto, "")).fila ?? null : null);
}
