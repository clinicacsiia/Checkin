# Banco e Edge Functions do Checkin

**Nada aplicado ainda.** O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

Quando a Fase 2 começar, cada mudança entra aqui como arquivo novo (`checkin-parteN-*.sql`, `functions/checkin-klingo/`), com fluxograma, versão e rollback no cabeçalho, e só é aplicada com o OK do dono. Desenho previsto em `docs/PLANO.md` §3.

**Filas (v1.1):** o contrato `entrarSemMarcacao`, `verFila` e `chamar` (cabeçalho de `js/integracao-simulada.js`) vira funções `checkin_*` sobre a `fila_chegada` que já existe no webchat. Antes de escrever o SQL: ler `fila_chegada` em `webchat/supabase/producao/` e decidir se ganha as colunas `tipo` (`com_marcacao`/`sem_marcacao`), `senha`, `whatsapp` e `motivo` ou se vira tabela irmã. Nada disso foi aplicado.
