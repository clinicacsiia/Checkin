# Banco e Edge Functions do Checkin

O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

| Arquivo | O que é | Estado na produção (conferido em 06/12/2026) |
|---|---|---|
| `checkin-parte1-leitura.sql` | Fase 2: sessão de 15 min, limite de tentativas, eventos sem valores, chaves `checkin_*` | **Aplicado** (migrações `checkin_parte1a_tabelas` e `checkin_parte1b_funcoes`). Tudo **desligado** (`checkin_ligado = nao`) |
| `checkin-parte2-filhos-gravacao.sql` | Fases 3 e 4: filhos do responsável (`app_filho`), sessão do filho, `checkin_operacao` (uma escrita por chave), `checkin_pendencia` (fila da recepção), `checkin_opcoes()`, chave `checkin_campos_gravaveis` | **Aplicado** (migração `checkin_parte2_filhos_gravacao`). Testado em Postgres 16 local (`testes/banco/`) |
| `checkin-parte3-fila.sql` | **Duas filas** (com e sem marcação) sobre a `fila_chegada` do "Minha vez": colunas `tipo`, `whatsapp`, `motivo`, `hora_marcada`; `checkin_fila_entrar` (Edge Function), `checkin_fila_listar` e `checkin_fila_chamar_proximo(tipo)` (equipe); troca `fila_posicao` (conta só a fila do mesmo tipo) e `checkin_opcoes` (acrescenta `fila`) | **NÃO aplicado.** Testado em Postgres 16 local (`testes/banco/`, 33 verificações). Chave `checkin_fila` nasce `nao` |
| `checkin-parte4-fichas.sql` | "Não sou paciente", fotos e painel `/painel`: tabela `checkin_ficha`, bucket privado `checkin-docs`, funções `checkin_ficha_*` e `checkin_painel_*` (login do painel), chave `checkin_ficha` | **Aplicado em 28/12/2026** (migrações `checkin_parte4a` a `4d`); `checkin_ficha = sim`. Funções `checkin-klingo` (v8) e `checkin-painel` (v2: só o módulo "Recepção") publicadas importando o código deste repositório preso a um commit (`index.ts` de uma linha com a URL do GitHub) |
| `checkin-parte5-ficha-de-novo.sql` | Quem já enviou a ficha não preenche de novo: `checkin_ficha_achar` (com limite de tentativas) e `checkin_ficha_completar` | Aplicado em 28/12/2026 (`checkin-klingo` v9) |
| `checkin-parte6-pdf.sql` | O bucket `checkin-docs` aceita PDF (pedido médico assinado) | Aplicado em 31/12/2026 (migração `checkin_parte6_pdf`); `checkin-klingo` v11 (commit `f909fd0`) |
| `functions/checkin-klingo/` | Edge Function. v1 (Fase 2): identifica e lê. **v2 (neste repositório): filhos, `PUT /paciente` com leitura de volta, `POST /checkin`, pendências** | **v2 publicada** (`verify_jwt=false`, só a origem do GitHub Pages) |

Cada mudança traz fluxograma, versão e rollback no cabeçalho. Desenho em `docs/PLANO.md` §3.
Testes: `testes/banco/` (banco local; a parte 3 tem a linha própria no `LEIAME.md` de lá), `node --experimental-strip-types supabase/functions/checkin-klingo/checkin.test.ts` (função) e `npm test` em `testes/` (telas).

## Como ligar "Não sou paciente", as fotos e o painel (só o dono)
1. Aplicar `checkin-parte4-fichas.sql` (idempotente; troca `checkin_opcoes` e cria o bucket privado `checkin-docs`).
2. Publicar `functions/checkin-klingo/` v4 (todos os arquivos, inclusive `ficha.ts`) e `functions/checkin-painel/` (as duas com `verify_jwt=false`).
   Conferir o relatório #15662 antes de usar (só títulos e contagem): POST em `checkin-painel` com o header `x-sync-key` = `config.ia_segredo`. Precisa achar **uma** coluna de CPF e **uma** de nascimento; sem isso ninguém entra.
3. `update public.config set valor = 'sim' where chave = 'checkin_ficha';` (desligar: `'nao'`). Teto por dia: `checkin_ficha_max_dia` (150).
4. Painel: `https://clinicacsiia.github.io/Checkin/painel/`. Login: CPF + nascimento de quem está no relatório #15662 **com o módulo "Recepção"** (5 tentativas por CPF a cada 15 min; sessão de 8 h).

