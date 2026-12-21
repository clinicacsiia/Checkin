# O que depende do dono

Atualizado em 21/12/2026.

> Conferência de 06/12/2026: a parte 2 do banco e a função v2 **já estão aplicadas**, e as chaves `checkin_*` já estão ligadas para todos (ver `supabase/LEIAME.md`). Os itens A e B abaixo estão cumpridos; o que continua aberto é provar na prática (itens 2 e 3), o botão do painel (D) e o cron de limpeza (8).

## Rodada de 21/12/2026: duas filas (com marcação e sem marcação) — código pronto, NADA aplicado
Tela, Edge Function v3 e `supabase/checkin-parte3-fila.sql` testados sem rede (tela no navegador, 44 verificações da função, 33 do banco em Postgres 16 local). **Nada foi aplicado e a chave `checkin_fila` nasce em `nao`**: até você mandar, o check-in é o de sempre.

| # | Pendência | Link |
|---|---|---|
| F1 ✅ feito em 21/12/2026 | ~~OK para aplicar~~ `supabase/checkin-parte3-fila.sql` e **publicar** a função v3 (nessa ordem; passos em `supabase/LEIAME.md`). Ele **acrescenta 4 colunas** à `fila_chegada` do "Minha vez" e **troca duas funções** (`fila_posicao`, `checkin_opcoes`). Não liga nada sozinho | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new |
| F2 | Pedir ao desenvolvedor do painel do webchat as **duas colunas** (com e sem marcação) e um "Chamar" por fila, usando `checkin_fila_listar()` e `checkin_fila_chamar_proximo(tipo)` | — |
| F3 | Decidir: **qual fila a recepção chama primeiro**, **prioridade legal** e **por quanto tempo guardar** nome e telefone da fila (`PLANO.md` §5 itens 6 a 8) | — |
| F4 ✅ ligado em 21/12/2026 | Para desligar/ligar: `update public.config set valor = 'sim' where chave = 'checkin_fila';` (desligar: `'nao'`) | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new |

## Já resolvido nesta rodada
- Fase 2 (leitura real) no ar, **desligada**: banco aplicado e Edge Function `checkin-klingo` publicada no projeto https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay (ver `supabase/LEIAME.md`).

## Nova rodada (04/12/2026): filhos, gravação e check-in — código pronto, NADA aplicado
Este branch traz a parte 2 do banco, a Edge Function v2 e a tela. Está tudo testado sem rede (banco em Postgres local, 30 verificações da função, telas no navegador), **mas não foi aplicado na produção**.

| # | Pendência | Link |
|---|---|---|
| A | **OK para aplicar** `supabase/checkin-parte2-filhos-gravacao.sql` e **publicar** a função v2 (nessa ordem). Não liga nada sozinho | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new |
| B | Depois, ligar por etapas (a a e em `supabase/LEIAME.md`), uma de cada vez | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/editor |
| C | ~~Responder: **a regra 5 do `CLAUDE.md`** mandava usar `klingo_operacao`; usei uma tabela própria (`checkin_operacao`) porque a do chat exige `conversa_id` e é varrida pela rotina `klingo_operacao_vigiar`. Ok? **Resolvido em 06/12/2026:** mantida `checkin_operacao`; regra 5 do `CLAUDE.md` ajustada. | — |
| D | Pedir ao desenvolvedor do painel do webchat um botão para `checkin_pendencias_abertas()` / `checkin_pendencia_resolver()` | — |

## O que só o dono pode fazer
| # | Pendência | Por que trava | Link |
|---|---|---|---|
| 1 | **Ligar o modo de teste** com o CPF de um paciente que autorize: 2 linhas de SQL em `supabase/LEIAME.md` ("Como ligar"). Depois abrir a página com `?modo=real` | É a única forma de ver um paciente real na tela. Não coloquei CPF real em lugar nenhum | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new |
| 2 | Conferir na tela real se **convênio, matrícula e validade** aparecem certos | O formato de `GET /paciente` nesses campos nunca foi visto (`campos-cadastro.md`); o mapeamento usa `convenio.matricula` e `convenio.validade` | — |
| 3 | **Fase 0:** um paciente de teste que autorize e **uma marcação de hoje**, com a recepção avisada | Sem isso não se prova o `PUT /paciente` campo a campo nem o primeiro `POST /checkin`; gravação e check-in (Fases 3 e 4) não foram feitos | — |
| 4 | Decidir: **celular do paciente (QR) ou tablet da recepção** | Muda a tela inicial e a segurança | `PLANO.md` §5 |
| 5 | Decidir: gravar no Klingo **direto ou com aprovação** da recepção | Fase 3 | `PLANO.md` §5 |
| 6 | Ligar o GitHub Pages deste repositório (Settings > Pages > branch `main`, pasta `/`) | Para abrir no celular. A função só aceita a origem `https://clinicacsiia.github.io` | https://github.com/clinicacsiia/Checkin/settings/pages |
| 7 | Perguntar ao suporte do Klingo se há rota para **Cartão SUS, órgão expedidor e nome social** | Hoje esses campos ficam só com a recepção | — |
| 8 | ~~Agendar `checkin_limpar()` no cron~~ **Feito em 06/12/2026:** job `checkin-limpar`, todo dia às 07:37 UTC (apaga sessões e tentativas com mais de 1 dia). Desligar: `select cron.unschedule('checkin-limpar');` | — | — |
