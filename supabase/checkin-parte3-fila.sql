-- Checkin CSI — parte 3: DUAS FILAS de chegada (com marcação e sem marcação), senha, WhatsApp e assunto.
-- Projeto Supabase: nrvuynjwcgwpjdptkiay (o mesmo do webchat). Pré-requisitos: partes 1 e 2 (já aplicadas) e a tabela public.fila_chegada do "Minha vez" (webchat).
-- NÃO APLICADA NA PRODUÇÃO (escrita e testada em Postgres 16 local, testes/banco/). Só o dono manda aplicar. Depois de aplicada continua DESLIGADA: checkin_fila = nao.
--
-- FLUXOGRAMA
--   Edge Function checkin-klingo (service_role)
--     ├─ porta "tenho marcação": depois do check-in, chama checkin_fila_entrar('com_marcacao', nome lido do Klingo, contato, hora da marcação)
--     └─ porta "vim sem marcação": chama checkin_fila_entrar('sem_marcacao', nome, contato, assunto da lista fechada)
--   checkin_fila_entrar → UMA linha em public.fila_chegada (a MESMA fila do "Minha vez": mesma senha do dia, mesmo painel, mesmos avisos), com tipo da fila.
--       Já está esperando hoje (mesmo nome + mesmo telefone)? devolve a MESMA senha (dois toques = uma entrada). Limite por dia (checkin_fila_max_dia).
--   fila_posicao (substituída) → a posição passa a contar só a fila do mesmo tipo. Linhas antigas são todas 'sem_marcacao': nada muda para elas.
--   checkin_fila_listar() / checkin_fila_chamar_proximo(tipo) → só equipe (admin, atendente): as duas filas e o botão "chamar" de cada uma.
--
-- DECISÕES (ver docs/PLANO.md §2.1)
--   • Uma senha só por dia (a mesma contagem do "Minha vez"); o que muda é a FILA em que ela está. Ordem de cada fila = ordem de chegada.
--   • LGPD: nada de CPF, nascimento, procedimento nem texto livre. Fica nome, telefone, e-mail, WhatsApp, assunto (lista fechada) e a hora da marcação.
--   • Quem já usa o "Minha vez" continua como estava: tipo padrão 'sem_marcacao', e fila_chamar_proximo() continua chamando o mais antigo das duas filas.
--
-- Versão 1.0 — 21/12/2026 / Mudança: primeira versão.
--
-- ROLLBACK (rodar em partes pequenas):
--   -- 1) volta a posição para a fila única (corpo original do webchat) e o checkin_opcoes() da parte 2 (sem a chave 'fila'):
--   create or replace function public.fila_posicao(p_id uuid) returns integer language sql stable security definer set search_path to '' as $f$
--     select 1 + count(*)::int from public.fila_chegada o, public.fila_chegada m
--      where m.id = p_id and o.status = 'aguardando' and public.fila_dia(o.chegou_em) = public.fila_dia(m.chegou_em) and (o.chegou_em, o.id) < (m.chegou_em, m.id) $f$;
--   -- (checkin_opcoes: rodar de novo o create or replace da parte 2)
--   drop function if exists public.checkin_fila_chamar_proximo(text), public.checkin_fila_listar(), public.checkin_fila_entrar(text, text, text, text, text, text, text);
--   alter table public.fila_chegada drop column if exists tipo, drop column if exists whatsapp, drop column if exists motivo, drop column if exists hora_marcada;
--   delete from public.config where chave in ('checkin_fila', 'checkin_fila_max_dia');

-- ---------------------------------------------------------------- chaves
-- checkin_fila: 'sim' liga as duas portas na tela e a entrada na fila; 'nao' (padrão) deixa o check-in como era. checkin_fila_max_dia: teto de entradas do paciente por dia.
insert into public.config (chave, valor) values ('checkin_fila', 'nao'), ('checkin_fila_max_dia', '300') on conflict (chave) do nothing;

