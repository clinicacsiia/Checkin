# Plano do Checkin CSI

Versão 1.3 — 31/12/2026 / Mudança: a tela inicial pede só CPF e nascimento e o sistema escolhe o caminho (§2.0). Saíram as portas e o "vim sem marcação"; o que §2.1 e §2.2 dizem sobre portas vale só como histórico.
Versão 1.2 — 28/12/2026 / Mudança: "Não sou paciente", fotos do pedido e da carteirinha e painel da recepção em `/painel` (§2.2; no ar em 28/12/2026). Relatório #15662 conferido: colunas nome, CPF e nascimento, 148 linhas, sem coluna de ativo/inativo. Desde a `checkin-painel` v2 **só entra quem tem o módulo "Recepção"** (coluna "Usuário - Módulos"; 44 linhas em 28/12/2026).
Versão 1.1 — 21/12/2026 / Mudança: duas filas (com marcação e sem marcação), senha, contato com WhatsApp (§2.1; código pronto, banco NÃO aplicado).
Versão 1.0 — 03/12/2026 / Mudança: primeira versão (planejamento e protótipo visual).

## 1. Em linguagem simples
O paciente chega à clínica, lê o QR code da recepção (ou usa o tablet da recepção), informa **CPF e data de nascimento**, vê o próprio cadastro **como está no Klingo**, corrige o que estiver errado (celular, e-mail, endereço, matrícula do convênio…) e confirma. O sistema **grava a correção no Klingo**, faz o **check-in** das marcações do dia e mostra "Chegada registrada". A recepção recebe o paciente com o cadastro em dia e não precisa redigitar.

## 2. Fluxo da tela

| Etapa | O que o paciente vê | De onde vem / para onde vai |
|---|---|---|
| 1. Boas-vindas | "Faça seu check-in" + aviso de privacidade | — |
| 2. Identificação | CPF + data de nascimento | `GET /paciente/cpf` e conferência do nascimento (`klingo-identificar`) |
| 3. Marcações de hoje | Lista dos exames/consultas de hoje, todos marcados | `GET /vouchers` (status `agendado`) e #14359 |
| 4. Conferir dados | 4 cartões: Dados pessoais · Contato · Endereço · Convênio, cada um com **Corrigir** | `GET /paciente` |
| 5. Corrigir | Formulário só do cartão escolhido, com validação (CPF, CEP, celular, e-mail, datas) | só na tela |
| 6. Confirmar | Resumo do que **vai mudar no Klingo** (antes → depois) + "Confirmo que os dados estão corretos" | — |
| 7. Pronto | "Chegada registrada" + número de cada marcação + "aguarde ser chamado" | `PUT /paciente`, leitura de volta, `POST /checkin` |

Se algo falhar (Klingo fora do ar, campo não gravado, pré-cadastro sem CPF no Klingo), a tela **nunca** diz "pronto": mostra "Procure a recepção" com o número da marcação, e a recepção vê a pendência.

### 2.0 Uma tela só: CPF + nascimento (v1.3)
| O Klingo / o banco diz | O paciente vai para |
|---|---|
| É paciente (com filhos) | "Quem vai ser atendido?" |
| É paciente | marcações de hoje; sem marcação, entra na fila sem marcação ao confirmar |
| Não achou, mas já enviou a ficha | "Já recebemos seus dados" |
| Não achou | cadastro de primeira vez, com aviso para conferir a data se já veio antes (só com `checkin_ficha = sim`) |

Paciente sem CPF: fala com a recepção.

### 2.1 Duas portas e duas filas (v1.1: código pronto e testado; banco parte 3 NÃO aplicada; chave `checkin_fila = nao`)
Com `checkin_fila = sim` a tela inicial passa a ter duas portas. Com `nao` (padrão) tudo continua como na §2.

| Porta | Passos | Fila |
|---|---|---|
| **Tenho marcação para hoje** | identificação (CPF + nascimento) > [quem] > marcações > **contato** > conferir cadastro > confirmar > pronto | **Com marcação** |
| **Vim sem marcação** | nome completo e o que precisa > **contato** > confirmar > pronto | **Sem marcação** |

