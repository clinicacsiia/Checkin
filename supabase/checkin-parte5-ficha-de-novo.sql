-- Checkin parte 5: quem já enviou a ficha e volta não preenche tudo de novo.
-- FLUXOGRAMA: entrada (CPF + nascimento) -> validação (limite de tentativas por CPF e no total) -> lógica (ficha "não sou paciente" ainda aberta?)
--   -> saída {achou, senha de hoje}. Completar: acrescenta fotos e/ou troca o celular. NUNCA devolve os dados ou as fotos já enviados.
-- Só a Edge Function checkin-klingo (service_role) chama. O id da ficha não sai da função.
-- Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
-- ROLLBACK: drop function if exists public.checkin_ficha_email(uuid, text), public.checkin_ficha_achar(text, text), public.checkin_ficha_completar(uuid, text, text[]); drop table if exists public.checkin_ficha_tentativa;

create table if not exists public.checkin_ficha_tentativa (chave text not null, quando timestamptz not null default now());
alter table public.checkin_ficha_tentativa enable row level security;
revoke all on public.checkin_ficha_tentativa from public, anon, authenticated;

-- 8 consultas por CPF e 300 no total a cada 15 min (CPF e nascimento são fáceis de descobrir).
create or replace function public.checkin_ficha_achar(p_cpf text, p_nasc text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_chave text := public.klingo_hash(p_cpf); r public.checkin_ficha%rowtype;
begin
  if lower(btrim(public.klingo_cfg('checkin_ficha', 'nao'))) <> 'sim' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  perform pg_advisory_xact_lock(hashtext('checkin_ficha_achar'));
  delete from public.checkin_ficha_tentativa where quando < now() - interval '1 day';
  if (select count(*) from public.checkin_ficha_tentativa where chave = v_chave and quando > now() - interval '15 minutes') >= 8
     or (select count(*) from public.checkin_ficha_tentativa where quando > now() - interval '15 minutes') >= 300 then
    return jsonb_build_object('ok', false, 'motivo', 'limite');
  end if;
  insert into public.checkin_ficha_tentativa (chave) values (v_chave);
  select * into r from public.checkin_ficha
   where tipo = 'nao_paciente' and status <> 'concluida' and criada_em > now() - interval '7 days'
     and dados->>'cpf' = p_cpf and dados->>'nascimento' = p_nasc
   order by criada_em desc limit 1;
  if r.id is null then return jsonb_build_object('ok', true, 'achou', false); end if;
  return jsonb_build_object('ok', true, 'achou', true, 'id', r.id,
    'senha', case when (r.criada_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date then r.senha end);
end $$;

-- Acrescenta fotos (teto de 20 na ficha) e, se veio, troca o celular (o WhatsApp acompanha se era o mesmo número).
create or replace function public.checkin_ficha_completar(p_id uuid, p_celular text, p_arquivos text[])
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare r public.checkin_ficha%rowtype;
begin
  if coalesce(p_celular, '') <> '' and p_celular !~ '^[0-9]{11}$' then return jsonb_build_object('ok', false, 'motivo', 'formato'); end if;
  select * into r from public.checkin_ficha where id = p_id for update;
  if r.id is null or r.status = 'concluida' then return jsonb_build_object('ok', false, 'motivo', 'nao_existe'); end if;
  if cardinality(r.arquivos) + cardinality(coalesce(p_arquivos, '{}')) > 20 then return jsonb_build_object('ok', false, 'motivo', 'limite'); end if;
  update public.checkin_ficha set arquivos = arquivos || coalesce(p_arquivos, '{}'),
    dados = case when coalesce(p_celular, '') = '' then dados
      else dados || jsonb_build_object('celular', p_celular) || case when dados->>'whatsapp' = dados->>'celular' then jsonb_build_object('whatsapp', p_celular) else '{}'::jsonb end end
   where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.checkin_ficha_achar(text, text), public.checkin_ficha_completar(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.checkin_ficha_achar(text, text), public.checkin_ficha_completar(uuid, text, text[]) to service_role;

-- E-mail corrigido pela própria pessoa (ficha ainda aberta).
create or replace function public.checkin_ficha_email(p_id uuid, p_email text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
begin
  if coalesce(p_email, '') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$' or length(p_email) > 190 then return jsonb_build_object('ok', false, 'motivo', 'formato'); end if;
  update public.checkin_ficha set dados = dados || jsonb_build_object('email', p_email) where id = p_id and status <> 'concluida';
  return jsonb_build_object('ok', found);
end $$;
revoke all on function public.checkin_ficha_email(uuid, text) from public, anon, authenticated;
grant execute on function public.checkin_ficha_email(uuid, text) to service_role;
