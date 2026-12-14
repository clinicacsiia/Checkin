/*
 * Configuração do Checkin (sem segredo: este arquivo é público).
 * Versão 1.0 — 14/12/2026 / Mudança: primeira versão (escolha entre integração simulada e real).
 *
 * modo: 'simulada' (dados fictícios, sem rede) | 'real' (Edge Function checkin-klingo no Supabase do webchat).
 * ambiente: 'teste' mantém a faixa laranja "AMBIENTE DE TESTE" mesmo com a integração real (use enquanto checkin_ligado = teste).
 * Só trocar para 'real' DEPOIS de o dono aplicar os SQL de supabase/ e publicar a função (docs/pendencias-do-dono.md).
 */
window.CSI_CHECKIN_CONFIG = {
  modo: 'simulada',
  ambiente: 'teste',
  url: 'https://nrvuynjwcgwpjdptkiay.supabase.co/functions/v1/checkin-klingo',
};
