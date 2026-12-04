# Banco e Edge Functions do Checkin

**Nada aplicado ainda.** O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

Quando a Fase 2 começar, cada mudança entra aqui como arquivo novo (`checkin-parteN-*.sql`, `functions/checkin-klingo/`), com fluxograma, versão e rollback no cabeçalho, e só é aplicada com o OK do dono. Desenho previsto em `docs/PLANO.md` §3.

## Fase 2 (escrita em 04/12/2026, **não aplicada**)
- `checkin-parte1-sessao.sql`: tabelas `checkin_sessao`, `checkin_tentativa`, `checkin_evento` e chaves `checkin_ligado` / `checkin_grava_klingo` / `checkin_faz_checkin` (tudo `nao`). Rollback no cabeçalho.
- `functions/checkin-klingo/`: identifica (CPF + nascimento), lê marcações de hoje e cadastro. **Não grava no Klingo e não faz check-in** (isso é Fase 3/4, depende da Fase 0).
- Para ligar: aplicar o SQL, publicar a função (secret `KLINGO_APP_TOKEN`), `checkin_ligado = teste`, preencher `anon` e trocar `modo` para `real` em `js/config.js`.
