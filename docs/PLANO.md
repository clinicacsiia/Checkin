# Plano do Checkin CSI

Versão 1.1 — 21/12/2026 / Mudança: duas filas (com marcação e sem marcação), senha, contato com WhatsApp e tela da recepção.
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

### 2.1 Duas portas e duas filas (v1.1)
Na tela inicial o paciente escolhe como veio:

| Porta | Passos | Fila | Senha |
|---|---|---|---|
| **Tenho marcação para hoje** | identificação (CPF + nascimento) > marcações > **contato** > conferir cadastro > confirmar > pronto | **Com marcação** | `M-001`, `M-002`… |
| **Vim sem marcação** | nome, nascimento, CPF (opcional) e o que precisa > **contato** > confirmar > pronto | **Sem marcação** | `S-001`, `S-002`… |

- **Contato (as duas portas):** celular, "esse celular tem WhatsApp?" (sim / outro número / não usa), telefone fixo e e-mail. Celular, telefone e e-mail de quem tem cadastro vão para o Klingo como correção (regras 3 e 5 do `CLAUDE.md`). **O WhatsApp não existe na API do Klingo**: fica só com a fila, para a recepção e o webchat falarem com a pessoa.
- **Ordem da fila:** *com marcação* = horário da marcação e, no empate, quem chegou primeiro; *sem marcação* = ordem de chegada. Quem chama de qual fila primeiro é decisão da recepção (a tela mostra as duas).
- **Quem decide a fila é a integração**, não a tela: ao menos um check-in feito = com marcação; identificado mas sem marcação para hoje (ou nenhuma escolhida) = sem marcação.
- **Dois toques = uma entrada:** quem já está esperando recebe a mesma senha. Quem volta depois de fazer check-in vê "você já fez o check-in" e não entra de novo.
- **"Vim sem marcação" não lê o Klingo.** Nada do cadastro aparece; a recepção localiza ou cadastra a pessoa. O assunto é uma lista fechada (exame/consulta sem marcação, marcar, buscar resultado, outro), nunca texto livre, para não guardar dado de saúde.
- **Tela da recepção** (`#/recepcao`, só no teste): as duas filas lado a lado, com senha, **só o primeiro nome**, horário, procedimento ou assunto, tempo de espera e botão **Chamar**. Na versão real ela vira uma aba do painel do webchat (mesma `fila_chegada`).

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
| 2. Leitura real | Identificação + cadastro lido do Klingo na tela. **Nada é gravado** | Fase 0 (formato do `GET /paciente`) |
| 3. Gravação com aprovação | A correção vai para uma fila da recepção no painel do webchat; a atendente aprova e o sistema grava no Klingo | Fase 0 (quais campos gravam) |
| 4. Check-in pela API | `POST /checkin` das marcações de hoje | Fase 0 (`POST /checkin` provado) |
| 5. Abrir ao público | `checkin_grava_klingo = direto` para os campos provados, medindo erros por 2 semanas | Fases 3 e 4 estáveis |

## 5. Decisões do dono (ver também `pendencias-do-dono.md`)
1. **Onde o paciente faz o check-in:** no próprio celular (QR code na recepção) ou num tablet/totem da recepção? Muda a tela inicial e a segurança (totem precisa "sair" sozinho após cada paciente).
2. **Gravação no Klingo:** direto ou com aprovação da recepção? Sugestão: começar com aprovação (Fase 3) e liberar direto só os campos de contato.
3. **Criança sem CPF:** check-in pelo CPF do responsável + nascimento da criança? (O webchat já tratou o caso em `klingo-autoatendimento.md` §10.)
4. **Ligação com o "Minha vez"** (já decidido no desenho da v1.1: a senha `M-`/`S-` é a mesma fila; falta o dono confirmar) (`webchat/minha-vez`): o check-in deste programa coloca a pessoa na fila de chegada (`fila_chegada`) e mostra a senha? Sugestão: sim, para não ter dois "Cheguei".
5. **Endereço pelo CEP:** usar um serviço público de CEP (ex.: ViaCEP) para preencher rua, bairro e cidade? Envia só o CEP para fora.

6. **Quem chamar primeiro** entre as duas filas (alternar? só a de marcação até certo horário?). Hoje a tela mostra as duas e a recepção escolhe.
7. **Quem entra sem marcação e não está no Klingo:** guardar nome, nascimento e celular só na fila, por quanto tempo? Sugestão: apagar ao fim do dia.
8. **Prioridade legal** (idoso, gestante, pessoa com deficiência): perguntar na tela e passar à frente na fila? Não foi feito.

## 6. Fora do escopo (por enquanto)
Cartão SUS, órgão expedidor, nome social e tipo de logradouro (não existem na API), troca de nome e de convênio (ficam com a recepção), foto de documento e de carteirinha.
