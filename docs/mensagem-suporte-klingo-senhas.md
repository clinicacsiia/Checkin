Para: suporte@klingo.com.br
Assunto: Clínica CSI (clinicacsi.klingo.app): senha de atendimento nas recepções pela API externa

Olá, equipe Klingo.

Estamos montando um check-in para o paciente avisar que chegou e receber uma **senha**, para a equipe chamar na ordem certa (como na tela "Check-In COM Agendamento / SEM Agendamento" da recepção). Na documentação da API externa (v1.0.0) vimos que `GET /recepcoes` devolve, para cada recepção, a lista `senhas` ("senhas que podem ser retiradas nessa recepção"), cada uma com `id`, `nome`, `preferencial` e um `link` descrito como "Link para Geração da Senha (POST)".

Consultamos hoje `GET /recepcoes` e vieram 3 recepções (RECEPÇÃO 1, 2 e 3, ids 2, 3 e 4), todas com `senhas: []`. Poderiam nos ajudar com os pontos abaixo?

1. Como **habilitar tipos de senha** (comum e preferencial) nessas recepções para que apareçam em `senhas` e possam ser retiradas pela API? É uma configuração do lado de vocês ou da clínica?
2. Qual é o **endereço, o corpo e a resposta** do POST de geração da senha (`senhas[].link`)? Ele exige token de aplicação, sessão do paciente (Bearer) ou os dois?
3. A senha pode ser gerada para quem **não tem marcação** (atendimento sem agendamento)? O que é preciso informar (nome, CPF, sexo, preferencial)?
4. A senha gerada pela API **aparece no painel de chamada e na tela da recepção** do Klingo, na mesma fila das senhas do totem? A ordem entre comum e preferencial segue a regra do Klingo?
5. Como a nossa aplicação **sabe que a senha foi chamada**? O evento `CHAMADA` do webhook traz o número da senha? Existe consulta da posição na fila?
6. No `POST /checkin`, o parâmetro `preferencial: true` gera a senha preferencial na recepção? O `id_marcacao` devolvido é o mesmo número que a recepção vê no Klingo?
7. Em `GET /recepcoes` o `cnes` é obrigatório, mas a unidade da CSI tem `cnes` nulo (`GET /unidades`). Qual valor devemos enviar? Com `"0"` recebemos 403 e com `"1"` recebemos 200 e a lista de recepções.

Obrigado!
Clínica CSI
