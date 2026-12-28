-- Teste local da parte 4 (fichas). Dados inventados. Ver LEIAME.md.
\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', m; end if; raise notice 'ok: %', m; end $$;
insert into public.agentes values ('00000000-0000-0000-0000-0000000000a1', 'Atendente Um', 'atendente'), ('00000000-0000-0000-0000-0000000000a2', 'Atendente Dois', 'atendente');
select pg_temp.ok((public.checkin_ficha_criar('nao_paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'motivo') = 'desligado', 'desligada por padrão');
update public.config set valor = 'sim' where chave = 'checkin_ficha';
select pg_temp.ok(public.checkin_opcoes()->>'ficha' = 'sim', 'opções mostram a ficha');
select pg_temp.ok((public.checkin_ficha_criar('nao_paciente', '{"nome":"X","celular":"1"}')->>'motivo') = 'formato', 'formato inválido');
select public.checkin_ficha_criar('nao_paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'id' as id \gset
select pg_temp.ok(public.checkin_ficha_anexar(:'id', array[:'id' || '/pedido-1.jpg'], 4)->>'ok' = 'true', 'anexa fotos e senha');
select public.checkin_ficha_criar('paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}') from generate_series(1, 4);
select pg_temp.ok((public.checkin_ficha_criar('paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'motivo') = 'limite', 'teto por telefone');
-- equipe
set ck.papel = '';
do $$ begin perform public.checkin_ficha_listar(); raise exception 'FALHOU: listou sem papel'; exception when insufficient_privilege then raise notice 'ok: sem papel não lista'; end $$;
set ck.papel = 'atendente'; set teste.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_listar()) = 5, 'equipe lista');
select pg_temp.ok((public.checkin_ficha_salvar(:'id', '{"mae":"MAE"}')->>'motivo') = 'pegue_primeiro', 'salvar exige pegar');
select pg_temp.ok(public.checkin_ficha_pegar(:'id')->>'ok' = 'true', 'pega');
set teste.uid = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.ok(public.checkin_ficha_pegar(:'id')->>'motivo' = 'de_outra_pessoa', 'outra pessoa não pega');
select pg_temp.ok(public.checkin_ficha_concluir(:'id')->>'ok' = 'false', 'outra pessoa não conclui');
select pg_temp.ok(public.checkin_ficha_pegar(:'id', true)->>'ok' = 'true', 'assume quando confirma');
select pg_temp.ok(public.checkin_ficha_salvar(:'id', '{"mae":"MAE TESTE"}')->>'ok' = 'true', 'salva');
select pg_temp.ok(public.checkin_ficha_concluir(:'id')->'arquivos'->>0 like '%pedido-1.jpg', 'conclui e devolve as fotos');
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_vencidas()) = 0, 'nada vencido ainda');
update public.checkin_ficha set concluida_em = now() - interval '2 days' where id = :'id';
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_vencidas()) = 1, 'concluída há mais de 1 dia vence');
select public.checkin_ficha_apagar((select array_agg(id) from public.checkin_ficha));
select pg_temp.ok((select count(*) from public.checkin_ficha) = 4, 'só apaga o que venceu');
select pg_temp.ok(not has_function_privilege('anon', 'public.checkin_ficha_listar()', 'execute') and not has_function_privilege('authenticated', 'public.checkin_ficha_criar(text, jsonb)', 'execute')
  and not has_table_privilege('authenticated', 'public.checkin_ficha', 'select'), 'permissões');
