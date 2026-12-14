# O que depende do dono

Atualizado em 14/12/2026.

| # | Pendência | Por que trava | Link |
|---|---|---|---|
| 1 | Indicar **um paciente de teste** que autorize (cadastrado no Klingo, CPF e nascimento corretos) | Fase 0: provar quais campos o `PUT /paciente` grava de verdade | — |
| 2 | Escolher **uma marcação de hoje** para o primeiro `POST /checkin`, com a recepção avisada | Fase 0: o check-in pela API nunca foi testado no dia | — |
| 3 | Decidir: **celular do paciente (QR) ou tablet da recepção** | Muda a tela inicial e a segurança | `PLANO.md` §5 |
| 4 | Decidir: gravar no Klingo **direto ou com aprovação** da recepção | Fase 3 | `PLANO.md` §5 |
| 5 | Ligar o GitHub Pages deste repositório (Settings > Pages > branch `main`, pasta `/`) | Para abrir o protótipo no celular | https://github.com/clinicacsiia/Checkin/settings/pages |
| 6 | Perguntar ao suporte do Klingo se há rota para **Cartão SUS, órgão expedidor e nome social** | Hoje esses campos ficam só no programa (a recepção não os vê no Klingo) | — |
| 7 | **Aprovar o rascunho do banco** (`supabase/checkin-parte1-ficha-e-documentos.sql`): tabelas da ficha, pendências, regras e documentos, tudo desligado por padrão | Sem isso, a Fase 2 não guarda nada | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay |
| 7b | **Publicar a leitura real** (Fase 2): aplicar `checkin-parte2-sessao.sql`, publicar a função `checkin-klingo` **com `verify_jwt` desligado** (mesmo padrão da `app-laudos`) e trocar `modo` para `real` em `js/config.js`. Não precisa de segredo novo: usa o `KLINGO_APP_TOKEN` que já existe. Para o teste: autorizar o CPF do paciente de teste e pôr `checkin_ligado = teste` (comandos no fim do arquivo SQL) | A tela já está pronta; falta só o seu OK | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay/functions |
| 8 | Definir **por quantos dias guardar os documentos** (rascunho: 30) e **quem na equipe pode abrir** | LGPD: foto de documento é dado sensível de identidade | — |
| 9 | Com a recepção, **confirmar quais documentos cada marcação pede** (lista de exemplo em `docs/campos-cadastro.md`): ex.: pedido médico para todo exame? guia só para quais convênios? | A tela pede o que a regra mandar | — |
| 10 | Conferir os **textos "Não tenho"** e a **lista de tipos de logradouro** da tela | Aparecem para o paciente | `js/checkin.js` |
