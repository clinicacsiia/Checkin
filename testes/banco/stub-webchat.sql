create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create table public.config(chave text primary key, valor text not null default '');
create function public.klingo_cfg(p text, d text default '') returns text language sql stable as $$ select coalesce((select valor from public.config where chave=p), d) $$;
create function public.klingo_hash(t text) returns text language sql stable as $$ select md5('sal'||t) $$;
create table public.klingo_identidade(id uuid default gen_random_uuid(), chave text unique, tipo text, klingo_id text, situacao text, conferido_em timestamptz default now());
CREATE OR REPLACE FUNCTION public.fluxo_cpf_ok(p text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g'); s int; r int; i int;
begin
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(d, i, 1)::int * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(d, 10, 1)::int then return false; end if;
  s := 0; for i in 1..10 loop s := s + substr(d, i, 1)::int * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = substr(d, 11, 1)::int;
end $function$;

