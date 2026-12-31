/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (nenhuma: quem valida é a Edge Function) -> lógica (POST na Edge Function checkin-klingo; o navegador
 *   NUNCA fala com o Klingo nem guarda o token dele) -> saída (respostas {ok, ...} descritas em cada função abaixo).
 * Versão 5.2 — 31/12/2026 / Mudança: procurarCep (rua, cidade e UF no ViaCEP) para quem não sabe o CEP.
 * Versão 5.1 — 31/12/2026 / Mudança: buscarCep (ViaCEP), a única chamada fora da Edge Function.
 * Versão 5.0 — 28/12/2026 / Mudança: acharFicha e completarFicha (quem já enviou não preenche de novo).
 * Versão 4.0 — 28/12/2026 / Mudança: enviarFicha ("não sou paciente") e enviarDocumentos (fotos).
 * Versão 3.0 — 21/12/2026 / Mudança: duas filas (estado().fila, entrarSemMarcacao, confirmar com contato e fila).
 * Versão 2.0 — 04/12/2026 / Mudança: filhos (filhos, escolher), estado() do servidor e confirmar() com gravação e check-in reais (o servidor decide pelas chaves checkin_*).
 * Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2: LEITURA real).
 *
 * A chave abaixo é a chave PÚBLICA (publishable) do Supabase, a mesma das páginas do webchat; ela não dá acesso a nada sozinha.
 * O paciente só recebe um token de sessão de 15 minutos; o cadastro vive só na memória da tela.
 */
