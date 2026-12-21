-- Checkin CSI — Fases 3 e 4, parte 2: filhos do responsável, gravação no Klingo, check-in pela API e fila de pendências da recepção.
-- Projeto Supabase: nrvuynjwcgwpjdptkiay (o mesmo do webchat). Pré-requisito: supabase/checkin-parte1-leitura.sql (já aplicada em 04/12/2026).
-- APLICADA NA PRODUÇÃO em 04/12/2026 (migração checkin_parte2_filhos_gravacao, com OK do dono). Tudo continua DESLIGADO por padrão (checkin_grava_klingo = nao, checkin_faz_checkin = nao).
--
-- FLUXOGRAMA
--   identificar (parte 1) → token de 15 min ligado a klingo_identidade.chave (hash de CPF + nascimento do RESPONSÁVEL)
--   checkin_filhos_listar(token)      → acha a conta do webchat (app_paciente) cujo hash de CPF+nascimento = chave da sessão e devolve os filhos (app_filho):
--                                       id, PRIMEIRO nome e nascimento. Nenhum CPF, telefone ou sobrenome vai ao navegador.
--   checkin_filho_dados(token, filho) → SÓ para a Edge Function: nome, nascimento, CPF (se houver) e celular do responsável, para achar o filho no Klingo
--   checkin_sessao_filho(token, filho, id P…) → a sessão passa a valer para o filho (só depois de a Edge Function conferir nome + nascimento no Klingo)
--   checkin_sessao_validar            → devolve o id P… de quem está em atendimento (o filho, se escolhido)
--   checkin_opcoes()                  → chaves de desligamento (grava / faz check-in / campos liberados)
--   checkin_operacao_iniciar/concluir → UMA escrita no Klingo por chave (clique duplo = uma gravação); motivo e códigos, sem dado pessoal
--   checkin_pendencia_registrar       → o que a recepção precisa terminar (nomes de campos e números de marcação; nunca valores)
--   checkin_pendencias_abertas/resolver → só equipe (admin, atendente)
--
-- POR QUE checkin_operacao E NÃO klingo_operacao: a klingo_operacao do webchat exige conversa_id e é varrida por klingo_operacao_vigiar/_concluir (motor do chat).
--   Misturar linhas do check-in ali pode quebrar a rotina do chat. A tabela abaixo segue o MESMO desenho (chave única, estado, código, sem dado pessoal).
--
-- Versão 1.0 — 04/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK (rodar em partes pequenas; a parte 1 volta com o rollback dela; checkin_sessao_validar e checkin_limpar voltam ao corpo da parte 1):
--   drop function if exists public.checkin_pendencia_resolver(uuid), public.checkin_pendencias_abertas(), public.checkin_pendencia_registrar(text, text[], text[]),
--     public.checkin_operacao_concluir(text, text, text, text, text, integer), public.checkin_operacao_iniciar(text, text, text, text[]),
--     public.checkin_opcoes(), public.checkin_sessao_filho(text, uuid, text), public.checkin_filho_dados(text, uuid), public.checkin_filhos_listar(text),
--     public.checkin_filho_da_conta(text, uuid);
--   drop table if exists public.checkin_pendencia, public.checkin_operacao;
--   alter table public.checkin_sessao drop column if exists filho_id, drop column if exists klingo_id_filho;
--   delete from public.config where chave = 'checkin_campos_gravaveis';

-- ---------------------------------------------------------------- chaves
-- checkin_campos_gravaveis: campos que a tela pode GRAVAR no Klingo (nomes com "_", separados por vírgula). Só o celular foi PROVADO (12/11/2026).
--   Acrescentar um campo só depois de provar na Fase 0 (PUT + leitura de volta). Campo fora da lista vai para a recepção (pendência).
insert into public.config (chave, valor) values ('checkin_campos_gravaveis', 'contato_celular') on conflict (chave) do nothing;

-- ---------------------------------------------------------------- sessão passa a poder valer para um filho
alter table public.checkin_sessao
  add column if not exists filho_id uuid,
  add column if not exists klingo_id_filho text check (klingo_id_filho is null or klingo_id_filho ~ '^P[0-9]+$');

