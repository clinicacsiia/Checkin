# O que depende do dono

Atualizado em 04/12/2026.

## Já resolvido nesta rodada
- Fase 2 (leitura real) no ar, **desligada**: banco aplicado e Edge Function `checkin-klingo` publicada no projeto https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay (ver `supabase/LEIAME.md`).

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
| 8 | Quando quiser, agendar `checkin_limpar()` no cron (apaga sessões e tentativas com mais de 1 dia) | Não agendei nada sem o seu OK | — |
