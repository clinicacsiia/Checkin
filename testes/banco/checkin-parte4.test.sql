-- Teste local da parte 4 (fichas). Dados inventados. Ver LEIAME.md.
\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', m; end if; raise notice 'ok: %', m; end $$;
select pg_temp.ok((public.checkin_ficha_criar('nao_paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'motivo') = 'desligado', 'desligada por padrão');
update public.config set valor = 'sim' where chave = 'checkin_ficha';
select pg_temp.ok(public.checkin_opcoes()->>'ficha' = 'sim', 'opções mostram a ficha');
select pg_temp.ok((public.checkin_ficha_criar('nao_paciente', '{"nome":"X","celular":"1"}')->>'motivo') = 'formato', 'formato inválido');
select public.checkin_ficha_criar('nao_paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'id' as id \gset
select pg_temp.ok(public.checkin_ficha_anexar(:'id', array[:'id' || '/pedido-1.jpg'], 4)->>'ok' = 'true', 'anexa fotos e senha');
select public.checkin_ficha_criar('paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}') from generate_series(1, 4);
select pg_temp.ok((public.checkin_ficha_criar('paciente', '{"nome":"PESSOA DE TESTE","celular":"71900000000"}')->>'motivo') = 'limite', 'teto por telefone');
-- login do painel
select pg_temp.ok((select bool_and(public.checkin_painel_tentativa('52998224725')->>'ok' = 'true') from generate_series(1, 5)), '5 tentativas por CPF');
select pg_temp.ok(public.checkin_painel_tentativa('52998224725')->>'ok' = 'false', 'a 6ª é barrada');
select public.checkin_painel_abrir('52998224725', 'ANA')->>'token' as tk \gset
select pg_temp.ok(public.checkin_painel_sessao(:'tk')->>'nome' = 'ANA' and public.checkin_painel_sessao('outro')->>'ok' = 'false', 'sessão');
select pg_temp.ok((select token_hash <> :'tk' from public.checkin_painel_sessao), 'token não é guardado em claro');
select public.checkin_painel_sair(:'tk');
select pg_temp.ok(public.checkin_painel_sessao(:'tk')->>'ok' = 'false', 'sair encerra');
-- fichas
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_listar('a')) = 5, 'lista');
select pg_temp.ok((public.checkin_ficha_salvar(:'id', 'a', '{"mae":"MAE"}')->>'motivo') = 'pegue_primeiro', 'salvar exige pegar');
select pg_temp.ok(public.checkin_ficha_pegar(:'id', 'a', 'ANA')->>'ok' = 'true', 'pega');
select pg_temp.ok(public.checkin_ficha_pegar(:'id', 'b', 'BIA')->>'motivo' = 'de_outra_pessoa', 'outra pessoa não pega');
select pg_temp.ok(public.checkin_ficha_concluir(:'id', 'b')->>'ok' = 'false', 'outra pessoa não conclui');
select pg_temp.ok(public.checkin_ficha_pegar(:'id', 'b', 'BIA', true)->>'ok' = 'true', 'assume quando confirma');
select pg_temp.ok(public.checkin_ficha_salvar(:'id', 'b', '{"mae":"MAE TESTE"}')->>'ok' = 'true', 'salva');
select pg_temp.ok(public.checkin_ficha_concluir(:'id', 'b')->'arquivos'->>0 like '%pedido-1.jpg', 'conclui e devolve as fotos');
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_vencidas()) = 0, 'nada vencido ainda');
update public.checkin_ficha set concluida_em = now() - interval '2 days' where id = :'id';
select pg_temp.ok(jsonb_array_length(public.checkin_ficha_vencidas()) = 1, 'concluída há mais de 1 dia vence');
select public.checkin_ficha_apagar((select array_agg(id) from public.checkin_ficha));
select pg_temp.ok((select count(*) from public.checkin_ficha) = 4, 'só apaga o que venceu');
select pg_temp.ok(not has_function_privilege('anon', 'public.checkin_painel_abrir(text, text)', 'execute') and not has_function_privilege('authenticated', 'public.checkin_ficha_listar(text)', 'execute')
  and not has_table_privilege('authenticated', 'public.checkin_ficha', 'select'), 'permissões');
-- parte 5: ficha já enviada
\i supabase/checkin-parte5-ficha-de-novo.sql
\i supabase/checkin-parte5-ficha-de-novo.sql
select public.checkin_ficha_criar('nao_paciente', '{"nome":"OUTRA PESSOA","celular":"71911111111","whatsapp":"71911111111","cpf":"39053344705","nascimento":"1970-01-01"}')->>'id' as id5 \gset
select pg_temp.ok(public.checkin_ficha_achar('39053344705', '1970-01-02')->>'achou' = 'false', 'nascimento errado não acha');
select pg_temp.ok(public.checkin_ficha_achar('39053344705', '1970-01-01')->>'achou' = 'true', 'acha a ficha aberta');
select pg_temp.ok(public.checkin_ficha_completar(:'id5', '71922222222', array['x/documento-a-1.jpg'])->>'ok' = 'true', 'completa');
select pg_temp.ok((select dados->>'whatsapp' = '71922222222' and cardinality(arquivos) = 1 from public.checkin_ficha where id = :'id5'), 'celular, WhatsApp e foto');
select pg_temp.ok(public.checkin_ficha_completar(:'id5', '', array_fill('a'::text, array[20]))->>'motivo' = 'limite', 'teto de fotos');
select public.checkin_ficha_achar('39053344705', '1970-01-01') from generate_series(1, 6);
select pg_temp.ok(public.checkin_ficha_achar('39053344705', '1970-01-01')->>'motivo' = 'limite', 'limite de consultas por CPF');
select pg_temp.ok(not has_function_privilege('anon', 'public.checkin_ficha_achar(text, text)', 'execute'), 'anon não consulta');
select pg_temp.ok(public.checkin_ficha_email(:'id5', 'novo@exemplo.com')->>'ok' = 'true', 'e-mail aceito');
select pg_temp.ok((select dados->>'email' = 'novo@exemplo.com' from public.checkin_ficha where id = :'id5'), 'e-mail gravado');
select pg_temp.ok(public.checkin_ficha_email(:'id5', 'errado')->>'motivo' = 'formato', 'e-mail inválido');
