# O que depende do dono

Atualizado em 17/12/2026.

| # | Pendência | Por que trava | Link |
|---|---|---|---|
| 1 | Indicar **um paciente de teste** que autorize (cadastrado no Klingo, CPF e nascimento corretos) | Fase 0: provar quais campos o `PUT /paciente` grava de verdade | — |
| 2 | Escolher **uma marcação de hoje** para o primeiro `POST /checkin`, com a recepção avisada | Fase 0: o check-in pela API nunca foi testado no dia | — |
| 3 | Decidir: **celular do paciente (QR) ou tablet da recepção** | Muda a tela inicial e a segurança | `PLANO.md` §5 |
| 4 | Decidir: gravar no Klingo **direto ou com aprovação** da recepção | Fase 3 | `PLANO.md` §5 |
| 5 | Ligar o GitHub Pages deste repositório (Settings > Pages > branch `main`, pasta `/`) | Para abrir o protótipo no celular | https://github.com/clinicacsiia/Checkin/settings/pages |
| 6 | Perguntar ao suporte do Klingo se há rota para **Cartão SUS, órgão expedidor e nome social** | Hoje esses campos ficam só com a recepção | — |
| 7 | Decidir a **ordem de chamada**: preferencial sempre à frente ou alternando? Agendado passa à frente de não agendado? | A fila do protótipo usa "preferencial primeiro, depois hora de chegada" | `PLANO.md` §2.1 |
| 8 | Decidir se **CPF e nascimento de quem não foi achado** ficam guardados até o fim do dia | Sem isso a recepção não consegue conferir o cadastro depois | `PLANO.md` §2.1 |
| 9 | Decidir se a chamada é **só pela senha** ou também pelo nome (painel/TV) | Nome em tela pública expõe dado pessoal | `PLANO.md` §5 |
| 10 | Dar o **OK** para eu escrever e aplicar `checkin-parte1-senha.sql` no Supabase do webchat | A senha de verdade (fora do protótipo) depende disso | https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay |
| 11 | Autorizar um teste **só de leitura** de `GET /recepcoes` e perguntar ao suporte do Klingo como **gerar a senha pela API** (`senhas[].link`, "Link para Geração da Senha (POST)"), se funciona **sem marcação** e se a senha aparece no painel de chamada do Klingo | Pode trocar a fila nossa pela senha do próprio Klingo; a permissão de `/recepcoes` deu 403 em 13/11 | `PLANO.md` §2.1 |