-- ---------------------------------------------------------------- colunas novas na fila do "Minha vez"
alter table public.fila_chegada
  add column if not exists tipo text not null default 'sem_marcacao' check (tipo in ('com_marcacao', 'sem_marcacao')),
  add column if not exists whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,11}$'),
  add column if not exists motivo text check (motivo is null or motivo in ('exame', 'marcar', 'resultado', 'outro')),
  add column if not exists hora_marcada text check (hora_marcada is null or hora_marcada ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- ---------------------------------------------------------------- posição dentro da fila do mesmo tipo
create or replace function public.fila_posicao(p_id uuid)
 returns integer language sql stable security definer set search_path to ''
as $$
  select 1 + count(*)::int from public.fila_chegada o, public.fila_chegada m
   where m.id = p_id and o.status = 'aguardando' and o.tipo = m.tipo and public.fila_dia(o.chegou_em) = public.fila_dia(m.chegou_em)
     and (o.chegou_em, o.id) < (m.chegou_em, m.id)
$$;

-- ---------------------------------------------------------------- a Edge Function lê as chaves por aqui (a parte 2 + a chave da fila)
create or replace function public.checkin_opcoes()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'modo', public.checkin_modo(),
    'grava', case lower(btrim(public.klingo_cfg('checkin_grava_klingo', 'nao'))) when 'direto' then 'direto' when 'aprovacao' then 'aprovacao' else 'nao' end,
    'faz_checkin', case lower(btrim(public.klingo_cfg('checkin_faz_checkin', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'fila', case lower(btrim(public.klingo_cfg('checkin_fila', 'nao'))) when 'sim' then 'sim' else 'nao' end,
    'campos', coalesce(array(select c from unnest(string_to_array(regexp_replace(lower(public.klingo_cfg('checkin_campos_gravaveis', '')), '[^a-z_,]', '', 'g'), ',')) c where c ~ '^[a-z]+_[a-z]+$'), '{}'))
$$;

-- ---------------------------------------------------------------- entrar na fila (só a Edge Function)
-- Devolve {ok:true, tipo, senha, posicao, a_frente, ja_estava} ou {ok:false, motivo: desligado | tipo | nome | telefone | email | motivo | limite}. Nunca devolve dado de outra pessoa.
create or replace function public.checkin_fila_entrar(p_tipo text, p_nome text, p_telefone text, p_email text, p_whatsapp text, p_motivo text, p_hora text)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_nome text := regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_fone text := public.fone_digitos(p_telefone);
  v_zap text := public.fone_digitos(p_whatsapp);
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_hora text := case when p_hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p_hora end;
  v_motivo text := case when p_tipo = 'sem_marcacao' then lower(btrim(coalesce(p_motivo, ''))) end;
  v_max int; v_senha int; r public.fila_chegada%rowtype; v_ja boolean := false; v_pos int;
begin
  if lower(btrim(public.klingo_cfg('checkin_fila', 'nao'))) <> 'sim' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;
  if p_tipo not in ('com_marcacao', 'sem_marcacao') then return jsonb_build_object('ok', false, 'motivo', 'tipo'); end if;
  if char_length(v_nome) not between 3 and 120 then return jsonb_build_object('ok', false, 'motivo', 'nome'); end if;
  if v_fone is null then return jsonb_build_object('ok', false, 'motivo', 'telefone'); end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200) then return jsonb_build_object('ok', false, 'motivo', 'email'); end if;
  if p_tipo = 'sem_marcacao' and v_motivo not in ('exame', 'marcar', 'resultado', 'outro') then return jsonb_build_object('ok', false, 'motivo', 'motivo'); end if;
  if coalesce(btrim(p_whatsapp), '') <> '' and v_zap is null then return jsonb_build_object('ok', false, 'motivo', 'telefone'); end if;

  perform pg_advisory_xact_lock(hashtext('fila_chegada'));
  select * into r from public.fila_chegada
   where status in ('aguardando', 'chamado') and public.fila_dia(chegou_em) = public.fila_dia(now())
     and lower(nome) = lower(v_nome) and public.fone_chave(telefone) = public.fone_chave(v_fone)
   order by chegou_em limit 1;
  if r.id is not null then
    -- Quem entrou "sem marcação" e depois fez o check-in de uma marcação passa para a fila certa (mantém a senha e a hora de chegada).
    update public.fila_chegada set tipo = case when p_tipo = 'com_marcacao' then 'com_marcacao' else tipo end,
           hora_marcada = coalesce(v_hora, hora_marcada), whatsapp = coalesce(v_zap, whatsapp), email = coalesce(v_email, email)
     where id = r.id returning * into r;
    v_ja := true;
  else
    select coalesce(nullif(valor, '')::int, 300) into v_max from public.config where chave = 'checkin_fila_max_dia';
    if (select count(*) from public.fila_chegada where conta_id is null and origem = 'paciente' and public.fila_dia(chegou_em) = public.fila_dia(now())) >= coalesce(v_max, 300) then
      return jsonb_build_object('ok', false, 'motivo', 'limite');
    end if;
    select coalesce(max(senha), 0) + 1 into v_senha from public.fila_chegada where public.fila_dia(chegou_em) = public.fila_dia(now());
    insert into public.fila_chegada (nome, senha, origem, email, telefone, whatsapp, tipo, motivo, hora_marcada)
    values (v_nome, v_senha, 'paciente', v_email, v_fone, v_zap, p_tipo, v_motivo, v_hora) returning * into r;
  end if;
  v_pos := public.fila_posicao(r.id);
  return jsonb_build_object('ok', true, 'tipo', r.tipo, 'senha', r.senha, 'posicao', v_pos, 'a_frente', v_pos - 1, 'ja_estava', v_ja);
end $$;

-- ---------------------------------------------------------------- recepção: as duas filas (só equipe)
create or replace function public.checkin_fila_listar()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare v_item text := $q$ jsonb_build_object('id', id, 'senha', senha, 'nome', nome, 'telefone', telefone, 'whatsapp', whatsapp, 'email', email, 'assunto', motivo, 'hora_marcada', hora_marcada,
      'espera_min', greatest(0, floor(extract(epoch from (now() - chegou_em)) / 60))::int, 'posicao', case when status = 'aguardando' then public.fila_posicao(id) end) $q$;
        v_out jsonb;
begin
  perform public.fila_equipe_ok();
  execute format($f$ select jsonb_build_object(
      'com_marcacao', coalesce((select jsonb_agg(%1$s order by chegou_em, id) from public.fila_chegada where status = 'aguardando' and tipo = 'com_marcacao' and public.fila_dia(chegou_em) = public.fila_dia(now())), '[]'::jsonb),
      'sem_marcacao', coalesce((select jsonb_agg(%1$s order by chegou_em, id) from public.fila_chegada where status = 'aguardando' and tipo = 'sem_marcacao' and public.fila_dia(chegou_em) = public.fila_dia(now())), '[]'::jsonb),
      'chamados', coalesce((select jsonb_agg(x) from (select %1$s || jsonb_build_object('tipo', tipo) as x from public.fila_chegada where status = 'chamado' and public.fila_dia(chegou_em) = public.fila_dia(now()) order by chamado_em desc, id limit 10) z), '[]'::jsonb)) $f$, v_item) into v_out;
  return v_out;
end $$;

-- Chama o próximo DAQUELA fila (o mais antigo que ainda aguarda). Devolve o id ou null se não há ninguém.
create or replace function public.checkin_fila_chamar_proximo(p_tipo text)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_id uuid;
begin
  perform public.fila_equipe_ok();
  if p_tipo not in ('com_marcacao', 'sem_marcacao') then raise exception 'Fila inválida.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('fila_chegada'));
  select id into v_id from public.fila_chegada where status = 'aguardando' and tipo = p_tipo and public.fila_dia(chegou_em) = public.fila_dia(now())
   order by chegou_em, id limit 1 for update skip locked;
  if v_id is null then return null; end if;
  update public.fila_chegada set status = 'chamado', chamado_em = now() where id = v_id;
  return v_id;
end $$;

-- Permissões: a Edge Function (service_role) entra na fila; só a equipe (authenticated, que confere o papel) lista e chama.
revoke all on function public.checkin_opcoes(), public.checkin_fila_entrar(text, text, text, text, text, text, text), public.checkin_fila_listar(), public.checkin_fila_chamar_proximo(text) from public, anon, authenticated;
grant execute on function public.checkin_opcoes(), public.checkin_fila_entrar(text, text, text, text, text, text, text), public.checkin_fila_listar(), public.checkin_fila_chamar_proximo(text) to service_role;
grant execute on function public.checkin_fila_listar(), public.checkin_fila_chamar_proximo(text) to authenticated;
