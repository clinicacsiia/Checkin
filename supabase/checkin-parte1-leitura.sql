-- Checkin CSI — Fase 2 (leitura real), parte 1: sessão de check-in, limite de tentativas e eventos sem valores.
-- Projeto Supabase: nrvuynjwcgwpjdptkiay (o mesmo do webchat). NADA DISSO FOI APLICADO NA PRODUÇÃO: só com o OK do dono.
--
-- FLUXOGRAMA
--   Navegador (CPF + nascimento)
--     └─► Edge Function checkin-klingo (parte 2, ainda não escrita; é a única porta pública)
--           1. checkin_tentativa(cpf, nasc)      → desligado? CPF tentou demais? banco ocupado?  → se não: para aqui
--           2. klingo-identificar (já existe)    → GET /paciente/cpf + confere nascimento → klingo_identidade_registrar (já existe)
--           3. checkin_sessao_abrir(cpf, nasc)   → só se a identidade acabou de dar 'confere' (definitivo, P+número)
--                                                  devolve um TOKEN de 15 min (o navegador nunca recebe o id P… nem o token do Klingo)
--           4. checkin_sessao_validar(token)     → a cada leitura: devolve o id P… SÓ para a Edge Function (service_role)
--           5. GET /paciente no Klingo (lido na hora, NÃO gravado no banco)
--           6. checkin_evento_gravar(token, 'leitura', campos) e checkin_sessao_encerrar(token)
--
-- O que NÃO existe aqui (de propósito): nenhuma coluna com nome, CPF, telefone, e-mail, endereço ou valor de campo.
--   O CPF só vira hash (klingo_hash, com sal do cofre). O banco guarda só "quais campos" e "quando".
-- Reaproveita (não duplica): klingo_identidade, klingo_identidade_registrar, klingo_hash, klingo_cfg, fluxo_cpf_ok, config.
-- Nada de escrita no Klingo nesta parte (Fase 3 em diante).
--
-- Versão 1.0 — 04/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK (rodar em partes pequenas):
--   drop function if exists public.checkin_limpar();
--   drop function if exists public.checkin_sessao_encerrar(text);
--   drop function if exists public.checkin_evento_gravar(text, text, text[]);
--   drop function if exists public.checkin_sessao_validar(text);
--   drop function if exists public.checkin_sessao_abrir(text, date);
--   drop function if exists public.checkin_tentativa(text, date);
--   drop function if exists public.checkin_modo();
--   drop table if exists public.checkin_evento, public.checkin_tentativa, public.checkin_sessao;
--   delete from public.config where chave in ('checkin_ligado', 'checkin_grava_klingo', 'checkin_faz_checkin', 'checkin_max_min', 'checkin_cpfs_teste');

-- ---------------------------------------------------------------- chaves de desligamento (tudo começa DESLIGADO)
-- checkin_ligado:        nao | teste | sim      (teste = só os CPFs de checkin_cpfs_teste)
-- checkin_grava_klingo:  nao | aprovacao | direto   (usado a partir da Fase 3)
-- checkin_faz_checkin:   nao | sim               (usado a partir da Fase 4)
-- checkin_max_min:       limite global de identificações por minuto
-- checkin_cpfs_teste:    CPFs de teste separados por vírgula (só dígitos); lista curta, só o dono edita
insert into public.config (chave, valor) values
  ('checkin_ligado', 'nao'), ('checkin_grava_klingo', 'nao'), ('checkin_faz_checkin', 'nao'),
  ('checkin_max_min', '60'), ('checkin_cpfs_teste', '')
on conflict (chave) do nothing;

-- ---------------------------------------------------------------- tabelas (só service_role mexe; RLS ligada e sem política)
create table if not exists public.checkin_sessao (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,                     -- o token em si nunca é guardado
  chave text not null,                                 -- klingo_identidade.chave (hash de CPF + nascimento)
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  ultimo_uso_em timestamptz,
  encerrada_em timestamptz
);
create index if not exists checkin_sessao_chave_idx on public.checkin_sessao (chave) where encerrada_em is null;
create index if not exists checkin_sessao_expira_idx on public.checkin_sessao (expira_em);

