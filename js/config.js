/*
 * Configuração pública do Checkin (nada aqui é segredo). Versão 1.0 — 04/12/2026.
 * modo: 'simulada' (dados fictícios, faixa "AMBIENTE DE TESTE") ou 'real' (Edge Function checkin-klingo).
 * Para DESATIVAR o modo teste: depois que o dono aprovar e a função estiver no ar, trocar modo para 'real' e preencher url e anon.
 * anon = chave pública (publishable) do projeto nrvuynjwcgwpjdptkiay; pegar em https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/settings/api-keys
 */
window.CSI_CHECKIN_CONFIG = {
  modo: 'simulada',
  url: 'https://nrvuynjwcgwpjdptkiay.supabase.co',
  anon: '',
};