-- ---------------------------------------------------------------- tabelas novas (só service_role; RLS ligada e sem política)
create table if not exists public.checkin_operacao (
  id uuid primary key default gen_random_uuid(),
  sessao_id uuid not null,
  tipo text not null check (tipo in ('atualizar_cadastro', 'checkin')),
  chave_idem text not null unique,
  estado text not null default 'executando' check (estado in ('executando', 'sucesso', 'falha', 'incerto')),
  campos text[] not null default '{}',                 -- NOMES de campos ou o número da marcação; nunca valores
  codigo text,                                         -- motivo técnico curto (ex.: nao_gravou, outra_data), sem dado pessoal
  http_status integer,
  tentativas integer not null default 1,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz
);
create index if not exists checkin_operacao_em_idx on public.checkin_operacao (criado_em);

create table if not exists public.checkin_pendencia (
  id uuid primary key default gen_random_uuid(),
  sessao_id uuid not null,
  filho boolean not null default false,                -- o atendimento era de um filho (a recepção sabe que o cadastro é da criança)
  campos text[] not null default '{}',                 -- campos que o paciente quis mudar e o Klingo não gravou
  marcacoes text[] not null default '{}',              -- números das marcações cuja chegada a recepção precisa registrar
  em timestamptz not null default now(),
  resolvida_em timestamptz
);
create index if not exists checkin_pendencia_aberta_idx on public.checkin_pendencia (em) where resolvida_em is null;

alter table public.checkin_operacao enable row level security;
alter table public.checkin_pendencia enable row level security;
revoke all on public.checkin_operacao, public.checkin_pendencia from anon, authenticated;
grant all on public.checkin_operacao, public.checkin_pendencia to service_role;

-- ---------------------------------------------------------------- ajudante interno: o filho é da conta do responsável desta sessão?
-- Devolve a linha de app_filho (+ telefone da conta) se o hash de CPF+nascimento do responsável bate com a chave da sessão; senão nada.
create or replace function public.checkin_filho_da_conta(p_chave text, p_filho uuid)
 returns table (id uuid, nome text, nascimento date, cpf text, telefone text)
 language sql stable security definer set search_path to ''
as $$
  select f.id, f.nome, f.nascimento, f.cpf, a.telefone
    from public.app_filho f join public.app_paciente a on a.id = f.responsavel_id
   where f.id = p_filho and f.removido_em is null and a.cpf is not null
     and public.klingo_hash(a.cpf || '|' || a.nascimento::text) = p_chave
$$;

-- ---------------------------------------------------------------- sessão: agora devolve o id P… de quem está em atendimento (o filho, se escolhido)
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
  return jsonb_build_object('ok', true, 'sessao', s.id, 'klingo_id', coalesce(s.klingo_id_filho, v_i.klingo_id), 'filho', s.filho_id is not null,
    'filho_id', s.filho_id, 'expira_em', s.expira_em);
end $$;

-- ---------------------------------------------------------------- filhos
create or replace function public.checkin_filhos_listar(p_token text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); s public.checkin_sessao;
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  select * into s from public.checkin_sessao where id = (v ->> 'sessao')::uuid;
  return jsonb_build_object('ok', true, 'filhos', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'nome', split_part(btrim(x.nome), ' ', 1), 'nascimento', x.nascimento) order by x.nascimento desc, x.nome)
      from (select distinct f.id, f.nome, f.nascimento
              from public.app_filho f join public.app_paciente a on a.id = f.responsavel_id
             where f.removido_em is null and a.cpf is not null and public.klingo_hash(a.cpf || '|' || a.nascimento::text) = s.chave
             limit 12) x), '[]'::jsonb));
end $$;

-- SÓ a Edge Function usa: dados do filho para achá-lo no Klingo (CPF próprio, ou celular do responsável + nascimento da criança).
create or replace function public.checkin_filho_dados(p_token text, p_filho uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); s public.checkin_sessao; f record;
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  select * into s from public.checkin_sessao where id = (v ->> 'sessao')::uuid;
  select * into f from public.checkin_filho_da_conta(s.chave, p_filho) limit 1;
  if f.id is null then return jsonb_build_object('ok', false, 'motivo', 'filho'); end if;
  return jsonb_build_object('ok', true, 'nome', f.nome, 'nascimento', f.nascimento, 'cpf', f.cpf, 'telefone', f.telefone);
end $$;