## Como ligar as duas filas (só o dono; ver `docs/PLANO.md` §2.1)
1. Aplicar `checkin-parte3-fila.sql` (SQL Editor ou migração `checkin_parte3_fila`). É idempotente. **Mexe em objetos do webchat:** `alter table fila_chegada add column` (4 colunas, com padrão, sem reescrever dado) e `create or replace` de `fila_posicao` (o corpo antigo está no rollback do cabeçalho). Linhas antigas viram `sem_marcacao` e a posição delas não muda.
2. Publicar `functions/checkin-klingo/` v3 (todos os arquivos, `verify_jwt=false`). Pode ser antes ou depois do passo 1: sem a chave `fila`, a função responde como antes.
3. `update public.config set valor = 'sim' where chave = 'checkin_fila';` abre as duas portas. `'nao'` volta ao check-in de sempre (a tela se ajusta sozinha). `checkin_fila_max_dia` (padrão 300) é o teto de entradas por dia.
4. Recepção: enquanto o painel do webchat não mostra as duas filas, `select public.checkin_fila_listar();` (equipe) lista as duas e `select public.checkin_fila_chamar_proximo('com_marcacao');` chama a próxima daquela fila.

## Como ligar (só o dono)
1. SQL Editor: https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new
   ```sql
   update public.config set valor = '<CPF só com dígitos do paciente de teste>' where chave = 'checkin_cpfs_teste';
   update public.config set valor = 'teste' where chave = 'checkin_ligado';   -- 'sim' abre para todos; 'nao' desliga
   ```
2. Abrir a página com `?modo=real` (ex.: `https://clinicacsiia.github.io/Checkin/?modo=real`).
3. Para desligar: `update public.config set valor = 'nao' where chave = 'checkin_ligado';`

## Como a v2 entrou no ar (histórico) e como ligar por etapas
1. Aplicar `checkin-parte2-filhos-gravacao.sql` (SQL Editor, ou migração `checkin_parte2_filhos_gravacao`). Só cria coisas novas e troca duas funções (`checkin_sessao_validar`, `checkin_limpar`); nada liga sozinho.
2. Publicar `functions/checkin-klingo/` (todos os arquivos da pasta, `verify_jwt=false`).
3. Ligar por etapas, medindo entre uma e outra (todas em `public.config`):

| Etapa | Chave | Efeito |
|---|---|---|
| a | `checkin_ligado = teste` + `checkin_cpfs_teste` | Só o CPF de teste entra. Leitura + filhos. Nada é gravado: as correções e as chegadas viram **pendência** da recepção |
| b | `checkin_grava_klingo = direto` | Grava **só** os campos de `checkin_campos_gravaveis` (hoje `contato_celular`, o único provado) e lê de volta. Campo que o Klingo ignorar vira pendência |
| c | `checkin_faz_checkin = sim` | `POST /checkin` das marcações de HOJE (só com uma marcação real de hoje e a recepção avisada) |
| d | `checkin_campos_gravaveis = contato_celular,contato_email,...` | Um campo por vez, depois de provar na Fase 0 |
| e | `checkin_ligado = sim` | Abre para todos |

Desligar qualquer etapa: voltar a chave para `nao`. A tela ajusta os avisos sozinha (ela lê `estado` do servidor).

## Pendências da recepção
`select public.checkin_pendencias_abertas();` (equipe) devolve, das últimas 24 h, **quais campos** e **quais números de marcação** faltam terminar (nunca valores nem nomes). `checkin_pendencia_resolver(id)` dá baixa. Falta só um botão no painel do webchat para chamar essas duas funções.

## Estado das chaves em 06/12/2026 (conferido no banco)
`checkin_ligado = sim`, `checkin_grava_klingo = direto`, `checkin_faz_checkin = sim`, `checkin_campos_gravaveis` com os 15 campos. **Ou seja, as etapas a–e já foram ligadas.** Pontos de atenção: só `contato_celular` estava provado na Fase 0 e o `POST /checkin` nunca foi provado num dia real; a função confere de volta (voucher/cadastro) e, se o Klingo não refletir, vira pendência da recepção em vez de "pronto". Para recuar: `update public.config set valor='nao' where chave in ('checkin_faz_checkin','checkin_grava_klingo');`.
