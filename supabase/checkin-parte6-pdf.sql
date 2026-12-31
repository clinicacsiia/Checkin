-- Checkin CSI — parte 6: o bucket privado checkin-docs passa a aceitar PDF (pedido médico digital assinado).
-- Projeto Supabase: nrvuynjwcgwpjdptkiay. Pré-requisito: parte 4.
-- APLICADA NA PRODUÇÃO em 31/12/2026 (migração checkin_parte6_pdf, com OK do dono).
--
-- FLUXOGRAMA: tela (PDF sem alteração) -> Edge Function checkin-klingo (confere %PDF e tamanho) -> bucket checkin-docs/<id>/pedido-N.pdf -> painel (link de 5 min)
--
-- Versão 1.0 — 31/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK:
--   update storage.buckets set allowed_mime_types = array['image/jpeg'] where id = 'checkin-docs';

update storage.buckets set allowed_mime_types = array['image/jpeg', 'application/pdf'] where id = 'checkin-docs';
