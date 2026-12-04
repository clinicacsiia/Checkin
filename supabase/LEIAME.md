# Banco e Edge Functions do Checkin

O Checkin usa o **mesmo projeto Supabase do webchat** (`nrvuynjwcgwpjdptkiay`). A verdade do banco está no repositório `clinicacsiia/webchat`, em `supabase/producao/`.

| Arquivo | O que é | Estado na produção (04/12/2026) |
|---|---|---|
| `checkin-parte1-leitura.sql` | Fase 2: sessão de 15 min, limite de tentativas, eventos sem valores, chaves `checkin_*` | **Aplicado** (migrações `checkin_parte1a_tabelas` e `checkin_parte1b_funcoes`). Tudo **desligado** (`checkin_ligado = nao`) |
| `functions/checkin-klingo/` | Fase 2: Edge Function (identifica, lê `GET /vouchers` e `GET /paciente`). **Só leitura** | **Publicada** (versão 1, `verify_jwt=false`, só aceita a origem do GitHub Pages). Responde "desligado" enquanto a chave estiver em `nao` |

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

## Ainda não existe (de propósito)
Gravar no Klingo (`PUT /paciente`, Fase 3) e `POST /checkin` (Fase 4): dependem da Fase 0 (teste real com paciente autorizado). Hoje, na tela, "Confirmar" só registra **quais campos** o paciente quis mudar e manda a pessoa à recepção.
