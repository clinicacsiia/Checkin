# O que depende do dono

Atualizado em 21/12/2026.

| # | Pendência | Por que trava | Link |
|---|---|---|---|
| 1 | Indicar **um paciente de teste** que autorize (cadastrado no Klingo, CPF e nascimento corretos) | Fase 0: provar quais campos o `PUT /paciente` grava de verdade | — |
| 2 | Escolher **uma marcação de hoje** para o primeiro `POST /checkin`, com a recepção avisada | Fase 0: o check-in pela API nunca foi testado no dia | — |
| 3 | Decidir: **celular do paciente (QR) ou tablet da recepção** | Muda a tela inicial e a segurança | `PLANO.md` §5 |
| 4 | Decidir: gravar no Klingo **direto ou com aprovação** da recepção | Fase 3 | `PLANO.md` §5 |
| 5 | Ligar o GitHub Pages deste repositório (Settings > Pages > branch `main`, pasta `/`) | Para abrir o protótipo no celular | https://github.com/clinicacsiia/Checkin/settings/pages |
| 6 | Perguntar ao suporte do Klingo se há rota para **Cartão SUS, órgão expedidor e nome social** | Hoje esses campos ficam só com a recepção | — |
| 7 | Decidir: **quem a recepção chama primeiro** (fila com marcação ou sem marcação) e se haverá **prioridade legal** na fila | Ordem das duas filas | `PLANO.md` §5 itens 6 e 8 |
| 8 | Decidir: por quanto tempo guardar nome e celular de quem entra **sem marcação** e não está no Klingo (sugestão: apagar ao fim do dia) | LGPD da fila real | `PLANO.md` §5 item 7 |
