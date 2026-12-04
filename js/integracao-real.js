/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (nenhuma: quem valida é a Edge Function) -> lógica (POST na Edge Function checkin-klingo; o navegador
 *   NUNCA fala com o Klingo nem guarda o token dele) -> saída (as mesmas respostas de js/integracao-simulada.js; ver o contrato lá).
 * Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2: LEITURA real; confirmar() não grava nada no Klingo e manda a pessoa à recepção).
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
  const exigir = (j) => { if (!j.ok) throw new Error(j.motivo || 'erro'); return j; };

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'leitura',

    async identificar({ cpf, nascimento }) {
      try {
        const j = await chamar({ acao: 'identificar', cpf, nascimento });
        if (j.ok) return { ok: true, sessao: j.sessao };
        const motivo = ['nao_encontrado', 'pre_cadastro', 'bloqueado', 'desligado', 'erro'].includes(j.motivo) ? j.motivo : 'erro';
        return { ok: false, motivo };
      } catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    async marcacoesDeHoje(sessao) { return exigir(await chamar({ acao: 'marcacoes', sessao })).marcacoes; },
    async lerCadastro(sessao) { return exigir(await chamar({ acao: 'cadastro', sessao })).cadastro; },
    async confirmar(sessao, { alteracoes, marcacoes }) {
      const j = exigir(await chamar({ acao: 'confirmar', sessao, alteracoes, marcacoes }));
      return { ok: true, gravados: j.gravados, pendentes: j.pendentes, checkin: j.checkin };
    },
  };
})();
