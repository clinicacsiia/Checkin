# Checkin CSI — regras para trabalhar neste repositório

## Preferências do dono
- Responda em **português do Brasil, em linguagem simples**.
- Quando o dono precisar fazer algo (aprovar, colar um segredo, abrir uma tela), **entregue o link direto** da página. Projeto Supabase: `nrvuynjwcgwpjdptkiay` (https://supabase.com/dashboard/project/nrvuynjwcgwpjdptkiay), o **mesmo do webchat** (`webchat-atendimento`).
- Arquivo que só existe na sessão (ex.: chave gerada): **envie o arquivo ao dono** e diga onde usar. Segredo nunca vai para o repositório nem para página publicada.
- O dono trabalha em várias sessões ao mesmo tempo: **antes de continuar um trabalho parado, `git fetch`** e compare com a `main` e com as migrações aplicadas (`supabase_migrations.schema_migrations`).
- A ferramenta de migração do Supabase pede confirmação em comandos que parecem destrutivos e expira em 60 s: prefira `create or replace` e migrações pequenas.

## O que é este programa
Check-in do paciente na chegada à clínica: ele se identifica, **confere e corrige o próprio cadastro** e o sistema **atualiza o Klingo** e registra a chegada. Comece por `docs/PLANO.md` (fases e decisões) e `docs/campos-cadastro.md` (cada campo da tela do Klingo e de onde vem).

## Repositórios irmãos (leitura obrigatória antes de mexer no Klingo ou no banco)
- `clinicacsiia/webchat`: dono do banco e das Edge Functions do Klingo. A verdade do banco é `supabase/producao/` de lá. Guia da API: `docs/klingo-api-externa/GUIA-COMPLETO.md` e `swagger-1.0.0.json`. Check-in já existente: `docs/checkin-klingo-minha-vez.md` e `docs/fila-chegada.md`.
- `clinicacsiia/premarcacao`: de onde vem o visual por etapas (`marcacao.css`) e o padrão "integração simulada → integração real".
- **Não duplique** o que já existe no banco: `app_paciente` (celular + PIN), `klingo_identidade` (CPF + nascimento conferidos), `klingo_operacao` (operações automáticas no Klingo com chave única e motivo), `klingo_cota` (limite de chamadas), `fila_chegada` e `jornada_exame.checkin_em`.

## Visual (design system CSI)
- Tokens em `css/csi.css` (cópia fiel do webchat/premarcação: azul `#0088cc`, forte `#006ba1`, azul-marinho `#1e3a5f`, fundo `#f8f9fa`, Inter/system-ui). **Não invente cores**: use as variáveis.
- Componentes de etapas em `css/checkin.css`, nos moldes de `marcacao.css`: alvos de toque de no mínimo 44 px, letra 16 px ou maior em campo (evita zoom no iPhone), foco visível, `h1` recebe o foco a cada etapa, mensagens em `aria-live`.
- Faixa laranja **"AMBIENTE DE TESTE"** sempre visível enquanto a integração for simulada.
- Toda mudança de tela: trocar `VERSAO` em `js/checkin.js` e o `?v=` dos arquivos no `index.html`.

## Arquitetura
- Site estático (GitHub Pages), HTML + CSS + JavaScript puro, sem build. Mesmo padrão do webchat.
- `js/checkin.js` = só a tela (etapas, formulário, validação de formato). **Nenhuma regra de negócio.**
- `js/integracao-simulada.js` = dados fictícios e regras (inclusive **quais documentos cada marcação pede**, `REGRAS_DOCUMENTO`), **sem rede**. É o único ponto a trocar pela integração real (`js/integracao-real.js`), que chamará funções do banco e Edge Functions; o navegador **nunca** fala direto com o Klingo nem guarda o token do Klingo.
- Banco e Edge Functions novas: arquivos em `supabase/` com fluxograma, versão e rollback no cabeçalho, como no webchat. Nada é aplicado na produção sem o OK do dono.

## Regras do Klingo (não negociáveis)
1. **Identidade antes de tudo:** CPF + data de nascimento conferidos no Klingo (`GET /paciente/cpf`) antes de mostrar ou gravar qualquer dado. O login da API aceita qualquer id só com a chave da clínica.
2. **O perigo do `P`:** paciente definitivo = `P` + número; pré-cadastro = número puro. Nunca misturar. **O prontuário dos relatórios não é o id da API.**
3. **Gravar só o que mudou** (`PUT /paciente` com o trecho alterado) e **ler de novo** para confirmar. Campo que o Klingo ignorar vira pendência para a recepção, nunca "sucesso".
4. `POST /checkin` só no dia do atendimento, pelo id do voucher (`GET /vouchers`), e só depois do teste real autorizado pelo dono.
5. Toda escrita no Klingo passa por `klingo_operacao` (chave única, motivo sem dado pessoal) e tem **chave de desligamento** em `public.config` (`checkin_*`).
6. Não suponha colunas ou filtros de relatório que não foram conferidos. Lista dos relatórios em `docs/campos-cadastro.md`.

## Dados de paciente (LGPD)
- Este repositório é **público**: nunca versionar nome, CPF, telefone, e-mail, endereço ou print com dado real. Dados de exemplo são **fictícios** e óbvios (ex.: "PACIENTE DE TESTE").
- Não guardar o cadastro do Klingo no banco: ler na hora, mostrar, gravar no Klingo. Do que existe no Klingo, no banco fica só **quais campos** mudaram e quando (sem os valores).
- **Exceção decidida pelo dono (14/12/2026):** o paciente preenche tudo, mesmo o que o Klingo não tem, e **o programa guarda**: (a) `checkin_ficha` com os campos que não existem no Klingo (nome social, órgão do RG, Cartão SUS, redes sociais, tipo de logradouro) e os "não tenho" (só os nomes); (b) `checkin_pendencia` com o valor que o Klingo recusou, só até a recepção resolver; (c) `checkin_documento` com as fotos/PDF enviadas, com prazo de guarda. Tudo com RLS sem policy (só função/Edge Function), identificado por `cpf_hash`, nunca o CPF puro, e com chave de desligamento em `public.config`. Não ampliar essa lista sem o OK do dono.
- Na produção, por padrão ler só estrutura, contagens, tempos e erros técnicos. Texto de conversa de paciente é proibido.
- Nada de dado de paciente em log, resposta de erro, commit ou página publicada. Arquivo de documento: nunca em log, nunca no Klingo, nunca em localStorage/cache do aparelho; só na memória da página até enviar.

## Testes
- `testes/`: `npm install` e `npm test` (Playwright, com o Chromium já instalado). O teste abre o protótipo, percorre as etapas com dados fictícios e falha se houver erro no console.
