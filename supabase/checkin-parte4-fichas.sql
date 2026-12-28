-- Checkin CSI — parte 4: FICHAS para a recepção ("Não sou paciente" + fotos do pedido médico e da carteirinha) e o painel /painel.
-- Projeto Supabase: nrvuynjwcgwpjdptkiay (o mesmo do webchat). Pré-requisitos: partes 1 a 3 e a tabela public.agentes (papel_atual) do webchat.
-- NÃO APLICADA NA PRODUÇÃO. Só o dono manda aplicar. Depois de aplicada continua DESLIGADA: checkin_ficha = nao.
--
-- FLUXOGRAMA
--   Edge Function checkin-klingo (service_role): checkin_ficha_criar -> sobe as fotos no bucket PRIVADO checkin-docs/<id>/ -> checkin_ficha_anexar
--       (falhou o envio das fotos? checkin_ficha_descartar). A cada envio apaga o que venceu: checkin_ficha_vencidas -> apaga fotos -> checkin_ficha_apagar.
--   Painel /painel (atendente logado): checkin_ficha_listar -> checkin_ficha_pegar -> checkin_ficha_salvar -> checkin_ficha_concluir (e apaga as fotos).
--
-- LGPD: dado digitado pela própria pessoa para a recepção cadastrar. Some sozinho: concluída há mais de 1 dia ou criada há mais de 7 dias.
--       De quem já é paciente a ficha guarda só nome, contato, números das marcações e as fotos (nada mais do Klingo).
--
-- Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK (em partes pequenas; antes, apague as fotos pelo painel do Storage):
--   drop policy if exists checkin_docs_ler on storage.objects; drop policy if exists checkin_docs_apagar on storage.objects;
--   drop function if exists public.checkin_ficha_criar(text, jsonb), public.checkin_ficha_anexar(uuid, text[], integer), public.checkin_ficha_descartar(uuid),
--     public.checkin_ficha_vencidas(), public.checkin_ficha_apagar(uuid[]), public.checkin_ficha_listar(), public.checkin_ficha_pegar(uuid, boolean),
--     public.checkin_ficha_salvar(uuid, jsonb), public.checkin_ficha_concluir(uuid);
--   drop table if exists public.checkin_ficha;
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
  pego_por uuid, pego_em timestamptz, concluida_em timestamptz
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

-- ---------------------------------------------------------------- o painel (só equipe)
create or replace function public.checkin_ficha_listar()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  perform public.fila_equipe_ok();
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'tipo', f.tipo, 'status', f.status, 'dados', f.dados, 'arquivos', f.arquivos, 'senha', f.senha,
            'criada_em', f.criada_em, 'minha', f.pego_por = (select auth.uid()), 'quem', a.nome) order by (f.status = 'concluida'), f.criada_em)
     from public.checkin_ficha f left join public.agentes a on a.id = f.pego_por
    where f.criada_em > now() - interval '7 days' and (f.status <> 'concluida' or f.concluida_em > now() - interval '1 day')), '[]'::jsonb);
end $$;

-- Pegar: só uma atendente por vez. p_forcar = assumir a de outra pessoa (a tela pergunta antes).
create or replace function public.checkin_ficha_pegar(p_id uuid, p_forcar boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare r public.checkin_ficha%rowtype;
begin
  perform public.fila_equipe_ok();
  select * into r from public.checkin_ficha where id = p_id for update;
  if r.id is null or r.status = 'concluida' then return jsonb_build_object('ok', false, 'motivo', 'nao_existe'); end if;
  if r.pego_por is not null and r.pego_por <> (select auth.uid()) and not coalesce(p_forcar, false) then return jsonb_build_object('ok', false, 'motivo', 'de_outra_pessoa'); end if;
  update public.checkin_ficha set status = 'em_atendimento', pego_por = (select auth.uid()), pego_em = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.checkin_ficha_salvar(p_id uuid, p_dados jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_n int;
begin
  perform public.fila_equipe_ok();
  if jsonb_typeof(p_dados) <> 'object' or length(p_dados::text) > 4000 then return jsonb_build_object('ok', false, 'motivo', 'formato'); end if;
  update public.checkin_ficha set dados = dados || p_dados where id = p_id and pego_por = (select auth.uid()) and status = 'em_atendimento';
  get diagnostics v_n = row_count;
  return case when v_n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'motivo', 'pegue_primeiro') end;
end $$;

create or replace function public.checkin_ficha_concluir(p_id uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_arq text[];
begin
  perform public.fila_equipe_ok();
  update public.checkin_ficha set status = 'concluida', concluida_em = now() where id = p_id and pego_por = (select auth.uid()) and status = 'em_atendimento' returning arquivos into v_arq;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'pegue_primeiro'); end if;
  return jsonb_build_object('ok', true, 'arquivos', to_jsonb(v_arq));
end $$;

revoke all on function public.checkin_opcoes(), public.checkin_ficha_criar(text, jsonb), public.checkin_ficha_anexar(uuid, text[], integer), public.checkin_ficha_descartar(uuid),
  public.checkin_ficha_vencidas(), public.checkin_ficha_apagar(uuid[]), public.checkin_ficha_listar(), public.checkin_ficha_pegar(uuid, boolean),
  public.checkin_ficha_salvar(uuid, jsonb), public.checkin_ficha_concluir(uuid) from public, anon, authenticated;
grant execute on function public.checkin_opcoes(), public.checkin_ficha_criar(text, jsonb), public.checkin_ficha_anexar(uuid, text[], integer), public.checkin_ficha_descartar(uuid),
  public.checkin_ficha_vencidas(), public.checkin_ficha_apagar(uuid[]) to service_role;
grant execute on function public.checkin_ficha_listar(), public.checkin_ficha_pegar(uuid, boolean), public.checkin_ficha_salvar(uuid, jsonb), public.checkin_ficha_concluir(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- fotos: bucket PRIVADO; só a equipe lê e apaga; quem grava é a Edge Function
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkin-docs', 'checkin-docs', false, 1600000, array['image/jpeg']) on conflict (id) do nothing;
do $$ begin
  create policy checkin_docs_ler on storage.objects for select to authenticated using (bucket_id = 'checkin-docs' and public.papel_atual() in ('admin', 'atendente'));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy checkin_docs_apagar on storage.objects for delete to authenticated using (bucket_id = 'checkin-docs' and public.papel_atual() in ('admin', 'atendente'));
exception when duplicate_object then null; end $$;
