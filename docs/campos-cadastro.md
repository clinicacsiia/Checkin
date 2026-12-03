# Campos do cadastro: tela do Klingo × API × relatórios

Versão 1.0 — 03/12/2026. Fonte: `swagger-1.0.0.json` e `GUIA-COMPLETO.md` do repositório `webchat` (pasta `docs/klingo-api-externa/`) e o código das Edge Functions do projeto `webchat-atendimento`.

## Resumo
**A API do Klingo lê e grava quase todo o cadastro** (`GET /paciente` e `PUT /paciente`, com a sessão do paciente). Por isso o check-in **não precisa de relatório novo** para os dados pessoais. Os relatórios só entram para a lista de marcações do dia (#14359).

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
| Cartão SUS | **não existe na API** | — | — | Fica com a recepção |
| Org Exp (órgão do RG) | **não existe na API** | — | — | Fica com a recepção |
| Nome Social | **não existe na API** | — | — | Fica com a recepção (perguntar ao suporte do Klingo) |
| Tipo de Logradouro | **não existe na API** | — | — | Fica com a recepção |
| Redes Sociais | **não existe na API** | — | — | Fora do check-in |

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