- **Contato (as duas portas):** celular, "esse celular tem WhatsApp?" (sim / outro número / não usa), telefone fixo e e-mail. Quem tem cadastro: celular, telefone e e-mail seguem para o Klingo como correção (regras 3 e 5 do `CLAUDE.md`; e-mail continua obrigatório). O e-mail é obrigatório em todas as portas. **O WhatsApp não existe na API do Klingo**: fica só na fila, para a recepção e o webchat falarem com a pessoa.
- **A fila é a `fila_chegada` do "Minha vez"** (não é uma tabela nova): mesma senha do dia (um número só, sem prefixo), mesmo painel, mesmos avisos. A parte 3 do banco acrescenta `tipo` (`com_marcacao`/`sem_marcacao`), `whatsapp`, `motivo` (lista fechada) e `hora_marcada`. Linhas antigas valem como `sem_marcacao`.
- **Ordem:** cada fila segue a **ordem de chegada** (igual ao `fila_chamar_proximo` de hoje). `fila_posicao` passa a contar só a fila do mesmo tipo.
- **Quem decide a fila é o servidor:** a função confere no Klingo (`GET /vouchers`) se a marcação escolhida é mesmo de hoje; só assim entra na fila com marcação. Id inventado ou de outro dia = fila sem marcação. O nome vem do cadastro do Klingo, nunca da tela.
- **Dois toques = uma entrada:** mesma pessoa (nome + telefone) no mesmo dia recebe a mesma senha; quem entrou sem marcação e depois faz o check-in de uma marcação **muda de fila e mantém a senha**.
- **Falha na fila nunca derruba o resto:** o cadastro e o check-in seguem; a tela final mostra "Não conseguimos colocar você na fila. Diga na recepção que você chegou." e **nunca** o "pronto".
- **LGPD:** "vim sem marcação" **não lê o Klingo** e **não pede CPF nem nascimento**. A fila guarda só nome, telefone, e-mail, WhatsApp, assunto (lista fechada) e a hora da marcação. Nada de procedimento, CPF ou texto livre.
- **Recepção:** `checkin_fila_listar()` (as duas filas, com contato) e `checkin_fila_chamar_proximo(tipo)` (só equipe). **Falta o painel do webchat usar essas duas funções** (duas colunas e um "Chamar" por fila). O "chamar próximo" antigo continua valendo e chama o mais antigo das duas filas.
- **Limite:** `checkin_fila_max_dia` (padrão 300 entradas por dia, contando também as do check-in sem login do webchat).

### 2.2 "Não sou paciente", fotos e painel (chave `checkin_ficha`, nasce `nao`)
- **Não sou paciente:** um formulário único (nome, CPF, nascimento, sexo, mãe, celular, WhatsApp, e-mail, endereço, o que precisa, convênio). Nada é gravado no Klingo. Se CPF, nascimento e celular estiverem preenchidos e CPF + nascimento conferirem no Klingo, os campos vazios vêm preenchidos do cadastro (e, ao enviar, ficam na ficha temporária). Com a fila ligada, a pessoa recebe senha na fila sem marcação.
- **Antes do cadastro novo:** a porta pede CPF + nascimento. Se o Klingo confirmar que já é paciente, segue o fluxo de paciente.
- **Voltou depois de enviar:** havendo ficha aberta, mostra só "já recebemos" (e a senha de hoje) e aceita foto nova, celular ou e-mail novo. Nada do que foi enviado é mostrado de volta.
- **Fotos:** documento principal (RG ou CNH, até 2, obrigatório), pedido médico (até 3) e carteirinha (até 2). Pedidas no check-in com marcação e, para exame/consulta ou marcação, também sem marcação e para quem não é paciente. Há as saídas "Não tenho pedido médico" e "É particular".
- **Painel** (`/painel/`): login com CPF + data de nascimento do funcionário, conferidos no relatório #15662 do Klingo (função `checkin-painel`). Pegar (uma atendente por vez) → completar → copiar para o Klingo → Concluir.
- **LGPD:** tabela e fotos privadas; concluiu, as fotos são apagadas; ficha concluída há mais de 1 dia ou com mais de 7 dias é apagada (a limpeza roda a cada novo envio).

## 3. Arquitetura

```
Navegador (este repositório, GitHub Pages)
  js/checkin.js  ──►  js/integracao-simulada.js   (hoje: dados fictícios, sem rede)
                 └─►  js/integracao-real.js       (Fase 2+: RPC no Supabase)
                          │
Supabase (projeto do webchat, nrvuynjwcgwpjdptkiay)
  funções checkin_* (security definer, com limite de tentativas)
  Edge Function checkin-klingo  ── token KLINGO_APP_TOKEN (só aqui) ──►  API do Klingo
  tabelas: checkin_sessao (token curto, expira em 15 min), checkin_evento (quais campos mudaram, sem valores)
  reaproveita: klingo_operacao, klingo_cota, klingo_identidade, fila_chegada, jornada_exame
```

- O navegador nunca recebe o token do Klingo nem o id `P…` do paciente: recebe só um **token de sessão de check-in** de curta duração.
- O cadastro lido do Klingo vai para a tela e **não é gravado no banco**.
- Toda escrita no Klingo é uma linha em `klingo_operacao` (chave única: dois toques = uma gravação).
- Chaves em `public.config`: `checkin_ligado` (`nao`/`teste`/`sim`), `checkin_grava_klingo` (`nao`/`aprovacao`/`direto`), `checkin_faz_checkin` (`nao`/`sim`), `checkin_telefones_teste`.

## 4. Fases

