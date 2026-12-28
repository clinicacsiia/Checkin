-- Checkin CSI — parte 4: FICHAS para a recepção ("Não sou paciente" + fotos do pedido médico e da carteirinha) e o painel /painel.
-- Projeto Supabase: nrvuynjwcgwpjdptkiay (o mesmo do webchat). Pré-requisitos: partes 1 a 3.
-- NÃO APLICADA NA PRODUÇÃO. Só o dono manda aplicar. Depois de aplicada continua DESLIGADA: checkin_ficha = nao.
--
-- FLUXOGRAMA
--   Edge Function checkin-klingo (service_role): checkin_ficha_criar -> sobe as fotos no bucket PRIVADO checkin-docs/<id>/ -> checkin_ficha_anexar
--       (falhou o envio das fotos? checkin_ficha_descartar). A cada envio apaga o que venceu: checkin_ficha_vencidas -> apaga fotos -> checkin_ficha_apagar.
--   Painel /painel: funcionário digita CPF + nascimento -> Edge Function checkin-painel: checkin_painel_tentativa -> confere no relatório #15662 do Klingo ->
--       checkin_painel_abrir (token de 8 h) -> checkin_ficha_listar/pegar/salvar/concluir(quem = hash do CPF). Todas só service_role.
--       O banco guarda só o hash do CPF e o primeiro nome do funcionário.
--
-- LGPD: dado digitado pela própria pessoa para a recepção cadastrar. Some sozinho: concluída há mais de 1 dia ou criada há mais de 7 dias.
--       De quem já é paciente a ficha guarda só nome, contato, números das marcações e as fotos (nada mais do Klingo).
--
-- Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK (em partes pequenas; antes, apague as fotos pelo painel do Storage):
--   drop function if exists public.checkin_ficha_criar(text, jsonb), public.checkin_ficha_anexar(uuid, text[], integer), public.checkin_ficha_descartar(uuid),
--     public.checkin_ficha_vencidas(), public.checkin_ficha_apagar(uuid[]), public.checkin_ficha_listar(text), public.checkin_ficha_pegar(uuid, text, text, boolean),
--     public.checkin_ficha_salvar(uuid, text, jsonb), public.checkin_ficha_concluir(uuid, text), public.checkin_painel_tentativa(text), public.checkin_painel_abrir(text, text),
--     public.checkin_painel_sessao(text), public.checkin_painel_sair(text);
--   drop table if exists public.checkin_ficha, public.checkin_painel_sessao, public.checkin_painel_tentativa;
--   delete from public.config where chave in ('checkin_ficha', 'checkin_ficha_max_dia');
--   -- checkin_opcoes(): rodar de novo o create or replace da parte 3.

insert into public.config (chave, valor) values ('checkin_ficha', 'nao'), ('checkin_ficha_max_dia', '150') on conflict (chave) do nothing;

create table if not exists public.checkin_ficha (
  id uuid primary key default gen_random_uuid(),
  criada_em timestamptz not null default now(),
  tipo text not null check (tipo in ('nao_paciente', 'paciente')),
  status text not null default 'nova' check (status in ('nova', 'em_atendimento', 'concluida')),
  dados jsonb not null,
  arquivos text[] not null default '{}',
  senha integer,
  pego_por text, pego_nome text, pego_em timestamptz, concluida_em timestamptz
);
alter table public.checkin_ficha enable row level security;   -- sem política: ninguém lê direto, só pelas funções abaixo
revoke all on public.checkin_ficha from public, anon, authenticated;