-- p_filho nulo = volta para o próprio responsável. Com filho: só vale com o id P… que a Edge Function já conferiu (nome + nascimento) no Klingo.
create or replace function public.checkin_sessao_filho(p_token text, p_filho uuid, p_klingo_id text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); s public.checkin_sessao; f record;
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  select * into s from public.checkin_sessao where id = (v ->> 'sessao')::uuid;
  if p_filho is null then
    update public.checkin_sessao set filho_id = null, klingo_id_filho = null where id = s.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into f from public.checkin_filho_da_conta(s.chave, p_filho) limit 1;
  if f.id is null or coalesce(p_klingo_id, '') !~ '^P[0-9]+$' then return jsonb_build_object('ok', false, 'motivo', 'filho'); end if;
  update public.checkin_sessao set filho_id = p_filho, klingo_id_filho = p_klingo_id where id = s.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- chaves de desligamento, lidas pela Edge Function
create or replace function public.checkin_opcoes()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'modo', public.checkin_modo(),
    'grava', case lower(btrim(public.klingo_cfg('checkin_grava_klingo', 'nao'))) when 'direto' then 'direto' when 'aprovacao' then 'aprovacao' else 'nao' end,
    'faz_checkin', case lower(btrim(public.klingo_cfg('checkin_faz_checkin', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'campos', coalesce(array(select c from unnest(string_to_array(regexp_replace(lower(public.klingo_cfg('checkin_campos_gravaveis', '')), '[^a-z_,]', '', 'g'), ',')) c where c ~ '^[a-z]+_[a-z]+$'), '{}'))
$$;

-- ---------------------------------------------------------------- uma escrita por chave
-- Devolve nova=true só para quem pode chamar o Klingo AGORA. Já existe sucesso, execução em andamento ou resultado incerto → nova=false (nunca repete um POST que pode ter dado certo).
-- Só 'falha' (o Klingo recusou com certeza) pode ser tentada de novo.
create or replace function public.checkin_operacao_iniciar(p_token text, p_tipo text, p_alvo text, p_campos text[] default '{}')
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); v_chave text; v_id uuid; v_estado text; v_campos text[];
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  if p_tipo not in ('atualizar_cadastro', 'checkin') then return jsonb_build_object('ok', false, 'motivo', 'tipo'); end if;
  v_chave := p_tipo || ':' || (v ->> 'sessao') || ':' || coalesce(nullif(v ->> 'filho_id', ''), 'eu') || ':' || left(coalesce(p_alvo, ''), 40);
  v_campos := coalesce(array(select distinct c from unnest(coalesce(p_campos, '{}')) c where c ~ '^[a-z0-9_]{1,40}$' limit 30), '{}');
  insert into public.checkin_operacao (sessao_id, tipo, chave_idem, campos) values ((v ->> 'sessao')::uuid, p_tipo, v_chave, v_campos)
    on conflict (chave_idem) do nothing returning id into v_id;
  if v_id is not null then return jsonb_build_object('ok', true, 'nova', true); end if;
  select estado into v_estado from public.checkin_operacao where chave_idem = v_chave;
  if v_estado = 'falha' then
    update public.checkin_operacao set estado = 'executando', tentativas = tentativas + 1, campos = v_campos, codigo = null, http_status = null, concluido_em = null where chave_idem = v_chave and estado = 'falha';
    return jsonb_build_object('ok', true, 'nova', true);
  end if;
  return jsonb_build_object('ok', true, 'nova', false, 'estado', v_estado);
end $$;

create or replace function public.checkin_operacao_concluir(p_token text, p_tipo text, p_alvo text, p_estado text, p_codigo text default null, p_http integer default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); v_chave text;
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  if p_estado not in ('sucesso', 'falha', 'incerto') or p_tipo not in ('atualizar_cadastro', 'checkin') then return jsonb_build_object('ok', false, 'motivo', 'tipo'); end if;
  v_chave := p_tipo || ':' || (v ->> 'sessao') || ':' || coalesce(nullif(v ->> 'filho_id', ''), 'eu') || ':' || left(coalesce(p_alvo, ''), 40);
  update public.checkin_operacao set estado = p_estado, codigo = left(regexp_replace(coalesce(p_codigo, ''), '[^a-z0-9_]', '', 'g'), 40), http_status = p_http, concluido_em = now()
   where chave_idem = v_chave and estado = 'executando';
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- pendências da recepção (nomes de campos e números de marcação; nunca valores)
create or replace function public.checkin_pendencia_registrar(p_token text, p_campos text[] default '{}', p_marcacoes text[] default '{}')
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v jsonb := public.checkin_sessao_validar(p_token); v_campos text[]; v_m text[];
begin
  if (v ->> 'ok') is distinct from 'true' then return v; end if;
  v_campos := coalesce(array(select distinct c from unnest(coalesce(p_campos, '{}')) c where c ~ '^[a-z][a-z_]{0,39}$' limit 30), '{}');
  v_m := coalesce(array(select distinct c from unnest(coalesce(p_marcacoes, '{}')) c where c ~ '^[0-9]{1,12}$' limit 20), '{}');
  if cardinality(v_campos) = 0 and cardinality(v_m) = 0 then return jsonb_build_object('ok', true, 'registrada', false); end if;
  insert into public.checkin_pendencia (sessao_id, filho, campos, marcacoes) values ((v ->> 'sessao')::uuid, (v ->> 'filho') = 'true', v_campos, v_m);
  return jsonb_build_object('ok', true, 'registrada', true);
end $$;

-- Equipe (painel do webchat): pendências abertas das últimas 24 h. Sem nome de paciente: a recepção acha a pessoa pelo número da marcação.
create or replace function public.checkin_pendencias_abertas()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if coalesce((select public.papel_atual()), '') not in ('admin', 'atendente') then raise exception 'Somente a equipe.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'em', p.em, 'filho', p.filho, 'campos', p.campos, 'marcacoes', p.marcacoes) order by p.em)
                     from public.checkin_pendencia p where p.resolvida_em is null and p.em > now() - interval '24 hours'), '[]'::jsonb);
