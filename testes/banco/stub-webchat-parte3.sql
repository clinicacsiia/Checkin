-- Stub MÍNIMO da fila do "Minha vez" (webchat), com a mesma estrutura da produção em 21/12/2026. Só para o teste local da parte 3. Dados inventados.
create table public.fila_chegada (
  id uuid primary key default gen_random_uuid(), conta_id uuid, paciente_id uuid,
  nome text not null check (char_length(btrim(nome)) between 1 and 120), senha integer not null,
  status text not null default 'aguardando' check (status in ('aguardando', 'chamado', 'atendido', 'cancelado')),
  origem text not null default 'paciente' check (origem in ('paciente', 'recepcao')),
  chegou_em timestamptz not null default now(), chamado_em timestamptz, concluido_em timestamptz,
  email text, telefone text, pede_senha boolean not null default false, ticket uuid not null default gen_random_uuid());
create function public.fila_dia(p timestamptz) returns date language sql immutable set search_path to '' as $$ select (p at time zone 'America/Sao_Paulo')::date $$;
create function public.fone_digitos(t text) returns text language sql immutable set search_path to '' as $$
  select case when length(d) in (10, 11) then d end
  from (select case when length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) in (12, 13) and left(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 2) = '55'
                    then substr(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 3) else regexp_replace(coalesce(t, ''), '\D', '', 'g') end) q(d) $$;
create function public.fone_chave(t text) returns text language sql immutable set search_path to '' as $$
  select case when d = '' then null when length(d) = 11 and substr(d, 3, 1) = '9' then substr(d, 1, 2) || substr(d, 4) else right(d, 10) end
  from (select case when length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) >= 12 and left(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 2) = '55'
                    then substr(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 3) else regexp_replace(coalesce(t, ''), '\D', '', 'g') end) q(d) $$;
create function public.fila_equipe_ok() returns void language plpgsql stable set search_path to '' as $$
begin if coalesce((select public.papel_atual()), '') not in ('admin', 'atendente') then raise exception 'Só a equipe de atendimento pode mexer na fila.' using errcode = '42501'; end if; end $$;
-- Corpo ORIGINAL do webchat (fila única), para provar que a parte 3 o substitui sem quebrar as linhas antigas.
create function public.fila_posicao(p_id uuid) returns integer language sql stable security definer set search_path to '' as $$
  select 1 + count(*)::int from public.fila_chegada o, public.fila_chegada m
   where m.id = p_id and o.status = 'aguardando' and public.fila_dia(o.chegou_em) = public.fila_dia(m.chegou_em) and (o.chegou_em, o.id) < (m.chegou_em, m.id) $$;
create function public.fila_chamar_proximo() returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  perform public.fila_equipe_ok();
  select id into v_id from public.fila_chegada where status = 'aguardando' and public.fila_dia(chegou_em) = public.fila_dia(now()) order by chegou_em, id limit 1 for update skip locked;
  if v_id is null then return null; end if;
  update public.fila_chegada set status = 'chamado', chamado_em = now() where id = v_id;
  return v_id;
end $$;
