-- Checkin CSI, parte 2: sessão curta do paciente, trava de tentativas, lista de teste e registro de eventos.
--
-- RASCUNHO. NADA FOI APLICADO NA PRODUÇÃO. Só aplicar com o OK do dono (projeto nrvuynjwcgwpjdptkiay), DEPOIS da parte 1
-- (checkin-parte1-ficha-e-documentos.sql). Serve a Edge Function supabase/functions/checkin-klingo.
--
-- FLUXOGRAMA: entrada (Edge Function, service role) -> validação (CPF + nascimento conferidos no Klingo; no máximo 5 falhas por CPF e 20 por aparelho por hora)
--   -> lógica (sessão de 15 min renovável; o navegador só recebe um código aleatório, o banco guarda o hash dele e o token do Klingo)
--   -> saída (nada é lido pelo navegador: RLS ligado e nenhuma policy).
-- Versão 1.0 — 14/12/2026 / Mudança: primeira versão.
--
-- O que guarda:
--   checkin_sessao: código da sessão (só o hash), hash do CPF, id do Klingo (P…), o token de sessão que o Klingo deu a este paciente e o nascimento
--                   conferido. Apagada sozinha ao confirmar, ao sair e quando vence (a Edge Function limpa). O token do Klingo NUNCA vai ao navegador.
--   checkin_tentativa: só hash do CPF, hash do aparelho (IP) e se deu certo. Apagada depois de 2 dias.
--   checkin_teste_autorizado: com checkin_ligado = 'teste', só estes CPFs (em hash) conseguem entrar. Ver o comando no fim.
--   checkin_evento: QUAIS campos mudaram e quando (sem os valores), como pede o CLAUDE.md.
-- Aditivo e seguro para rodar de novo.
--
-- ROLLBACK (pede confirmação humana no Supabase):
--   drop table if exists public.checkin_evento, public.checkin_teste_autorizado, public.checkin_tentativa, public.checkin_sessao;
--   delete from public.config where chave in ('checkin_ligado', 'checkin_grava_klingo', 'checkin_faz_checkin');

create table if not exists public.checkin_sessao (
  token_hash   text primary key,                  -- sha256 do código que o navegador guarda (só na memória da página)
  cpf_hash     text not null,                     -- mesmo klingo_hash(cpf) de klingo_identidade.cpf_hash
  klingo_id    text not null check (klingo_id ~ '^P[0-9]+$'),   -- só cadastro definitivo; pré-cadastro (número puro) não entra
  klingo_token text not null,                     -- Bearer do Klingo para este paciente; vive até 15 min sem uso
  nascimento   date not null,
  criado_em    timestamptz not null default now(),
  expira_em    timestamptz not null
);
create index if not exists checkin_sessao_expira_idx on public.checkin_sessao (expira_em);
alter table public.checkin_sessao enable row level security;
comment on table public.checkin_sessao is 'Checkin: sessão curta (15 min) do paciente já identificado no Klingo. Guarda o token do Klingo: sem policy, só a Edge Function (service role) acessa. Apagada ao confirmar, ao sair e ao vencer.';

create table if not exists public.checkin_tentativa (
  id             bigint generated always as identity primary key,
  cpf_hash       text not null,
  aparelho_hash  text not null,
  ok             boolean not null,
  em             timestamptz not null default now()
);
create index if not exists checkin_tentativa_cpf_idx on public.checkin_tentativa (cpf_hash, em) where not ok;
create index if not exists checkin_tentativa_aparelho_idx on public.checkin_tentativa (aparelho_hash, em) where not ok;
alter table public.checkin_tentativa enable row level security;
comment on table public.checkin_tentativa is 'Checkin: tentativas de identificação (só hashes). Trava: 5 falhas por CPF e 20 por aparelho em 1 hora. Sem policy.';

create table if not exists public.checkin_teste_autorizado (
  cpf_hash   text primary key,
  criado_em  timestamptz not null default now()
);
alter table public.checkin_teste_autorizado enable row level security;
comment on table public.checkin_teste_autorizado is 'Checkin: com config checkin_ligado = teste, só estes CPFs (hash) entram. Sem policy.';

create table if not exists public.checkin_evento (
  id               bigint generated always as identity primary key,
  cpf_hash         text not null,
  campos_klingo    text[] not null default '{}',   -- nomes dos campos do Klingo que o paciente quis mudar (sem valor)
  campos_programa  text[] not null default '{}',   -- nomes dos campos guardados só no programa (sem valor)
  documentos       integer not null default 0,
  marcacoes        integer not null default 0,
  criado_em        timestamptz not null default now()
);
create index if not exists checkin_evento_em_idx on public.checkin_evento (criado_em);
alter table public.checkin_evento enable row level security;
comment on table public.checkin_evento is 'Checkin: um registro por check-in confirmado, só com NOMES de campos e contagens (sem valores). Sem policy.';

-- Chaves de desligamento (tudo começa desligado; as 3 últimas já estão no PLANO.md)
insert into public.config (chave, valor) values
  ('checkin_ligado',       'nao'),   -- nao | teste | sim   ('teste' = só CPFs de checkin_teste_autorizado)
  ('checkin_grava_klingo', 'nao'),   -- nao | aprovacao | direto   (esta versão não grava no Klingo: tudo vira pendência)
  ('checkin_faz_checkin',  'nao')    -- nao | sim   (esta versão não faz POST /checkin: a recepção registra a chegada)
on conflict (chave) do nothing;

-- COMO AUTORIZAR UM PACIENTE DE TESTE (rodar no SQL Editor do Supabase; o CPF NUNCA vai para o repositório):
--   insert into public.checkin_teste_autorizado (cpf_hash) values (public.klingo_hash('SOMENTE_OS_11_DIGITOS_DO_CPF')) on conflict do nothing;
-- COMO LIGAR PARA O TESTE:
--   update public.config set valor = 'teste' where chave = 'checkin_ligado';
--   update public.config set valor = 'sim'   where chave in ('checkin_guarda_ficha', 'checkin_pede_documentos');
-- COMO DESLIGAR TUDO NA HORA:
--   update public.config set valor = 'nao' where chave = 'checkin_ligado';