create table if not exists public.checkin_tentativa (
  id bigint generated always as identity primary key,
  cpf_hash text not null,
  em timestamptz not null default now()
);
create index if not exists checkin_tentativa_cpf_idx on public.checkin_tentativa (cpf_hash, em);
create index if not exists checkin_tentativa_em_idx on public.checkin_tentativa (em);

create table if not exists public.checkin_evento (
  id bigint generated always as identity primary key,
  sessao_id uuid not null,                             -- sem chave estrangeira: o evento vive mais que a sessão
  tipo text not null check (tipo in ('identificado', 'leitura', 'correcao', 'erro', 'encerrada')),
  campos text[] not null default '{}',                 -- NOMES de campos (ex.: celular, cep), nunca valores
  em timestamptz not null default now()
);
create index if not exists checkin_evento_sessao_idx on public.checkin_evento (sessao_id);
create index if not exists checkin_evento_em_idx on public.checkin_evento (em);

alter table public.checkin_sessao enable row level security;
alter table public.checkin_tentativa enable row level security;
alter table public.checkin_evento enable row level security;
revoke all on public.checkin_sessao, public.checkin_tentativa, public.checkin_evento from anon, authenticated;
grant all on public.checkin_sessao, public.checkin_tentativa, public.checkin_evento to service_role;

-- ---------------------------------------------------------------- funções
-- Modo atual. Qualquer valor estranho vale 'nao' (falha para o lado seguro).
create or replace function public.checkin_modo()
 returns text language sql stable security definer set search_path to ''
as $$ select case lower(btrim(public.klingo_cfg('checkin_ligado', 'nao'))) when 'sim' then 'sim' when 'teste' then 'teste' else 'nao' end $$;

-- Passo 1: pode tentar identificar? Registra a tentativa (por hash do CPF) e aplica os limites.
-- Limites: 10 tentativas por CPF em 15 min (impede adivinhar o nascimento) e checkin_max_min no banco todo por minuto.
create or replace function public.checkin_tentativa(p_cpf text, p_nasc date)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); v_modo text := public.checkin_modo(); v_hash text; v_max integer;
begin
  if v_modo = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  if not public.fluxo_cpf_ok(v_cpf) or p_nasc is null or p_nasc > current_date or p_nasc < date '1900-01-01' then
    return jsonb_build_object('ok', false, 'motivo', 'formato');
  end if;
  if v_modo = 'teste' and not (v_cpf = any (string_to_array(regexp_replace(public.klingo_cfg('checkin_cpfs_teste', ''), '[^0-9,]', '', 'g'), ','))) then
    return jsonb_build_object('ok', false, 'motivo', 'desligado');    -- mesma resposta: não revela quem está na lista de teste
  end if;
  v_hash := public.klingo_hash(v_cpf);
  v_max := case when public.klingo_cfg('checkin_max_min', '60') ~ '^[0-9]{1,4}$' then public.klingo_cfg('checkin_max_min', '60')::integer else 60 end;
  if (select count(*) from public.checkin_tentativa where em > now() - interval '1 minute') >= v_max then
    return jsonb_build_object('ok', false, 'motivo', 'ocupado');
  end if;
  if (select count(*) from public.checkin_tentativa where cpf_hash = v_hash and em > now() - interval '15 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'motivo', 'muitas_tentativas');
  end if;
  insert into public.checkin_tentativa (cpf_hash) values (v_hash);
  return jsonb_build_object('ok', true);
end $$;

-- Passo 3: abre a sessão. Só vale se klingo_identidade acabou de dar 'confere' com id definitivo (P+número), há no máximo 2 minutos.
-- Devolve o token UMA vez (só o hash fica no banco). Nunca devolve o id do Klingo.
create or replace function public.checkin_sessao_abrir(p_cpf text, p_nasc date)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); v_chave text; v_i public.klingo_identidade; v_token text; v_id uuid; v_exp timestamptz := now() + interval '15 minutes';
begin
  if public.checkin_modo() = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  if not public.fluxo_cpf_ok(v_cpf) or p_nasc is null then return jsonb_build_object('ok', false, 'motivo', 'formato'); end if;
  v_chave := public.klingo_hash(v_cpf || '|' || p_nasc::text);
  select * into v_i from public.klingo_identidade where chave = v_chave;
  if v_i.id is null or v_i.situacao <> 'confere' or v_i.tipo is distinct from 'definitivo' or v_i.klingo_id !~ '^P[0-9]+$' or v_i.conferido_em < now() - interval '2 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_confere');   -- inclui divergente, não encontrado, pré-cadastro e erro: a tela diz a mesma coisa
  end if;
  update public.checkin_sessao set encerrada_em = now() where chave = v_chave and encerrada_em is null;   -- uma sessão aberta por paciente
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.checkin_sessao (token_hash, chave, expira_em) values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_chave, v_exp) returning id into v_id;
  insert into public.checkin_evento (sessao_id, tipo) values (v_id, 'identificado');
  return jsonb_build_object('ok', true, 'token', v_token, 'expira_em', v_exp);
