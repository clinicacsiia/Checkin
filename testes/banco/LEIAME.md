# Testes do banco (Fase 2, Fases 3-4 e filas)
Rodam num Postgres 16 local descartável, com um "stub" mínimo do que o webchat já tem (`config`, `klingo_cfg`, `klingo_hash`, `klingo_identidade`, `fluxo_cpf_ok`, `app_paciente`, `app_filho`, `papel_atual`). Dados todos fictícios.
```bash
createdb ck
psql -q -v ON_ERROR_STOP=1 ck -f testes/banco/stub-webchat.sql -f testes/banco/stub-webchat-parte2.sql -f testes/banco/stub-webchat-parte3.sql -f supabase/checkin-parte1-leitura.sql -f supabase/checkin-parte2-filhos-gravacao.sql -f supabase/checkin-parte3-fila.sql
psql -q ck -f testes/banco/checkin-parte1.test.sql
psql -q ck -f testes/banco/checkin-parte2.test.sql
psql -q ck -f testes/banco/checkin-parte3.test.sql   # falha (ON_ERROR_STOP) e imprime "FALHOU: …" se algo estiver errado; "ok: …" em cada conferência
```
(Se os papéis `anon`, `authenticated` e `service_role` já existirem no servidor, apague a primeira linha de `stub-webchat.sql`.)

Parte 1: desligado por padrão, token nunca guardado, sessão cai se a identidade mudar, limite de 10 por CPF e global, anon sem acesso.
Parte 2: só os filhos da conta certa (primeiro nome apenas), filho de outra conta ou removido recusado, sessão do filho só com id `P…`, uma operação por chave (clique duplo não repete; resultado incerto não é refeito), pendências só com nomes e números, equipe com papel, permissões (anon nunca executa).
Parte 3 (filas): desligada por padrão; entra com tipo certo; senha única do dia e posição dentro da fila do mesmo tipo; dois toques = mesma senha; quem entrou sem marcação e depois faz o check-in muda de fila e mantém a senha; mesmo telefone com outro nome é outra pessoa; teto por dia; linhas antigas valem como `sem_marcacao`; o `fila_chamar_proximo` antigo continua chamando o mais antigo das duas; nada de CPF, nascimento ou procedimento na tabela; anon e authenticated não entram na fila; só equipe lista e chama.
