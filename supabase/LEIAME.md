# Banco e Edge Functions do Checkin

**Nada aplicado ainda.** Há um **rascunho** pronto para revisão: `checkin-parte1-ficha-e-documentos.sql` (ficha dos campos que o Klingo não tem, pendências para a recepção, regras e arquivos de documentos; tudo com RLS sem policy e desligado por padrão). Só vai para a produção com o OK do dono. O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

Quando a Fase 2 começar, cada mudança entra aqui como arquivo novo (`checkin-parteN-*.sql`, `functions/checkin-klingo/`), com fluxograma, versão e rollback no cabeçalho, e só é aplicada com o OK do dono. Desenho previsto em `docs/PLANO.md` §3.
