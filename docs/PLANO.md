# Plano do Checkin CSI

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

**Dado faltando só bloqueia se o Klingo aceita gravar.** Com a gravação direta ligada, a tela pergunta ao servidor quais campos estão em `checkin_campos_gravaveis` (`estado().campos`, só nomes de campo). Só esses são cobrados quando vazios e só esses podem ser corrigidos. Os demais aparecem na tela como só leitura, com o aviso "só a recepção altera", e nunca impedem o paciente de continuar. Sem a lista (servidor antigo ou gravação desligada), vale a regra de antes.

Se algo falhar (Klingo fora do ar, campo não gravado, pré-cadastro sem CPF no Klingo), a tela **nunca** diz "pronto": mostra "Procure a recepção" com o número da marcação, e a recepção vê a pendência.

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
4. **Ligação com o "Minha vez"** (`webchat/minha-vez`): o check-in deste programa coloca a pessoa na fila de chegada (`fila_chegada`) e mostra a senha? Sugestão: sim, para não ter dois "Cheguei".
5. **Endereço pelo CEP:** usar um serviço público de CEP (ex.: ViaCEP) para preencher rua, bairro e cidade? Envia só o CEP para fora.

## 7. Pai e filhos: como se ligam
- **No Klingo não há ligação.** A API (`swagger-1.0.0.json`) não tem responsável, dependente nem parentesco: o filho é um paciente comum (id `P…`), achado por CPF + nascimento; o único dado do pai/mãe é o texto `mae`, que às vezes nem grava.
- **A ligação está no nosso banco (webchat):** `app_filho.responsavel_id` → `app_paciente` (celular + PIN, com CPF e nascimento do responsável).
- **No check-in:** o responsável se identifica com o **próprio** CPF + nascimento (conferidos no Klingo). O banco acha a conta do webchat com o mesmo hash de CPF + nascimento e lista os filhos ativos: só **primeiro nome e nascimento** vão ao navegador. Ao escolher um filho, o servidor o procura no Klingo (1º pelo CPF dele; 2º pelo celular do responsável + nascimento da criança) e **só aceita se nome e nascimento conferirem**. Não achou → "procure a recepção" (nunca cria pré-cadastro).
- **CPF repetido:** 42 de 168 filhos tinham o CPF do responsável. O CPF acha o pai, o nascimento não bate, e a busca cai para o celular. Gêmeos: o nome decide.
- **Limite conhecido:** criança cadastrada só pela recepção do Klingo (nunca pelo webchat) não está em `app_filho` e não aparece na lista; o responsável pode fazer o check-in dela digitando o CPF + nascimento **da criança**, se ela tiver CPF próprio.

## 6. Fora do escopo (por enquanto)
Cartão SUS, órgão expedidor, nome social e tipo de logradouro (não existem na API), troca de nome e de convênio (ficam com a recepção), foto de documento e de carteirinha.
