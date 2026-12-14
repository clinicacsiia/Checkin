# Plano do Checkin CSI

Versão 1.2 — 14/12/2026 / Mudança: Fase 2 (leitura real) escrita e testada com dados inventados, ainda não publicada. (1.1 — 14/12/2026: cadastro completo obrigatório, campos que o Klingo não tem guardados no programa e documentos por marcação. 1.0 — 03/12/2026: planejamento e protótipo visual.)

## 1. Em linguagem simples
O paciente chega à clínica, lê o QR code da recepção (ou usa o tablet da recepção), informa **CPF e data de nascimento**, vê o próprio cadastro **como está no Klingo**, corrige o que estiver errado (celular, e-mail, endereço, matrícula do convênio…) e confirma. O sistema **grava a correção no Klingo**, faz o **check-in** das marcações do dia e mostra "Chegada registrada". A recepção recebe o paciente com o cadastro em dia e não precisa redigitar.

## 2. Fluxo da tela

| Etapa | O que o paciente vê | De onde vem / para onde vai |
|---|---|---|
| 1. Boas-vindas | "Faça seu check-in" + aviso de privacidade | — |
| 2. Identificação | CPF + data de nascimento | `GET /paciente/cpf` e conferência do nascimento (`klingo-identificar`) |
| 3. Marcações de hoje | Lista dos exames/consultas de hoje, todos marcados | `GET /vouchers` (status `agendado`) e #14359 |
| 4. Conferir dados | 4 cartões: Dados pessoais · Contato · Endereço · Convênio, cada um com **Corrigir** (ou **Preencher**, se faltar). **Todo campo precisa estar preenchido ou marcado "não tenho"**: sem isso a tela não avança | `GET /paciente` + ficha do programa (`checkin_ficha`) |
| 5. Corrigir / preencher | Formulário só do cartão escolhido, com validação (CPF, CEP, celular, e-mail, datas, Cartão SUS). Campos que o Klingo não tem (Cartão SUS, órgão do RG, nome social, tipo de logradouro, redes sociais) levam o aviso "guardado só na CSI" | só na tela |
| 6. Documentos | Só aparece se as marcações pedirem: documento com foto, carteirinha, pedido médico, guia do convênio (o que o Klingo já tem não é pedido). Para cada um: **foto/PDF** ou **Levo na recepção** | regras em `checkin_regra_documento`; arquivo vai para `checkin_documento` |
| 7. Confirmar | Resumo: o que **vai mudar no Klingo** (antes → depois), o que **fica guardado só na CSI** e os documentos + "Confirmo que os dados estão corretos" | — |
| 8. Pronto | "Chegada registrada" + número de cada marcação + o que foi guardado + o que levar à recepção + "aguarde ser chamado" | `PUT /paciente`, leitura de volta, `POST /checkin`, gravação da ficha |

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
- O cadastro lido do Klingo vai para a tela e **não é gravado no banco**. O programa guarda só o que o Klingo não tem: **ficha** (`checkin_ficha`: nome social, órgão do RG, Cartão SUS, redes sociais, tipo de logradouro e os "não tenho", estes só pelo nome), **pendências** (`checkin_pendencia`: o valor que o Klingo recusou, para a recepção) e **documentos** (`checkin_documento`). Rascunho em `supabase/checkin-parte1-ficha-e-documentos.sql`, não aplicado.
- Toda escrita no Klingo é uma linha em `klingo_operacao` (chave única: dois toques = uma gravação).
- Chaves em `public.config`: `checkin_ligado` (`nao`/`teste`/`sim`), `checkin_grava_klingo` (`nao`/`aprovacao`/`direto`), `checkin_faz_checkin` (`nao`/`sim`), `checkin_telefones_teste`, `checkin_guarda_ficha` (`nao`/`sim`), `checkin_pede_documentos` (`nao`/`sim`), `checkin_documento_dias`.

## 4. Fases

| Fase | O que entrega | Depende de |
|---|---|---|
| **0. Provas na API** | Teste do `PUT /paciente` campo a campo (com leitura de volta), formato real de `GET /paciente` (convênio, matrícula, validade), `POST /checkin` no dia, e se o id do voucher = número da marcação do relatório | **Dono:** um paciente de teste que autorize e uma marcação de hoje com a recepção avisada |
| **1. Protótipo visual** ✅ | Telas navegáveis com dados fictícios, sem rede (este commit) | — |
| **2. Leitura real** ✅ código pronto, **não publicado** | Identificação + cadastro, marcações de hoje e guias lidos do Klingo na tela. **Nada é gravado no Klingo**: o que o paciente mudar vira pendência para a recepção, e a recepção registra a chegada. A ficha e os documentos ficam no programa. Código: `supabase/functions/checkin-klingo/`, `js/integracao-real.js`; SQL: `supabase/checkin-parte1-*.sql` e `checkin-parte2-*.sql` | **OK do dono** para aplicar o SQL e publicar a função. Formato real do convênio em `GET /paciente` só se prova com um paciente de teste (Fase 0) |
| 3. Gravação com aprovação | A correção vai para uma fila da recepção no painel do webchat; a atendente aprova e o sistema grava no Klingo | Fase 0 (quais campos gravam) |
| 4. Check-in pela API | `POST /checkin` das marcações de hoje | Fase 0 (`POST /checkin` provado) |
| 5. Abrir ao público | `checkin_grava_klingo = direto` para os campos provados, medindo erros por 2 semanas | Fases 3 e 4 estáveis |

## 5. Decisões do dono (ver também `pendencias-do-dono.md`)
1. **Onde o paciente faz o check-in:** no próprio celular (QR code na recepção) ou num tablet/totem da recepção? Muda a tela inicial e a segurança (totem precisa "sair" sozinho após cada paciente).
2. **Gravação no Klingo:** direto ou com aprovação da recepção? Sugestão: começar com aprovação (Fase 3) e liberar direto só os campos de contato.
3. **Criança sem CPF:** check-in pelo CPF do responsável + nascimento da criança? (O webchat já tratou o caso em `klingo-autoatendimento.md` §10.)
4. **Ligação com o "Minha vez"** (`webchat/minha-vez`): o check-in deste programa coloca a pessoa na fila de chegada (`fila_chegada`) e mostra a senha? Sugestão: sim, para não ter dois "Cheguei".
5. **Endereço pelo CEP:** usar um serviço público de CEP (ex.: ViaCEP) para preencher rua, bairro e cidade? Envia só o CEP para fora.

6. **Quanto tempo guardar os documentos** e **quais documentos cada tipo de marcação pede** (a lista atual é exemplo). Ver `pendencias-do-dono.md`.

## 6. Fora do escopo (por enquanto)
Troca de nome e de convênio (ficam com a recepção), leitura automática do texto dos documentos (OCR), perguntas clínicas (alergia, gravidez, contraste).
