# Banco e Edge Functions do Checkin

O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

| Arquivo | O que é | Estado na produção (04/12/2026) |
|---|---|---|
| `checkin-parte1-leitura.sql` | Fase 2: sessão de 15 min, limite de tentativas, eventos sem valores, chaves `checkin_*` | **Aplicado** (migrações `checkin_parte1a_tabelas` e `checkin_parte1b_funcoes`). Tudo **desligado** (`checkin_ligado = nao`) |
| `checkin-parte2-filhos-gravacao.sql` | Fases 3 e 4: filhos do responsável (`app_filho`), sessão do filho, `checkin_operacao` (uma escrita por chave), `checkin_pendencia` (fila da recepção), `checkin_opcoes()`, chave `checkin_campos_gravaveis` | **NÃO aplicado** (aguarda o OK do dono). Testado em Postgres 16 local (`testes/banco/`) |
| `functions/checkin-klingo/` | Edge Function. v1 (Fase 2): identifica e lê. **v2 (neste repositório): filhos, `PUT /paciente` com leitura de volta, `POST /checkin`, pendências** | **v1 publicada** (`verify_jwt=false`, só a origem do GitHub Pages). v2 **não publicada**: depende da parte 2 do banco. Publicar a v2 antes da parte 2 quebraria `confirmar` |

Cada mudança traz fluxograma, versão e rollback no cabeçalho. Desenho em `docs/PLANO.md` §3.
Testes: `testes/banco/` (banco local), `node --experimental-strip-types supabase/functions/checkin-klingo/checkin.test.ts` (função) e `npm test` em `testes/` (telas).

## Como ligar (só o dono)
1. SQL Editor: https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/sql/new
   ```sql
   update public.config set valor = '<CPF só com dígitos do paciente de teste>' where chave = 'checkin_cpfs_teste';
   update public.config set valor = 'teste' where chave = 'checkin_ligado';   -- 'sim' abre para todos; 'nao' desliga
   ```
2. Abrir a página com `?modo=real` (ex.: `https://clinicacsiia.github.io/Checkin/?modo=real`).
3. Para desligar: `update public.config set valor = 'nao' where chave = 'checkin_ligado';`

## Ordem para colocar a v2 no ar (só com o OK do dono)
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