end $$;

create or replace function public.checkin_pendencia_resolver(p_id uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
begin
  if coalesce((select public.papel_atual()), '') not in ('admin', 'atendente') then raise exception 'Somente a equipe.' using errcode = '42501'; end if;
  update public.checkin_pendencia set resolvida_em = now() where id = p_id and resolvida_em is null;
  return jsonb_build_object('ok', found);
end $$;

-- Limpeza: agora também as operações e pendências (sem valores; 180 dias).
create or replace function public.checkin_limpar()
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare a integer; b integer; c integer; d integer; e integer;
begin
  delete from public.checkin_sessao where expira_em < now() - interval '1 day'; get diagnostics a = row_count;
  delete from public.checkin_tentativa where em < now() - interval '1 day'; get diagnostics b = row_count;
  delete from public.checkin_evento where em < now() - interval '180 days'; get diagnostics c = row_count;
  delete from public.checkin_operacao where criado_em < now() - interval '180 days'; get diagnostics d = row_count;
  delete from public.checkin_pendencia where em < now() - interval '180 days'; get diagnostics e = row_count;
  return jsonb_build_object('sessoes', a, 'tentativas', b, 'eventos', c, 'operacoes', d, 'pendencias', e);
end $$;

-- Permissões: service_role executa tudo; só as duas de equipe também para authenticated (e elas conferem o papel).
revoke all on function public.checkin_filho_da_conta(text, uuid), public.checkin_filhos_listar(text), public.checkin_filho_dados(text, uuid), public.checkin_sessao_filho(text, uuid, text),
  public.checkin_opcoes(), public.checkin_operacao_iniciar(text, text, text, text[]), public.checkin_operacao_concluir(text, text, text, text, text, integer),
  public.checkin_pendencia_registrar(text, text[], text[]), public.checkin_pendencias_abertas(), public.checkin_pendencia_resolver(uuid),
  public.checkin_sessao_validar(text), public.checkin_limpar() from public, anon, authenticated;
grant execute on function public.checkin_filho_da_conta(text, uuid), public.checkin_filhos_listar(text), public.checkin_filho_dados(text, uuid), public.checkin_sessao_filho(text, uuid, text),
  public.checkin_opcoes(), public.checkin_operacao_iniciar(text, text, text, text[]), public.checkin_operacao_concluir(text, text, text, text, text, integer),
  public.checkin_pendencia_registrar(text, text[], text[]), public.checkin_pendencias_abertas(), public.checkin_pendencia_resolver(uuid),
  public.checkin_sessao_validar(text), public.checkin_limpar() to service_role;
grant execute on function public.checkin_pendencias_abertas(), public.checkin_pendencia_resolver(uuid) to authenticated;
