-- Stub MÍNIMO do que a parte 4 usa além das anteriores (Storage). Só para o teste local.
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
