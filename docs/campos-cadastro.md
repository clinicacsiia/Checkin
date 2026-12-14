# Campos do cadastro: tela do Klingo × API × relatórios

Versão 1.1 — 14/12/2026 / Mudança: o que o Klingo devolve sozinho, o que o paciente preenche e o programa guarda, documentos por marcação. (1.0 — 03/12/2026.) Fonte: `swagger-1.0.0.json` e `GUIA-COMPLETO.md` do repositório `webchat` (pasta `docs/klingo-api-externa/`) e o código das Edge Functions do projeto `webchat-atendimento`.

## Resumo
**A API do Klingo lê e grava quase todo o cadastro** (`GET /paciente` e `PUT /paciente`, com a sessão do paciente). Por isso o check-in **não precisa de relatório novo** para os dados pessoais. Os relatórios só entram para a lista de marcações do dia (#14359).

## O que o Klingo devolve sozinho (e a tela já mostra preenchido)

Lido da API na hora, mostrado ao paciente e **não copiado para o banco**. Formatos conforme o `swagger-1.0.0.json`; o formato real de `convenio` em `GET /paciente` ainda é Fase 0.

| Rota | O que vem | Uso no check-in |
|---|---|---|
| `GET /paciente` | `id`, `nome`, `sexo`, `dt_nasc`, `mae`, `docs{cpf, rg}`, `contatos{celular, telefone, email}`, `endereco{cep, endereco, numero, complemento, bairro, cidade, uf}`, `convenio{id, nome, reg_ans, matricula, validade, id_plano}` | Cartões "Dados pessoais", "Contato", "Endereço", "Convênio" |
| `GET /vouchers` | cada marcação: `id`, `status`, `data`, `hora`, `procedimento`, `especialidade`, `realizador`, `unidade`, `id_externo` | Etapa "Marcações de hoje" e, pelo procedimento, quais documentos pedir |
| `GET /autorizacoes` | guias do convênio: código (senha), validade, procedimento, status | Se já há autorização, a tela **não pede** a guia (mostra "Já temos no sistema") |
| `GET /requisicao` e `validacao[]` da reserva | pedido médico lido do QR code e se ele foi **validado** para o procedimento | Se o pedido já foi validado, a tela **não pede** o pedido médico |

**O que o Klingo não devolve:** foto ou arquivo de documento, carteirinha, pedido médico. A API só tem o *resultado* do pedido (validado ou não), nunca a imagem. Por isso a tela pede esses arquivos e o **programa** guarda.

## O que o Klingo não tem: o paciente preenche e o programa guarda

Regra do dono (14/12/2026): **o paciente preenche tudo, mesmo o que não vai para o Klingo.** Todo campo precisa estar preenchido **ou** marcado "não tenho" (caixa no próprio campo). A tela não deixa confirmar com campo faltando.

| Campo | Onde fica | "Não tenho" |
|---|---|---|
| Nome social | só no programa (`checkin_ficha`) | "Não uso nome social" |
| Órgão que emitiu o RG | só no programa | só pedido se houver RG |
| Cartão SUS (15 números) | só no programa | "Não tenho Cartão SUS" |
| Tipo de logradouro (Rua, Avenida…) | só no programa | sem opção: sempre se aplica |
| Redes sociais | só no programa | "Não uso redes sociais" |
| Nome da mãe (o Klingo aceita, mas não gravou no teste) | Klingo; se recusar, o valor fica em `checkin_pendencia` para a recepção | "Não sei / não consta" |
| RG, telefone fixo, e-mail, número, complemento, validade da carteirinha | Klingo | "Não tenho…" / "Sem número" / "Sem complemento" |

"Não tenho" só aparece onde o Klingo não perde um valor (campo vazio no Klingo, ou campo do programa). Matrícula e validade só se pedem com convênio (não para Particular).

## Documentos pedidos por marcação

A regra mora na integração (`REGRAS_DOCUMENTO` no simulado; tabela `checkin_regra_documento` no banco), não na tela. **Os valores abaixo são exemplos a confirmar com a recepção** (`pendencias-do-dono.md`).

| Documento | Quando pede | Se o Klingo já tem |
|---|---|---|
| Documento oficial com foto | sempre (uma vez por visita) | não existe no Klingo |
| Documento do responsável | paciente menor de 18 anos | não existe no Klingo |
| Carteirinha do convênio | paciente com convênio (não Particular) | não existe no Klingo |
| Pedido médico | exame (uma por marcação) | pedido validado no Klingo: não pede |
| Autorização (guia) do convênio | exame com convênio (uma por marcação) | autorização em `GET /autorizacoes`: não pede |

Para cada documento pedido o paciente envia foto/PDF (JPG, PNG, WebP ou PDF, até 5 MB) **ou** escolhe "Levo na recepção"; nesse caso a chegada continua e a tela final avisa o que levar. O arquivo vai para `checkin_documento`, nunca para o Klingo, e é apagado depois do prazo de guarda (a definir).

## Campo a campo

| Campo na tela do Klingo | Campo na API (`paciente`) | Ler | Gravar | Situação |
|---|---|---|---|---|
| Nome | `nome` | sim | sim | Na tela fica **só leitura** (troca de nome pede documento: recepção) |
| Prontuário | — (a API usa `id` = `P` + número) | — | — | Não é o mesmo número do relatório. Não mostrar ao paciente |
| E-mail | `contatos.email` | sim | sim | A provar |
| Sexo | `sexo` (`M`/`F`) | sim | sim | A provar |
| Data de Nascimento | `dt_nasc` (AAAA-MM-DD) | sim | — | **Só leitura**: é a prova de identidade |
| CPF | `docs.cpf` | sim | — | **Só leitura**: é a prova de identidade |
| RG | `docs.rg` | sim | sim | A provar |
| Nome da Mãe | `mae` | sim | sim | **Atenção:** no pré-cadastro a `mae` enviada não ficou gravada. Provar no cadastro definitivo |
| Telefone | `contatos.telefone` | sim | sim | A provar |
| Celular | `contatos.celular` | sim | sim | **Provado** (12/11/2026) |
| CEP | `endereco.cep` | sim | sim | A provar |
| Endereço | `endereco.endereco` | sim | sim | A provar |
| Número | `endereco.numero` | sim | sim | A provar |
| Complemento | `endereco.complemento` | sim | sim | A provar |
| Bairro | `endereco.bairro` | sim | sim | A provar |
| Cidade | `endereco.cidade` | sim | sim | A provar |
| UF | `endereco.uf` | sim | sim | A provar |
| Operadora / Plano | `convenio.id`, `convenio.id_plano` | sim | sim | Na tela fica **só leitura** (troca de convênio: recepção) |
| Número da Matrícula | `convenio.matricula` | sim | sim | A provar |
| Vencimento da Matrícula | `convenio.validade` (AAAA-MM-DD) | sim | sim | A provar |
| Cartão SUS | **não existe na API** | — | — | **Paciente preenche; guardado no programa** |
| Org Exp (órgão do RG) | **não existe na API** | — | — | **Paciente preenche; guardado no programa** |
| Nome Social | **não existe na API** | — | — | **Paciente preenche; guardado no programa** (perguntar ao suporte do Klingo se há rota) |
| Tipo de Logradouro | **não existe na API** | — | — | **Paciente preenche; guardado no programa** |
| Redes Sociais | **não existe na API** | — | — | **Paciente preenche; guardado no programa** |

"A provar" = a rota aceita o campo pelo Swagger, mas ninguém testou se o Klingo grava de verdade. É a **Fase 0** do `PLANO.md`.

## Rotas da API usadas no check-in

| Rota | Para quê | Situação |
|---|---|---|
| `GET /paciente/cpf?cpf=` | Achar o cadastro e conferir o nascimento | Em uso (`klingo-identificar`) |
| `POST /paciente/identificar` (`cpf` + `dt_nascimento`) | Achar e já abrir a sessão | Provado |
| `POST /externo/login` (`id` exatamente como veio) | Abrir a sessão do paciente | Em uso |
| `GET /paciente` (Bearer) | Ler o cadastro completo | Provado |
| `PUT /paciente` (Bearer, só o trecho alterado) | Gravar a correção | Provado só com celular |
| `GET /vouchers` (Bearer) | Marcações ativas (status `agendado`/`checkin`/`atendido`) | Em uso (`app-laudos`) |
| `POST /checkin` (`id` do voucher, `expresso`, `preferencial`) | Registrar a chegada | Recusa fora do dia (provado). **No dia: nunca testado** |
| `DELETE /checkin` | Desfazer a chegada | Nunca testado |

## Relatórios do Klingo já existentes (nenhum novo é necessário)

| Nº | Uso no check-in | Filtros |
|---|---|---|
| **#14359** | Lista do dia: marcação, paciente, procedimento, unidade, profissional, **Check-In - Data**, Atendido | `periodo0` = data do exame; `periodo2` = marcado em (obrigatório, faixa larga) |
| #14024 | Reserva: prontuário, nome, CPF, nascimento, e-mail, celular, telefone, data de cadastro | `parm0` prontuário, `parm1` CPF, `parm2` nome, `parm3` celular |
| #14554 | Conferência (marcações pela data em que foram feitas) | `periodo0` |

O #14359 já é lido a cada 30 s pela `sync-jornada-klingo` e grava a chegada em `jornada_exame.checkin_em`: o check-in feito pela API aparece ali sozinho.
