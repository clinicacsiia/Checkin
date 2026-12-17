# Plano do Checkin CSI

Versão 1.1 — 17/12/2026 / Mudança: check-in COM e SEM agendamento, senha de chegada (distribuidor de senha) e busca de cadastro quando CPF + nascimento não acham.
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

## 2.1 Distribuidor de senha: COM e SEM agendamento (17/12/2026)

O programa também funciona como **distribuidor de senha**: o paciente avisa que chegou, recebe uma **senha** (ex.: `C003`, ou `P004` se for preferencial) e a equipe chama **na ordem certa**. É o mesmo que as abas *Check-In COM Agendamento / SEM Agendamento* da recepção do Klingo.

**Ninguém escolhe "com" ou "sem" agendamento: o sistema descobre sozinho** (decisão do dono, 17/12/2026). A porta de entrada é uma só: CPF + data de nascimento.

| O que acontece | O que o paciente vê | O que a equipe vê |
|---|---|---|
| CPF + nascimento acham e há **marcação hoje** | Marcações, conferência dos dados, confirmação (e *Preferencial*, se for o caso) | Senha, "Com agendamento", "Identidade conferida" |
| Acham o cadastro, mas **não há marcação hoje** | "Não achamos marcação para hoje", conferência dos dados e a senha | Senha, "Sem agendamento", "Identidade conferida" |
| **Não acham** (CPF novo, nascimento diferente, Klingo fora do ar) | Botão **Pegar senha mesmo assim** (e *Preferencial*). **Não digita o nome de novo**: o CPF e o nascimento já digitados bastam | Senha, "Sem agendamento" e "CPF existe, mas o nascimento não confere" ou "Cadastro não localizado" |
| **Não tem CPF** (link discreto na tela de identificação) | Sexo, nome completo, CPF e nascimento opcionais, *Preferencial* | Senha, "Sem agendamento" e se o sistema achou um possível cadastro |

**A senha sai sempre**, mesmo que o cadastro não seja achado ou o Klingo esteja fora do ar: a fila é do nosso banco. Quem tem agendamento mas não foi identificado vira "sem agendamento" até a recepção conferir.

### Buscar o paciente pelo nome: o que é possível
- **A API do Klingo não busca por nome.** Só existem `GET /paciente/cpf` e `POST /paciente/identificar` (telefone + CPF ou nascimento). `GET /atendimentos` devolve todos os pacientes do dia com dados completos: não serve para busca e nunca pode ir ao navegador.
- **Mostrar ao paciente "achamos fulano" a partir do nome seria vazar dado** (qualquer um digitaria o nome de outra pessoa). Por isso o paciente **nunca vê** o resultado da busca: a resposta é a mesma achando ou não. Só a **equipe** vê "possível cadastro: confirme com documento".
- Como o paciente já digitou CPF + nascimento, **o nome não é pedido** (decisão do dono, 17/12/2026). Só em "Não tenho CPF" o nome é obrigatório, porque ali nada mais identifica a pessoa.
- Para a equipe, a conferência na fase real é: `GET /paciente/cpf` com o CPF informado (acha o cadastro ou não) e comparação do nascimento, no servidor. Busca por nome no Klingo só pela recepção, na tela do Klingo.

### O Klingo tem senha própria? (conferido na documentação e na API real em 17/12/2026)
**A API prevê a senha, mas hoje o Klingo da CSI não tem nenhuma senha liberada para a API.** No swagger, `GET /recepcoes?cnes=…` devolve cada recepção com a lista `senhas` ("senhas que podem ser retiradas nessa recepção"): cada tipo de senha teria `id`, `nome`, `preferencial` e um `link` descrito como "Link para Geração da Senha (POST)". O endereço desse POST não está no swagger (só aparece dentro da resposta de `/recepcoes`).

**Leitura real feita em 17/12/2026** (só catálogo, sem dado de paciente, pela função pública `klingo-agendamento`, ação `catalogo` / `recepcoes`):
- Resposta **200** com 3 recepções: **RECEPÇÃO 1** (id 2), **RECEPÇÃO 2** (id 3) e **RECEPÇÃO 3** (id 4). Em todas, `senhas` veio **vazio** (`[]`), `sigla` e `id_externo` nulos.
- Então **não há tipo de senha (nem comum, nem preferencial) configurado para retirada pela API**. Sem isso não existe `link` para gerar a senha.
- O `cnes` é obrigatório na rota, mas a unidade da CSI tem `cnes` nulo: com `"0"` o Klingo respondeu **403** e com `"1"` respondeu **200**, ou seja, o valor não parece ser conferido de verdade. A leitura de 13/11 (403 por permissão) não se repete: hoje funciona.
- Não foi tentado gerar senha nenhuma (seria escrita no Klingo).

