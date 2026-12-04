# Teste do banco (Fase 2, parte 1)
Roda num Postgres 16 local descartável, com um "stub" mínimo do que o webchat já tem (`config`, `klingo_cfg`, `klingo_hash`, `klingo_identidade`, `fluxo_cpf_ok`). Dados todos fictícios.
```bash
psql -f testes/banco/stub-webchat.sql postgres && psql -f supabase/checkin-parte1-leitura.sql postgres && psql -f testes/banco/checkin-parte1.test.sql postgres
```
Resultado esperado: itens 1 a 19 conforme os rótulos (desligado por padrão, token nunca guardado, sessão cai se a identidade mudar, limite de 10 por CPF e global, anon sem acesso).
