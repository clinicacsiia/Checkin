create table public.app_paciente(id uuid primary key default gen_random_uuid(), telefone text not null unique, nome text not null, nascimento date not null, cpf text);
create table public.app_filho(id uuid primary key default gen_random_uuid(), responsavel_id uuid not null, nome text not null, nascimento date not null, cpf text, removido_em timestamptz);
create function public.papel_atual() returns text language sql stable as $$ select nullif(current_setting('ck.papel', true), '') $$;
