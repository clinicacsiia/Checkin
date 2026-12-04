# Banco e Edge Functions do Checkin

**Nada aplicado na produção ainda.** O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

| Arquivo | O que é | Estado |
|---|---|---|
| `checkin-parte1-leitura.sql` | Fase 2, parte 1: sessão de 15 min, limite de tentativas, eventos sem valores, chaves `checkin_*` (tudo desligado) | escrito e testado em banco local; **não aplicado** |
| `functions/checkin-klingo/` | Fase 2, parte 2: Edge Function (identifica, lê `GET /paciente`) | **a fazer** |

Cada mudança traz fluxograma, versão e rollback no cabeçalho. Desenho em `docs/PLANO.md` §3. Teste em `testes/banco/`.