(function () {
  'use strict';
  const FN = 'https://nrvuynjwcgwpjdptkiay.supabase.co/functions/v1/checkin-klingo';
  const CHAVE_PUB = 'sb_publishable_e2GK1YGEj06STa_ESCevow_nvtATB-y';

  async function chamar(corpo) {
    let r;
    try {
      r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CHAVE_PUB, Authorization: 'Bearer ' + CHAVE_PUB }, body: JSON.stringify(corpo) });
    } catch (e) { throw new Error('rede'); }
    const j = await r.json().catch(() => null);
    if (!j) throw new Error('resposta');
    return j;
  }
  const converteFila = (f) => (f && typeof f === 'object' ? { tipo: f.tipo === 'com_marcacao' ? 'com_marcacao' : 'sem_marcacao', senha: f.senha, posicao: f.posicao, aFrente: f.a_frente } : null);
  const exigir = (j) => { if (!j.ok) throw new Error(j.motivo || 'erro'); return j; };

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'real',

    /** O que está ligado no servidor: {modo: nao|teste|sim, grava: nao|direto, faz_checkin: nao|sim, fila: nao|sim}. Falha = tudo desligado. */
    async estado() {
      try { const j = await chamar({ acao: 'estado' }); return j.ok ? { modo: j.modo, grava: j.grava, faz_checkin: j.faz_checkin, fila: j.fila === 'sim' ? 'sim' : 'nao', ficha: j.ficha === 'sim' ? 'sim' : 'nao' } : { modo: 'nao', grava: 'nao', faz_checkin: 'nao', fila: 'nao' }; }
      catch (e) { return { modo: 'nao', grava: 'nao', faz_checkin: 'nao', fila: 'nao' }; }
    },

    async identificar({ cpf, nascimento }) {
      try {
        const j = await chamar({ acao: 'identificar', cpf, nascimento });
        if (j.ok) return { ok: true, sessao: j.sessao };
        const motivo = ['nao_encontrado', 'pre_cadastro', 'bloqueado', 'desligado', 'erro'].includes(j.motivo) ? j.motivo : 'erro';
        return { ok: false, motivo };
      } catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    /** Filhos do responsável identificado: [{id, nome (só o primeiro), nascimento}]. */
    async filhos(sessao) { return exigir(await chamar({ acao: 'filhos', sessao })).filhos; },
    /** Troca quem está em atendimento (filho = id da lista, ou null para o próprio responsável). */
    async escolher(sessao, filho) {
      try { const j = await chamar({ acao: 'escolher', sessao, filho: filho || null }); return j.ok ? { ok: true } : { ok: false, motivo: j.motivo || 'erro' }; }
      catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    async marcacoesDeHoje(sessao) { return exigir(await chamar({ acao: 'marcacoes', sessao })).marcacoes; },
    async lerCadastro(sessao) { return exigir(await chamar({ acao: 'cadastro', sessao })).cadastro; },
    /**
     * contato = {celular, telefone, email, whatsapp} (só dígitos; whatsapp '' = não usa). Com contato e a fila ligada no servidor, quem confirmou entra na fila certa.
     * -> {ok, gravados, pendentes, checkin, checkin_desligado, fila: Fila | null}   Fila = {tipo: 'com_marcacao'|'sem_marcacao', senha, posicao, aFrente}
     *    (fila nula com a fila ligada = não entrou: a tela manda procurar a recepção)
     */
    async confirmar(sessao, { alteracoes, marcacoes, manter, contato }) {
      const j = exigir(await chamar({ acao: 'confirmar', sessao, alteracoes, marcacoes, manter: manter === true, contato }));
      return { ok: true, gravados: j.gravados, pendentes: j.pendentes, checkin: j.checkin, checkin_desligado: j.checkin_desligado === true, fila: converteFila(j.fila) };
    },
    /**
     * "Vim sem marcação": nome completo, assunto (exame | marcar | resultado | outro) e contato. Não identifica no Klingo e não lê nada dele.
     * -> {ok: true, fila: Fila} | {ok: false, motivo: 'desligado' | 'bloqueado' | 'formato' | 'erro'}
     */
    async entrarSemMarcacao({ nome, motivo, contato, fotos }) {
      try { const j = await chamar({ acao: 'fila_entrar', nome, motivo, contato, fotos }); return j.ok ? { ok: true, fila: converteFila(j.fila) } : { ok: false, motivo: ['desligado', 'bloqueado', 'formato'].includes(j.motivo) ? j.motivo : 'erro' }; }
      catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    /** "Não sou paciente": dados completos e fotos (base64 JPEG). -> {ok, fila: Fila | null} | {ok: false, motivo} */
    async enviarFicha({ dados, fotos }) {
      try { const j = await chamar({ acao: 'ficha', dados, fotos }); return j.ok ? { ok: true, fila: converteFila(j.fila) } : { ok: false, motivo: ['desligado', 'bloqueado', 'formato'].includes(j.motivo) ? j.motivo : 'erro' }; }
      catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    /** Já existe ficha aberta deste CPF + nascimento? -> {achou, senha}. Falha = {achou: false}: a pessoa segue no formulário. */
    async acharFicha({ cpf, nascimento }) {
      try { const j = await chamar({ acao: 'ficha_achar', cpf, nascimento }); return j.ok && j.achou ? { achou: true, senha: j.senha || null } : { achou: false }; }
      catch (e) { return { achou: false }; }
    },
    /** Foto nova, celular e/ou e-mail novo na ficha já enviada. -> {ok} | {ok: false, motivo} */
    async completarFicha({ cpf, nascimento, celular, email, fotos }) {
      try { const j = await chamar({ acao: 'ficha_completar', cpf, nascimento, celular, email, fotos }); return j.ok ? { ok: true } : { ok: false, motivo: j.motivo || 'erro' }; }
      catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    /** Endereço pelo CEP no ViaCEP (serviço público). Só o CEP sai do aparelho. -> {endereco, bairro, cidade, uf} | null */
    async buscarCep(cep) {
      const corte = new AbortController(), t = setTimeout(() => corte.abort(), 5000);
      try {
        const j = await (await fetch('https://viacep.com.br/ws/' + cep + '/json/', { signal: corte.signal, referrerPolicy: 'no-referrer' })).json();
        return j.erro ? null : { endereco: j.logradouro, bairro: j.bairro, cidade: j.localidade, uf: j.uf };
      } catch (e) { return null; }
      finally { clearTimeout(t); }
    },
    /** CEP pelo nome da rua (ViaCEP): só rua, cidade e UF saem do aparelho. -> [{cep, endereco, complemento, bairro, cidade, uf}] | null (falhou) */
    async procurarCep({ uf, cidade, rua }) {
      const corte = new AbortController(), t = setTimeout(() => corte.abort(), 8000);
      try {
        const j = await (await fetch(`https://viacep.com.br/ws/${encodeURIComponent(uf)}/${encodeURIComponent(cidade)}/${encodeURIComponent(rua)}/json/`, { signal: corte.signal, referrerPolicy: 'no-referrer' })).json();
        return Array.isArray(j) ? j.map((x) => ({ cep: x.cep, endereco: x.logradouro, complemento: x.complemento, bairro: x.bairro, cidade: x.localidade, uf: x.uf })) : null;
      } catch (e) { return null; }
      finally { clearTimeout(t); }
    },
    /** Fotos de quem já é paciente (antes do confirmar, com a sessão aberta). -> {ok} */
    async enviarDocumentos(sessao, { marcacoes, contato, fotos }) {
      try { const j = await chamar({ acao: 'documentos', sessao, marcacoes, contato, fotos }); return { ok: j.ok === true }; }
      catch (e) { return { ok: false }; }
    },
  };
})();