**Consequência:** hoje o desenho da fila nossa (abaixo) continua sendo o caminho. A senha do Klingo só entra se o **suporte do Klingo liberar tipos de senha na recepção para a API** e explicar o POST (se funciona sem marcação, e se a chamada aparece no painel deles). O webhook `CHAMADA` do Klingo poderia então avisar nosso sistema.

### Ordem de chamada (regra proposta, **depende do OK do dono**)
Preferenciais antes dos comuns; dentro de cada grupo, por hora de chegada (a senha é só o rótulo). A posição mostrada ao paciente ("pessoas na sua frente") muda se chegar um preferencial depois dele.

### Banco (proposta; **nada aplicado**)
Reaproveita `fila_chegada` do webchat (`docs/fila-chegada.md` de lá). Precisa de mudanças aditivas, em arquivo novo `supabase/checkin-parte1-senha.sql` (com fluxograma, versão e rollback), só aplicado com o OK do dono:
- `fila_chegada`: colunas `preferencial boolean`, `tipo text` (`com`/`sem`), `cadastro text` (resultado da busca, só a equipe lê) e, para quem só tem CPF + nascimento, `cpf` e `nascimento` guardados **só até o fim do dia**; `nome` recebe "CPF final 1234" quando não há nome (hoje é `not null`).
- Funções: `checkin_senha(...)` (paciente sem login, com limite diário, uma senha por pessoa, resposta igual achando ou não), `fila_chamar_proximo` e `fila_posicao` com a regra preferencial, `minha_vez(bilhete)`.
- A aba **Fila** do painel do webchat passa a mostrar a senha, o selo Preferencial/Sem agendamento e a dica de cadastro. A tela da equipe deste protótipo (`Tela da equipe (só no teste)`) só existe na simulação.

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
| 1b. Senha no protótipo ✅ | senha automática (com ou sem agendamento, pelas marcações de hoje), preferencial, "Pegar senha mesmo assim" e tela da equipe de teste (17/12/2026) | — |
| 2. Leitura real | Identificação + cadastro lido do Klingo na tela. **Nada é gravado** | Fase 0 (formato do `GET /paciente`) |
| 3. Gravação com aprovação | A correção vai para uma fila da recepção no painel do webchat; a atendente aprova e o sistema grava no Klingo | Fase 0 (quais campos gravam) |
| 4. Check-in pela API | `POST /checkin` das marcações de hoje | Fase 0 (`POST /checkin` provado) |
| 5. Abrir ao público | `checkin_grava_klingo = direto` para os campos provados, medindo erros por 2 semanas | Fases 3 e 4 estáveis |

## 5. Decisões do dono (ver também `pendencias-do-dono.md`)
1. **Onde o paciente faz o check-in:** no próprio celular (QR code na recepção) ou num tablet/totem da recepção? Muda a tela inicial e a segurança (totem precisa "sair" sozinho após cada paciente).
2. **Gravação no Klingo:** direto ou com aprovação da recepção? Sugestão: começar com aprovação (Fase 3) e liberar direto só os campos de contato.
3. **Criança sem CPF:** check-in pelo CPF do responsável + nascimento da criança? (O webchat já tratou o caso em `klingo-autoatendimento.md` §10.)
4. **Ligação com o "Minha vez"** (`webchat/minha-vez`): o check-in deste programa coloca a pessoa na fila de chegada (`fila_chegada`) e mostra a senha? Sugestão: sim, para não ter dois "Cheguei".
5. **Endereço pelo CEP:** usar um serviço público de CEP (ex.: ViaCEP) para preencher rua, bairro e cidade? Envia só o CEP para fora.

6. **Ordem de chamada** (§2.1): preferenciais sempre à frente, ou alternando (ex.: 2 preferenciais para 1 comum)? E quem tem agendamento passa à frente de quem não tem, ou vale só a hora de chegada?
7. **CPF e nascimento de quem não foi achado:** guardar só até o fim do dia para a recepção conferir (proposta), ou não guardar e pedir o documento na hora?
8. **Como chamar:** só pela senha, ou também pelo nome no painel/TV da recepção? (Nome em TV pública é dado pessoal exposto.)

## 6. Fora do escopo (por enquanto)
Cartão SUS, órgão expedidor, nome social e tipo de logradouro (não existem na API), troca de nome e de convênio (ficam com a recepção), foto de documento e de carteirinha.
