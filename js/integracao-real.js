/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (formato já conferido na tela) -> lógica (POST na Edge Function checkin-klingo; sem token do Klingo no navegador)
 *   -> saída (os MESMOS formatos de js/integracao-simulada.js)
 * Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2: leitura real; nada é gravado no Klingo).
 * Configure window.CSI_CHECKIN_CONFIG = {url, anon} em js/config.js (chave pública anon do Supabase; NÃO é segredo).
 */
(function () {
  'use strict';
  const cfg = window.CSI_CHECKIN_CONFIG || {};
  async function chamar(corpo) {
    const r = await fetch(`${cfg.url}/functions/v1/checkin-klingo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anon, Authorization: `Bearer ${cfg.anon}` }, body: JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && j.motivo === 'sessao') throw new Error('sessao');
    return j;
  }
  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'real',
    async identificar({ cpf, nascimento }) {
      try { const j = await chamar({ acao: 'identificar', cpf, nascimento }); return j.ok ? { ok: true, sessao: j.sessao } : { ok: false, motivo: j.motivo || 'erro' }; }
      catch { return { ok: false, motivo: 'erro' }; }
    },
    async marcacoesDeHoje(sessao) { const j = await chamar({ acao: 'marcacoes', sessao }); if (!j.ok) throw new Error('erro'); return j.marcacoes; },
    async lerCadastro(sessao) { const j = await chamar({ acao: 'cadastro', sessao }); if (!j.ok) throw new Error('erro'); return j.cadastro; },
    async confirmar(sessao, { alteracoes, marcacoes }) {
      const j = await chamar({ acao: 'confirmar', sessao, alteracoes, marcacoes }); if (!j.ok) throw new Error('erro');
      return { ok: true, gravados: j.gravados, pendentes: j.pendentes, checkin: j.checkin };
    },
  };
})();
