# Banco e Edge Functions do Checkin

**Nada aplicado ainda.** Há um **rascunho** pronto para revisão: `checkin-parte1-ficha-e-documentos.sql` (ficha dos campos que o Klingo não tem, pendências para a recepção, regras e arquivos de documentos; tudo com RLS sem policy e desligado por padrão). Só vai para a produção com o OK do dono.

**Fase 2 (leitura real), código pronto e testado com dados inventados, não publicado:**
- `checkin-parte2-sessao.sql`: sessão curta (15 min), trava de tentativas (5 por CPF e 20 por aparelho por hora), lista de CPFs de teste e registro de eventos. Aplicar **depois** da parte 1.
- `functions/checkin-klingo/`: a Edge Function que o navegador chama. `index.ts` (ações), `mapa.ts` (regras sem rede), `mapa.test.ts` (12 testes: `node --experimental-strip-types --test mapa.test.ts`) e `klingo-api.ts` (cópia da v1.6 do webchat + 2 métodos de **leitura**). **Não escreve no Klingo.**
- Publicar com `verify_jwt` desligado, como a `app-laudos`. Segredo: o `KLINGO_APP_TOKEN` já existente. O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

Quando a Fase 2 começar, cada mudança entra aqui como arquivo novo (`checkin-parteN-*.sql`, `functions/checkin-klingo/`), com fluxograma, versão e rollback no cabeçalho, e só é aplicada com o OK do dono. Desenho previsto em `docs/PLANO.md` §3.
