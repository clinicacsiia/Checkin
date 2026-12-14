/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (só repassa; a conferência de verdade é do servidor)
 *   -> lógica (POST JSON na Edge Function checkin-klingo; nenhuma regra de negócio aqui) -> saída (as mesmas respostas de js/integracao-simulada.js).
 * Versão 1.0 — 14/12/2026 / Mudança: primeira versão (Fase 2: leitura real do Klingo; não grava no Klingo).
 *
 * Só entra no lugar da simulada quando js/config.js tem modo 'real'. O contrato é o descrito no cabeçalho de js/integracao-simulada.js.
 * O navegador NUNCA fala com o Klingo nem guarda o token dele: guarda só o código da sessão, na memória da página (nem localStorage).
 * Nada de dado de paciente em console.log.
 */
(function () {
  'use strict';
  const CFG = window.CSI_CHECKIN_CONFIG || {};
  if (CFG.modo !== 'real') return;

  async function chamar(corpo) {
    const res = await fetch(CFG.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), cache: 'no-store' });
    const dados = await res.json().catch(() => ({}));
    if (res.status === 401 || dados.motivo === 'sessao') throw new Error('sessao');
    return { status: res.status, dados };
  }
  const exigeOk = (r) => { if (!r.dados.ok) throw new Error(r.dados.motivo || 'erro'); return r.dados; };

  const paraBase64 = (arquivo) => new Promise((resolve, reject) => {
    const l = new FileReader();
    l.onload = () => resolve(String(l.result).replace(/^data:[^,]*,/, ''));
    l.onerror = () => reject(new Error('leitura'));
    l.readAsDataURL(arquivo);
  });

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'real',
    ambiente: CFG.ambiente,
    dica: '',

    async identificar({ cpf, nascimento }) {
      try {
        const { dados } = await chamar({ acao: 'identificar', cpf, nascimento });
        return dados.ok ? { ok: true, sessao: dados.sessao } : { ok: false, motivo: dados.motivo || 'erro' };
      } catch (e) { return { ok: false, motivo: 'erro' }; }
    },
    async marcacoesDeHoje(sessao) { return exigeOk(await chamar({ acao: 'marcacoes', sessao })).marcacoes; },
    async lerCadastro(sessao) { return exigeOk(await chamar({ acao: 'cadastro', sessao })).cadastro; },
    async documentosExigidos(sessao, marcacoes) { return exigeOk(await chamar({ acao: 'documentos', sessao, marcacoes })).itens; },
    async enviarDocumento(sessao, chave, arquivo) {
      try {
        const { dados } = await chamar({ acao: 'enviar_documento', sessao, chave, nome: arquivo.name, mime: arquivo.type, base64: await paraBase64(arquivo) });
        return dados.ok ? { ok: true } : { ok: false, motivo: dados.motivo || 'erro' };
      } catch (e) { if (e && e.message === 'sessao') throw e; return { ok: false, motivo: 'erro' }; }
    },
    async confirmar(sessao, corpo) { return exigeOk(await chamar({ acao: 'confirmar', sessao, ...corpo })); },
    async encerrar(sessao) { try { await chamar({ acao: 'encerrar', sessao }); } catch (e) { /* a sessão vence sozinha em 15 minutos */ } },
  };
})();
