-- Stub MÍNIMO do que a parte 4 usa além das anteriores (Storage, Auth e agentes). Só para o teste local.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
create table public.agentes (id uuid primary key, nome text, papel text, ativo boolean default true);
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text);
alter table storage.objects enable row level security;