end $$;

-- Passo 4: a Edge Function troca o token pelo id P… do paciente. Só service_role executa; o navegador nunca chama isto.
-- A identidade é conferida DE NOVO (se mudou depois da abertura, a sessão não serve).
create or replace function public.checkin_sessao_validar(p_token text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare s public.checkin_sessao; v_i public.klingo_identidade;
begin
  if public.checkin_modo() = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  select * into s from public.checkin_sessao where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if s.id is null or s.encerrada_em is not null then return jsonb_build_object('ok', false, 'motivo', 'invalida'); end if;
  if s.expira_em <= now() then return jsonb_build_object('ok', false, 'motivo', 'expirada'); end if;
  select * into v_i from public.klingo_identidade where chave = s.chave;
  if v_i.id is null or v_i.situacao <> 'confere' or v_i.tipo is distinct from 'definitivo' or v_i.klingo_id !~ '^P[0-9]+$' then
    return jsonb_build_object('ok', false, 'motivo', 'invalida');
  end if;
  update public.checkin_sessao set ultimo_uso_em = now() where id = s.id;
  return jsonb_build_object('ok', true, 'sessao', s.id, 'klingo_id', v_i.klingo_id, 'expira_em', s.expira_em);
end $$;

-- Registra o que aconteceu, SEM valores: só o tipo e os nomes dos campos (lista curta, só letras minúsculas e _).
create or replace function public.checkin_evento_gravar(p_token text, p_tipo text, p_campos text[] default '{}')
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); v_campos text[];
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  if p_tipo not in ('leitura', 'correcao', 'erro') then return jsonb_build_object('ok', false, 'motivo', 'tipo'); end if;
  v_campos := coalesce(array(select distinct c from unnest(coalesce(p_campos, '{}')) c where c ~ '^[a-z][a-z_]{0,39}$' limit 30), '{}');
  insert into public.checkin_evento (sessao_id, tipo, campos) values ((v ->> 'sessao')::uuid, p_tipo, v_campos);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.checkin_sessao_encerrar(p_token text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_id uuid;
begin
  update public.checkin_sessao set encerrada_em = now()
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and encerrada_em is null returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'motivo', 'invalida'); end if;
  insert into public.checkin_evento (sessao_id, tipo) values (v_id, 'encerrada');
  return jsonb_build_object('ok', true);
end $$;

-- Limpeza (ainda sem agendamento: ligar no cron só com o OK do dono). Sessões e tentativas somem em 1 dia; eventos (sem valores) em 180 dias.
create or replace function public.checkin_limpar()
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare a integer; b integer; c integer;
begin
  delete from public.checkin_sessao where expira_em < now() - interval '1 day'; get diagnostics a = row_count;
  delete from public.checkin_tentativa where em < now() - interval '1 day'; get diagnostics b = row_count;
  delete from public.checkin_evento where em < now() - interval '180 days'; get diagnostics c = row_count;
  return jsonb_build_object('sessoes', a, 'tentativas', b, 'eventos', c);
end $$;

-- Só service_role executa (a Edge Function). Nunca anon/authenticated.
revoke all on function public.checkin_modo(), public.checkin_tentativa(text, date), public.checkin_sessao_abrir(text, date), public.checkin_sessao_validar(text),
  public.checkin_evento_gravar(text, text, text[]), public.checkin_sessao_encerrar(text), public.checkin_limpar() from public, anon, authenticated;
grant execute on function public.checkin_modo(), public.checkin_tentativa(text, date), public.checkin_sessao_abrir(text, date), public.checkin_sessao_validar(text),
  public.checkin_evento_gravar(text, text, text[]), public.checkin_sessao_encerrar(text), public.checkin_limpar() to service_role;
