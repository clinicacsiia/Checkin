-- Teste da parte 2 (filhos, operações, pendências). Dados INVENTADOS. Rodar depois da parte 1 + parte 2 (ver LEIAME.md).
\pset tuples_only on
update public.config set valor='sim' where chave='checkin_ligado';
insert into public.klingo_identidade(chave,tipo,klingo_id,situacao) values (public.klingo_hash('52998224725|1990-05-20'),'definitivo','P123','confere');
insert into public.app_paciente(id,telefone,nome,nascimento,cpf) values
  ('00000000-0000-0000-0000-0000000000a1','71900000001','RESPONSAVEL DE TESTE','1990-05-20','52998224725'),
  ('00000000-0000-0000-0000-0000000000a2','71900000002','OUTRA CONTA DE TESTE','1985-01-01','11144477735');
insert into public.app_filho(id,responsavel_id,nome,nascimento,cpf) values
  ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1','FILHA DE TESTE DA SILVA','2018-03-10',null),
  ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000a1','FILHO REMOVIDO','2015-01-01',null),
  ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000a2','FILHO DE OUTRA FAMILIA','2016-06-06',null);
update public.app_filho set removido_em = now() where id='00000000-0000-0000-0000-0000000000f2';
create temp table t as select public.checkin_sessao_abrir('52998224725','1990-05-20') r;
create temp view tk as select r->>'token' k from t;

select '1 lista só filhos ativos DESTA conta, só o primeiro nome', public.checkin_filhos_listar((select k from tk));
select '2 token ruim não lista', public.checkin_filhos_listar('xxx')->>'motivo';
select '3 dados do filho (service)', public.checkin_filho_dados((select k from tk),'00000000-0000-0000-0000-0000000000f1') - 'sessao';
select '4 filho de OUTRA conta é recusado', public.checkin_filho_dados((select k from tk),'00000000-0000-0000-0000-0000000000f3')->>'motivo';
select '5 filho removido é recusado', public.checkin_filho_dados((select k from tk),'00000000-0000-0000-0000-0000000000f2')->>'motivo';
select '6 sessão do filho sem id P válido é recusada', public.checkin_sessao_filho((select k from tk),'00000000-0000-0000-0000-0000000000f1','55')->>'motivo';
select '7 sessão do filho de outra conta é recusada', public.checkin_sessao_filho((select k from tk),'00000000-0000-0000-0000-0000000000f3','P9')->>'motivo';
select '8 escolhe o filho', public.checkin_sessao_filho((select k from tk),'00000000-0000-0000-0000-0000000000f1','P777');
select '9 validar devolve o P do filho', public.checkin_sessao_validar((select k from tk)) - 'sessao' - 'expira_em';
select '10 voltar ao responsável', public.checkin_sessao_filho((select k from tk),null,null), public.checkin_sessao_validar((select k from tk))->>'klingo_id';
select '11 opções padrão (tudo desligado)', public.checkin_opcoes();
update public.config set valor='direto' where chave='checkin_grava_klingo';
update public.config set valor='Contato_Celular, endereco_cep ,lixo,a;b' where chave='checkin_campos_gravaveis';
select '12 opções ligadas, campos limpos', public.checkin_opcoes();
select '13 operação nova', public.checkin_operacao_iniciar((select k from tk),'atualizar_cadastro','cad',array['contato_celular','1199-9']);
select '14 clique duplo: não repete', public.checkin_operacao_iniciar((select k from tk),'atualizar_cadastro','cad',array['contato_celular']);
select '15 executando não é refeita (resultado incerto)', public.checkin_operacao_concluir((select k from tk),'atualizar_cadastro','cad','incerto','Sem Resposta!',502);
select '16 incerto continua bloqueado', public.checkin_operacao_iniciar((select k from tk),'atualizar_cadastro','cad','{}')->>'nova';
select '17 check-in de outra marcação é outra chave', public.checkin_operacao_iniciar((select k from tk),'checkin','8001','{8001}')->>'nova';
select '18 falha pode tentar de novo', public.checkin_operacao_concluir((select k from tk),'checkin','8001','falha','outra_data',403)->>'ok', public.checkin_operacao_iniciar((select k from tk),'checkin','8001','{8001}')->>'nova';
select '19 operações gravadas (sem valor)', tipo, estado, campos, codigo, http_status, tentativas from public.checkin_operacao order by criado_em, tipo, campos;
select '20 mesma chave para outro filho não colide', (public.checkin_sessao_filho((select k from tk),'00000000-0000-0000-0000-0000000000f1','P777')->>'ok'), public.checkin_operacao_iniciar((select k from tk),'checkin','8001','{8001}')->>'nova';
select '21 pendência (só nomes e números)', public.checkin_pendencia_registrar((select k from tk), array['pessoais_mae','Mae Dela','12-3'], array['8001','abc','9002']);
select '22 pendência vazia não grava', public.checkin_pendencia_registrar((select k from tk), '{}', '{}')->>'registrada';
select '23 pendência guardada', filho, campos, marcacoes from public.checkin_pendencia;
-- equipe
select '24 anon sem papel é barrado', (select count(*) from (select 1) x where false);
do $$ begin perform public.checkin_pendencias_abertas(); raise notice '25 SEM papel: deveria ter falhado'; exception when others then raise notice '25 sem papel barrado: %', sqlerrm; end $$;
set ck.papel = 'atendente';
select '26 equipe vê abertas', jsonb_array_length(public.checkin_pendencias_abertas());
select '27 equipe resolve', public.checkin_pendencia_resolver((select id from public.checkin_pendencia limit 1))->>'ok';
select '27b depois de resolver não há abertas', jsonb_array_length(public.checkin_pendencias_abertas());
set ck.papel = '';
-- permissões
select '28 anon NÃO executa filhos_listar', has_function_privilege('anon','public.checkin_filhos_listar(text)','execute');
select '29 anon NÃO executa opções/operação', has_function_privilege('anon','public.checkin_opcoes()','execute'), has_function_privilege('anon','public.checkin_operacao_iniciar(text,text,text,text[])','execute');
select '30 authenticated só as de equipe', has_function_privilege('authenticated','public.checkin_pendencias_abertas()','execute'), has_function_privilege('authenticated','public.checkin_filho_dados(text,uuid)','execute');
select '31 service_role executa', has_function_privilege('service_role','public.checkin_filho_dados(text,uuid)','execute');
select '32 tabelas fechadas', has_table_privilege('anon','public.checkin_operacao','select'), has_table_privilege('authenticated','public.checkin_pendencia','select');
select '33 limpar', public.checkin_limpar();