| Fase | O que entrega | Depende de |
|---|---|---|
| **0. Provas na API** | Teste do `PUT /paciente` campo a campo (com leitura de volta), formato real de `GET /paciente` (convênio, matrícula, validade), `POST /checkin` no dia, e se o id do voucher = número da marcação do relatório | **Dono:** um paciente de teste que autorize e uma marcação de hoje com a recepção avisada |
| **1. Protótipo visual** ✅ | Telas navegáveis com dados fictícios, sem rede (este commit) | — |
| 2. Leitura real ✅ | Identificação + cadastro lido do Klingo na tela. **Nada é gravado.** Banco e Edge Function `checkin-klingo` publicados em 04/12/2026, desligados (`checkin_ligado = nao`); tela com `?modo=real` | Para ligar: o dono escolhe o paciente de teste. O formato real de `GET /paciente` (convênio, matrícula) ainda é a provar |
| 3. Gravação ✅ (código pronto, desligado) | `PUT /paciente` só do trecho alterado, só campos liberados em `checkin_campos_gravaveis`, com **leitura de volta**; o que o Klingo ignora vira pendência da recepção (`checkin_pendencia`). Parte 2 do banco e Edge Function v2 **ainda não aplicadas** | OK do dono para aplicar; Fase 0 para liberar cada campo além do celular |
| 4. Check-in pela API ✅ (código pronto, desligado) | `POST /checkin` só de voucher de HOJE achado em `GET /vouchers`, confirmado lendo de volta (`checkin`/`atendido`) | OK do dono + teste real com uma marcação de hoje (`checkin_faz_checkin = sim`) |
| 3b. Filhos ✅ (código pronto) | Etapa "Quem vai ser atendido?" para o responsável (ver §7) | Aplicar a parte 2 do banco |
| 5. Abrir ao público | `checkin_grava_klingo = direto` para os campos provados, medindo erros por 2 semanas | Fases 3 e 4 estáveis |

## 5. Decisões do dono (ver também `pendencias-do-dono.md`)
1. **Onde o paciente faz o check-in:** no próprio celular (QR code na recepção) ou num tablet/totem da recepção? Muda a tela inicial e a segurança (totem precisa "sair" sozinho após cada paciente).
2. **Gravação no Klingo:** direto ou com aprovação da recepção? Sugestão: começar com aprovação (Fase 3) e liberar direto só os campos de contato.
3. **Criança sem CPF:** check-in pelo CPF do responsável + nascimento da criança? (O webchat já tratou o caso em `klingo-autoatendimento.md` §10.)
4. **Ligação com o "Minha vez"** (`webchat/minha-vez`): o check-in deste programa coloca a pessoa na fila de chegada (`fila_chegada`) e mostra a senha. **Feito na v1.1 (§2.1), desligado até o dono aplicar a parte 3 do banco.** Quem usa o "Minha vez" direto (sem passar por aqui) continua entrando como `sem_marcacao`: falta decidir se o "Minha vez" também deve olhar a marcação do dia.
5. **Endereço pelo CEP:** usar um serviço público de CEP (ex.: ViaCEP) para preencher rua, bairro e cidade? Envia só o CEP para fora.

## 7. Pai e filhos: como se ligam
- **No Klingo não há ligação.** A API (`swagger-1.0.0.json`) não tem responsável, dependente nem parentesco: o filho é um paciente comum (id `P…`), achado por CPF + nascimento; o único dado do pai/mãe é o texto `mae`, que às vezes nem grava.
- **A ligação está no nosso banco (webchat):** `app_filho.responsavel_id` → `app_paciente` (celular + PIN, com CPF e nascimento do responsável).
- **No check-in:** o responsável se identifica com o **próprio** CPF + nascimento (conferidos no Klingo). O banco acha a conta do webchat com o mesmo hash de CPF + nascimento e lista os filhos ativos: só **primeiro nome e nascimento** vão ao navegador. Ao escolher um filho, o servidor o procura no Klingo (1º pelo CPF dele; 2º pelo celular do responsável + nascimento da criança) e **só aceita se nome e nascimento conferirem**. Não achou → "procure a recepção" (nunca cria pré-cadastro).
- **CPF repetido:** 42 de 168 filhos tinham o CPF do responsável. O CPF acha o pai, o nascimento não bate, e a busca cai para o celular. Gêmeos: o nome decide.
- **Limite conhecido:** criança cadastrada só pela recepção do Klingo (nunca pelo webchat) não está em `app_filho` e não aparece na lista; o responsável pode fazer o check-in dela digitando o CPF + nascimento **da criança**, se ela tiver CPF próprio.

6. **Qual fila a recepção chama primeiro** (alternar? só a com marcação até certo horário?). Hoje há um "chamar próximo" por fila; a escolha é da recepção.
7. **Quanto tempo guardar** nome, telefone e WhatsApp de quem entra pela fila. Hoje a `fila_chegada` já guarda nome, e-mail e telefone do "Minha vez"; a regra de limpeza dela é do webchat. Sugestão: apagar ao fim do dia.
8. **Prioridade legal** (idoso, gestante, pessoa com deficiência): perguntar na tela e passar à frente? Não foi feito.

## 6. Fora do escopo (por enquanto)
Cartão SUS, órgão expedidor, nome social e tipo de logradouro (não existem na API), troca de nome e de convênio (ficam com a recepção), leitura automática dos documentos.