create or replace function public.checkin_opcoes()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'modo', public.checkin_modo(),
    'grava', case lower(btrim(public.klingo_cfg('checkin_grava_klingo', 'nao'))) when 'direto' then 'direto' when 'aprovacao' then 'aprovacao' else 'nao' end,
    'faz_checkin', case lower(btrim(public.klingo_cfg('checkin_faz_checkin', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'fila', case lower(btrim(public.klingo_cfg('checkin_fila', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'ficha', case lower(btrim(public.klingo_cfg('checkin_ficha', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'campos', coalesce(array(select c from unnest(string_to_array(regexp_replace(lower(public.klingo_cfg('checkin_campos_gravaveis', '')), '[^a-z_,]', '', 'g'), ',')) c where c ~ '^[a-z]+_[a-z]+$'), '{}'))
$$;

-- ---------------------------------------------------------------- a Edge Function (service_role)
create or replace function public.checkin_ficha_criar(p_tipo text, p_dados jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_max int; v_id uuid; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if lower(btrim(public.klingo_cfg('checkin_ficha', 'nao'))) <> 'sim' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  if p_tipo not in ('nao_paciente', 'paciente') or jsonb_typeof(p_dados) <> 'object' or length(p_dados::text) > 4000
     or char_length(coalesce(p_dados->>'nome', '')) not between 3 and 120 or coalesce(p_dados->>'celular', '') !~ '^[0-9]{10,11}$' then
    return jsonb_build_object('ok', false, 'motivo', 'formato');
  end if;
  perform pg_advisory_xact_lock(hashtext('checkin_ficha'));
  select coalesce(nullif(valor, '')::int, 150) into v_max from public.config where chave = 'checkin_ficha_max_dia';
  if (select count(*) from public.checkin_ficha where (criada_em at time zone 'America/Sao_Paulo')::date = v_hoje) >= coalesce(v_max, 150)
     or (select count(*) from public.checkin_ficha where (criada_em at time zone 'America/Sao_Paulo')::date = v_hoje and dados->>'celular' = p_dados->>'celular') >= 5 then
    return jsonb_build_object('ok', false, 'motivo', 'limite');
  end if;
  insert into public.checkin_ficha (tipo, dados) values (p_tipo, p_dados) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.checkin_ficha_anexar(p_id uuid, p_arquivos text[], p_senha integer)
 returns jsonb language sql security definer set search_path to ''
as $$
  with u as (update public.checkin_ficha set arquivos = coalesce(p_arquivos, '{}'), senha = p_senha where id = p_id returning 1)
  select jsonb_build_object('ok', exists (select 1 from u))
$$;

create or replace function public.checkin_ficha_descartar(p_id uuid)
 returns void language sql security definer set search_path to ''
as $$ delete from public.checkin_ficha where id = p_id and status = 'nova' $$;

create or replace function public.checkin_ficha_vencidas()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'arquivos', arquivos)), '[]'::jsonb) from (
    select id, arquivos from public.checkin_ficha
     where criada_em < now() - interval '7 days' or (status = 'concluida' and concluida_em < now() - interval '1 day')
     order by criada_em limit 50) z
$$;

create or replace function public.checkin_ficha_apagar(p_ids uuid[])
 returns void language sql security definer set search_path to ''
as $$
  delete from public.checkin_ficha where id = any(p_ids)
     and (criada_em < now() - interval '7 days' or (status = 'concluida' and concluida_em < now() - interval '1 day'))
$$;

-- ---------------------------------------------------------------- login do painel (CPF + nascimento conferidos pela Edge Function no relatório do Klingo)
create table if not exists public.checkin_painel_sessao (token_hash text primary key, quem text not null, nome text not null, vence timestamptz not null);
create table if not exists public.checkin_painel_tentativa (chave text not null, quando timestamptz not null default now());
alter table public.checkin_painel_sessao enable row level security;
alter table public.checkin_painel_tentativa enable row level security;
revoke all on public.checkin_painel_sessao, public.checkin_painel_tentativa from public, anon, authenticated;

-- 5 tentativas por CPF e 60 no total a cada 15 min (CPF e nascimento são fáceis de descobrir: não dá para deixar adivinhar).
create or replace function public.checkin_painel_tentativa(p_cpf text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_chave text := public.klingo_hash(p_cpf);
begin
  perform pg_advisory_xact_lock(hashtext('checkin_painel'));
  delete from public.checkin_painel_tentativa where quando < now() - interval '1 day';
  if (select count(*) from public.checkin_painel_tentativa where chave = v_chave and quando > now() - interval '15 minutes') >= 5
     or (select count(*) from public.checkin_painel_tentativa where quando > now() - interval '15 minutes') >= 60 then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.checkin_painel_tentativa (chave) values (v_chave);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.checkin_painel_abrir(p_cpf text, p_nome text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from public.checkin_painel_sessao where vence < now();
  insert into public.checkin_painel_sessao values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), public.klingo_hash(p_cpf), left(p_nome, 40), now() + interval '8 hours');
  return jsonb_build_object('ok', true, 'token', v_token);
end $$;

create or replace function public.checkin_painel_sessao(p_token text)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select coalesce((select jsonb_build_object('ok', true, 'quem', quem, 'nome', nome) from public.checkin_painel_sessao
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and vence > now()), jsonb_build_object('ok', false))
$$;

create or replace function public.checkin_painel_sair(p_token text)
 returns void language sql security definer set search_path to ''
as $$ delete from public.checkin_painel_sessao where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') $$;

-- ---------------------------------------------------------------- o painel (só a Edge Function, depois de conferir a sessão)
create or replace function public.checkin_ficha_listar(p_quem text)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'status', status, 'dados', dados, 'arquivos', arquivos, 'senha', senha,
            'criada_em', criada_em, 'minha', coalesce(pego_por = p_quem, false), 'quem', pego_nome) order by (status = 'concluida'), criada_em)
     from public.checkin_ficha
    where criada_em > now() - interval '7 days' and (status <> 'concluida' or concluida_em > now() - interval '1 day')), '[]'::jsonb)
$$;

-- Pegar: só uma pessoa por vez. p_forcar = assumir a de outra pessoa (a tela pergunta antes).
create or replace function public.checkin_ficha_pegar(p_id uuid, p_quem text, p_nome text, p_forcar boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare r public.checkin_ficha%rowtype;
begin
  select * into r from public.checkin_ficha where id = p_id for update;
  if r.id is null or r.status = 'concluida' then return jsonb_build_object('ok', false, 'motivo', 'nao_existe'); end if;
  if r.pego_por is not null and r.pego_por <> p_quem and not coalesce(p_forcar, false) then return jsonb_build_object('ok', false, 'motivo', 'de_outra_pessoa'); end if;
  update public.checkin_ficha set status = 'em_atendimento', pego_por = p_quem, pego_nome = p_nome, pego_em = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.checkin_ficha_salvar(p_id uuid, p_quem text, p_dados jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_n int;
begin
  if jsonb_typeof(p_dados) <> 'object' or length(p_dados::text) > 4000 then return jsonb_build_object('ok', false, 'motivo', 'formato'); end if;
  update public.checkin_ficha set dados = dados || p_dados where id = p_id and pego_por = p_quem and status = 'em_atendimento';
  get diagnostics v_n = row_count;
  return case when v_n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'motivo', 'pegue_primeiro') end;
end $$;

create or replace function public.checkin_ficha_concluir(p_id uuid, p_quem text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_arq text[];
begin
  update public.checkin_ficha set status = 'concluida', concluida_em = now() where id = p_id and pego_por = p_quem and status = 'em_atendimento' returning arquivos into v_arq;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'pegue_primeiro'); end if;
  return jsonb_build_object('ok', true, 'arquivos', to_jsonb(v_arq));
end $$;

do $$ declare f text; begin
  foreach f in array array['checkin_opcoes()', 'checkin_ficha_criar(text, jsonb)', 'checkin_ficha_anexar(uuid, text[], integer)', 'checkin_ficha_descartar(uuid)',
    'checkin_ficha_vencidas()', 'checkin_ficha_apagar(uuid[])', 'checkin_ficha_listar(text)', 'checkin_ficha_pegar(uuid, text, text, boolean)', 'checkin_ficha_salvar(uuid, text, jsonb)',
    'checkin_ficha_concluir(uuid, text)', 'checkin_painel_tentativa(text)', 'checkin_painel_abrir(text, text)', 'checkin_painel_sessao(text)', 'checkin_painel_sair(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- fotos: bucket PRIVADO sem política; só as Edge Functions gravam, leem (link de 5 min) e apagam
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkin-docs', 'checkin-docs', false, 1600000, array['image/jpeg']) on conflict (id) do nothing;
