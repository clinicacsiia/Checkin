-- Teste da parte 3 (duas filas). Dados INVENTADOS. Rodar depois das partes 1, 2 e 3 (ver LEIAME.md). Falha (ON_ERROR_STOP) se qualquer conferência der errado.
\set ON_ERROR_STOP on
\pset tuples_only on
create function pg_temp.confere(d text, c boolean) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', d; end if; raise notice 'ok: %', d; end $$;
create temp table cenas(n int);

-- Linha antiga do "Minha vez" (antes da parte 3 existir ela não tinha tipo): continua valendo como 'sem_marcacao'.
select pg_temp.confere('1 padrão desligado (checkin_fila = nao) e a tela fica como era', public.checkin_opcoes()->>'fila' = 'nao');
select pg_temp.confere('2 desligada: ninguém entra', public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','71988887777',null,null,'exame',null)->>'motivo' = 'desligado');
update public.config set valor = 'sim' where chave = 'checkin_fila';
select pg_temp.confere('3 ligada: opcoes devolve fila = sim', public.checkin_opcoes()->>'fila' = 'sim');

select pg_temp.confere('4 tipo inválido', public.checkin_fila_entrar('qualquer','MARIA DE TESTE','71988887777',null,null,'exame',null)->>'motivo' = 'tipo');
select pg_temp.confere('5 nome curto', public.checkin_fila_entrar('sem_marcacao','Al','71988887777',null,null,'exame',null)->>'motivo' = 'nome');
select pg_temp.confere('6 telefone inválido', public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','123',null,null,'exame',null)->>'motivo' = 'telefone');
select pg_temp.confere('7 e-mail inválido', public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','71988887777','errado',null,'exame',null)->>'motivo' = 'email');
select pg_temp.confere('8 sem marcação exige assunto da lista', public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','71988887777',null,null,'texto livre',null)->>'motivo' = 'motivo');
select pg_temp.confere('9 WhatsApp inválido', public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','71988887777',null,'12',  'exame',null)->>'motivo' = 'telefone');
select pg_temp.confere('10 nada foi gravado pelas recusas', (select count(*) from public.fila_chegada) = 0);

-- Sem marcação (senha 1), com marcação (senha 2), outra sem marcação (senha 3)
create temp table r1 as select public.checkin_fila_entrar('sem_marcacao','Maria de Teste','(71) 98888-7777',null,'71988887777','exame',null) r;
select pg_temp.confere('11 sem marcação: senha 1, 1ª da fila dela', (select (r->>'ok')::boolean and r->>'tipo'='sem_marcacao' and (r->>'senha')::int=1 and (r->>'posicao')::int=1 from r1));
create temp table r2 as select public.checkin_fila_entrar('com_marcacao','JOAO DE TESTE','71977776666','joao@exemplo.com',null,'exame','08:20') r;
select pg_temp.confere('12 com marcação: senha 2, 1º da fila DELE (a outra fila não conta); assunto não vale para quem tem marcação',
  (select r->>'tipo'='com_marcacao' and (r->>'senha')::int=2 and (r->>'posicao')::int=1 and (r->>'a_frente')::int=0 from r2) and (select motivo is null from public.fila_chegada where senha=2));
create temp table r3 as select public.checkin_fila_entrar('sem_marcacao','Ana de Teste','71955554444',null,null,'resultado',null) r;
select pg_temp.confere('13 outra sem marcação: senha 3, 2ª da fila sem marcação', (select (r->>'senha')::int=3 and (r->>'posicao')::int=2 from r3));
select pg_temp.confere('14 telefone guardado só com dígitos; WhatsApp só quando informado; hora só da marcação',
  (select telefone='71988887777' and whatsapp='71988887777' and hora_marcada is null from public.fila_chegada where senha=1)
  and (select whatsapp is null and hora_marcada='08:20' and email='joao@exemplo.com' from public.fila_chegada where senha=2));

-- dois toques = uma entrada
create temp table r4 as select public.checkin_fila_entrar('sem_marcacao','MARIA DE TESTE','71988887777',null,null,'exame',null) r;
select pg_temp.confere('15 mesma pessoa de novo: mesma senha e ja_estava', (select (r->>'senha')::int=1 and (r->>'ja_estava')::boolean from r4) and (select count(*) from public.fila_chegada)=3);
-- quem entrou sem marcação e depois faz o check-in de uma marcação muda de fila e mantém a senha
create temp table r5 as select public.checkin_fila_entrar('com_marcacao','ANA DE TESTE','71955554444',null,null,null,'09:00') r;
select pg_temp.confere('16 promovida: mesma senha 3, agora na fila com marcação, 2ª (atrás da senha 2)', (select r->>'tipo'='com_marcacao' and (r->>'senha')::int=3 and (r->>'posicao')::int=2 from r5));
select pg_temp.confere('17 fila_posicao conta só o mesmo tipo', public.fila_posicao((select id from public.fila_chegada where senha=3)) = 2 and public.fila_posicao((select id from public.fila_chegada where senha=1)) = 1);
-- a mesma família no mesmo telefone, nome diferente, é outra pessoa
select pg_temp.confere('18 mesmo telefone, outro nome = outra senha', (public.checkin_fila_entrar('sem_marcacao','FILHA DE TESTE','71988887777',null,null,'marcar',null)->>'senha')::int = 4);

-- limite por dia
update public.config set valor = '4' where chave = 'checkin_fila_max_dia';
select pg_temp.confere('19 teto do dia', public.checkin_fila_entrar('sem_marcacao','PESSOA NOVA DE TESTE','71944443333',null,null,'outro',null)->>'motivo' = 'limite');
update public.config set valor = '300' where chave = 'checkin_fila_max_dia';

-- ontem não conta e outra senha recomeça (linha de ontem não entra na posição de hoje)
insert into public.fila_chegada(nome, senha, telefone, chegou_em) values ('FANTASMA DE ONTEM', 99, '71900000000', now() - interval '1 day');
select pg_temp.confere('20 linha antiga (sem tipo informado) vale como sem_marcacao e não entra na posição de hoje', (select tipo from public.fila_chegada where senha=99)='sem_marcacao'
  and public.fila_posicao((select id from public.fila_chegada where senha=1)) = 1);

-- permissões
select pg_temp.confere('21 anon e authenticated NÃO entram na fila', not has_function_privilege('anon','public.checkin_fila_entrar(text,text,text,text,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.checkin_fila_entrar(text,text,text,text,text,text,text)','execute') and has_function_privilege('service_role','public.checkin_fila_entrar(text,text,text,text,text,text,text)','execute'));
select pg_temp.confere('22 anon não lista nem chama; authenticated pode (e confere o papel)', not has_function_privilege('anon','public.checkin_fila_listar()','execute') and not has_function_privilege('anon','public.checkin_fila_chamar_proximo(text)','execute')
  and has_function_privilege('authenticated','public.checkin_fila_listar()','execute'));
do $$ begin perform public.checkin_fila_listar(); raise exception 'FALHOU: sem papel listou'; exception when insufficient_privilege then raise notice 'ok: 23 sem papel não lista'; end $$;
do $$ begin perform public.checkin_fila_chamar_proximo('com_marcacao'); raise exception 'FALHOU: sem papel chamou'; exception when insufficient_privilege then raise notice 'ok: 24 sem papel não chama'; end $$;

-- equipe
set ck.papel = 'atendente';
create temp table l as select public.checkin_fila_listar() j;
select pg_temp.confere('25 recepção vê as duas filas na ordem de chegada', (select jsonb_array_length(j->'com_marcacao')=2 and jsonb_array_length(j->'sem_marcacao')=2
  and (j->'com_marcacao'->0->>'senha')::int=2 and (j->'com_marcacao'->1->>'senha')::int=3 and (j->'sem_marcacao'->0->>'senha')::int=1 and (j->'sem_marcacao'->1->>'senha')::int=4 from l));
select pg_temp.confere('26 a lista da recepção traz contato e hora marcada, e nunca CPF/nascimento', (select j->'com_marcacao'->0 ? 'whatsapp' and j->'com_marcacao'->0->>'hora_marcada'='08:20' and not (j::text ~* 'cpf|nasc') from l));
select pg_temp.confere('27 a tabela não ganhou coluna de CPF, nascimento ou procedimento', (select count(*) from information_schema.columns where table_name='fila_chegada' and column_name ~* 'cpf|nasc|procedimento')=0);
select pg_temp.confere('28 chamar a fila sem marcação chama a senha 1 (a mais antiga DELA)', (select id from public.fila_chegada where senha=1)=public.checkin_fila_chamar_proximo('sem_marcacao'));
select pg_temp.confere('29 a fila com marcação não mexeu e a posição da sem marcação andou', public.fila_posicao((select id from public.fila_chegada where senha=2))=1 and public.fila_posicao((select id from public.fila_chegada where senha=4))=1);
select pg_temp.confere('30 chamado aparece em "chamados" com a fila de origem', (select (public.checkin_fila_listar()->'chamados'->0->>'senha')::int=1 and public.checkin_fila_listar()->'chamados'->0->>'tipo'='sem_marcacao'));
do $$ begin perform public.checkin_fila_chamar_proximo('outra'); raise exception 'FALHOU: aceitou fila inválida'; exception when invalid_parameter_value then raise notice 'ok: 31 fila inválida recusada'; end $$;
select pg_temp.confere('32 o chamar antigo do webchat continua chamando o mais antigo das duas filas', public.fila_chamar_proximo() = (select id from public.fila_chegada where senha=2));
select pg_temp.confere('33 fila vazia devolve null', (select public.checkin_fila_chamar_proximo('sem_marcacao') is not null) and public.checkin_fila_chamar_proximo('sem_marcacao') is null);
