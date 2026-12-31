-- Checkin CSI — parte 6: o bucket privado checkin-docs passa a aceitar PDF (pedido médico digital assinado).
-- Projeto Supabase: nrvuynjwcgwpjdptkiay. Pré-requisito: parte 4.
-- NÃO APLICADA NA PRODUÇÃO. Só o dono manda aplicar, ANTES de publicar a checkin-klingo e a tela que enviam PDF.
--
-- FLUXOGRAMA: tela (PDF sem alteração) -> Edge Function checkin-klingo (confere %PDF e tamanho) -> bucket checkin-docs/<id>/pedido-N.pdf -> painel (link de 5 min)
--
-- Versão 1.0 — 31/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK:
--   update storage.buckets set allowed_mime_types = array['image/jpeg'] where id = 'checkin-docs';

update storage.buckets set allowed_mime_types = array['image/jpeg', 'application/pdf'] where id = 'checkin-docs';
