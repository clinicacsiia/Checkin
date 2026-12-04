-- FLUXOGRAMA: entrada (Edge Function checkin-klingo, service_role) -> validação (chave checkin_ligado; limite de tentativas por CPF)
--   -> lógica (sessão curta de 15 min guarda só o id do Klingo; evento guarda só NOMES de campos) -> saída (token opaco para o navegador)
-- Versão 1.0 — 04/12/2026 / Mudança: primeira versão (Fase 2: leitura real). NÃO APLICADA: depende do OK do dono.
-- Rollback: drop table public.checkin_evento, public.checkin_sessao, public.checkin_tentativa; delete from public.config where chave like 'checkin\_%';
-- Não guarda nome, CPF, telefone, e-mail, endereço nem valores de campo.

create table if not exists public.checkin_sessao (
  token_hash text primary key,                    -- sha256 do token entregue ao navegador
  klingo_id  text not null check (klingo_id ~ '^P[0-9]+$'),  -- só definitivo (regra do P)
  expira_em  timestamptz not null default now() + interval '15 minutes',
  criada_em  timestamptz not null default now()
);
create table if not exists public.checkin_tentativa (
  cpf_hash text not null, em timestamptz not null default now(), ok boolean not null
);
create index if not exists checkin_tentativa_idx on public.checkin_tentativa (cpf_hash, em desc);
create table if not exists public.checkin_evento (
  id bigserial primary key, em timestamptz not null default now(),
  tipo text not null,                              -- identificou | leu | confirmou
  campos text[] not null default '{}',             -- só nomes (ex.: contato.celular)
  marcacoes int not null default 0
);
alter table public.checkin_sessao enable row level security;
alter table public.checkin_tentativa enable row level security;
alter table public.checkin_evento enable row level security;
-- sem policy: só service_role acessa

-- Chaves de desligamento (valor inicial: tudo desligado)
insert into public.config (chave, valor) values
  ('checkin_ligado', 'nao'),          -- nao | teste | sim
  ('checkin_grava_klingo', 'nao'),    -- nao | aprovacao | direto  (Fase 3+)
  ('checkin_faz_checkin', 'nao')      -- nao | sim                 (Fase 4)
on conflict (chave) do nothing;

create or replace function public.checkin_limpar() returns void language sql security definer set search_path = '' as $$
  delete from public.checkin_sessao where expira_em < now();
  delete from public.checkin_tentativa where em < now() - interval '1 day';
$$;
revoke all on function public.checkin_limpar() from public, anon, authenticated;
