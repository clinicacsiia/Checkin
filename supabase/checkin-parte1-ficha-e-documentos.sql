-- Checkin CSI, parte 1: o que o programa guarda e o Klingo não tem (ficha), pendências para a recepção e documentos.
--
-- RASCUNHO. NADA FOI APLICADO NA PRODUÇÃO. Só aplicar com o OK do dono (projeto nrvuynjwcgwpjdptkiay, o mesmo do webchat).
--
-- FLUXOGRAMA: entrada (Edge Function checkin-klingo, com a sessão do paciente já conferida: CPF + nascimento no Klingo)
--   -> validação (formato de cada campo e do arquivo: JPG/PNG/WebP/PDF até 5 MB, conferindo os primeiros bytes)
--   -> lógica (grava a ficha do paciente; guarda o valor que o Klingo recusou como pendência; guarda o documento)
--   -> saída (a tela recebe só "salvos"/"pendentes"; a recepção lê pelo painel, em função própria, na Fase 3).
-- Versão 1.0 — 14/12/2026 / Mudança: primeira versão (tabelas, trava de acesso e regras de documento).
--
-- O que o programa guarda (decisão do dono em 14/12/2026: "ela precisa preencher tudo, mesmo o que não vai para o Klingo, e o programa salva"):
--   1. checkin_ficha: só os campos que NÃO existem no Klingo (nome social, órgão do RG, Cartão SUS, redes sociais, tipo de logradouro)
--      e a lista de campos marcados "não tenho" (só os nomes, sem valor).
--   2. checkin_pendencia: o valor que o Klingo NÃO gravou (ex.: nome da mãe), para a recepção digitar. Some quando resolvida.
--   3. checkin_documento: as fotos/PDF que o paciente enviou (documento com foto, carteirinha, pedido médico, guia do convênio).
--   O resto do cadastro (nome, CPF, telefone, endereço, convênio...) continua só no Klingo: lido na hora, nunca copiado para cá.
--
-- Segurança: as 4 tabelas têm RLS ligado e NENHUMA policy: só funções security definer e a Edge Function (service role) acessam.
--   Nada é lido direto pelo navegador. O paciente é sempre identificado por cpf_hash (o mesmo HMAC de klingo_identidade.cpf_hash,
--   calculado na Edge Function; o CPF puro não é guardado aqui).
-- Aditivo e seguro para rodar de novo (create ... if not exists / on conflict do nothing).
--
-- ROLLBACK (pede confirmação humana no Supabase; apaga os dados guardados):
--   drop function if exists public.checkin_documento_limpar();
--   drop table if exists public.checkin_documento, public.checkin_pendencia, public.checkin_ficha, public.checkin_regra_documento;
--   delete from public.config where chave in ('checkin_guarda_ficha', 'checkin_pede_documentos', 'checkin_documento_dias');

-- ===== 1. Ficha: campos que o Klingo não tem =====
create table if not exists public.checkin_ficha (
  cpf_hash        text primary key,
  nome_social     text,
  orgao_rg        text,
  cartao_sus      text,
  redes_sociais   text,
  tipo_logradouro text,
  nao_tem         text[] not null default '{}',   -- campos marcados "não tenho" (só os nomes)
  confirmado_em   timestamptz,                    -- última vez em que o paciente confirmou o cadastro completo
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint checkin_ficha_sus_ck check (cartao_sus is null or cartao_sus ~ '^[0-9]{15}$'),
  constraint checkin_ficha_tam_ck check (
    char_length(coalesce(nome_social, '')) <= 80 and char_length(coalesce(orgao_rg, '')) <= 20
    and char_length(coalesce(redes_sociais, '')) <= 80 and char_length(coalesce(tipo_logradouro, '')) <= 20),
  constraint checkin_ficha_nao_tem_ck check (nao_tem <@ array[
    'pessoais.nome_social', 'pessoais.rg', 'pessoais.cartao_sus', 'pessoais.mae',
    'contato.telefone', 'contato.email', 'contato.redes_sociais',
    'endereco.numero', 'endereco.complemento', 'convenio.validade']::text[])
);
alter table public.checkin_ficha enable row level security;
comment on table public.checkin_ficha is 'Checkin: campos do cadastro que o Klingo não tem (nome social, órgão do RG, Cartão SUS, redes sociais, tipo de logradouro) e os marcados "não tenho". Uma linha por paciente (cpf_hash). Sem policy: só funções security definer e a Edge Function acessam.';

-- ===== 2. Pendência: valor que o Klingo não gravou, para a recepção =====
create table if not exists public.checkin_pendencia (
  id            bigint generated always as identity primary key,
  cpf_hash      text not null,
  campo         text not null check (campo ~ '^[a-z_]+\.[a-z_]+$'),     -- ex.: pessoais.mae
  valor         text not null check (char_length(valor) <= 200),
  motivo        text not null default 'klingo_nao_gravou' check (motivo in ('klingo_nao_gravou', 'aguardando_aprovacao')),
  criado_em     timestamptz not null default now(),
  resolvido_em  timestamptz,
  resolvido_por uuid
);
create unique index if not exists checkin_pendencia_aberta_uq on public.checkin_pendencia (cpf_hash, campo) where resolvido_em is null;
alter table public.checkin_pendencia enable row level security;
comment on table public.checkin_pendencia is 'Checkin: valor que o paciente informou e o Klingo não gravou (ou que espera aprovação). A recepção digita no Klingo e marca como resolvida; depois o valor deve ser apagado. Sem policy.';

-- ===== 3. Regras: quais documentos cada marcação pede (editável pela recepção/dono, sem mexer no código) =====
create table if not exists public.checkin_regra_documento (
  tipo         text primary key,
  rotulo       text not null,
  ajuda        text not null,
  por_marcacao boolean not null default false,     -- um para cada marcação (senão, um só para a visita)
  quando       text not null check (quando in ('sempre', 'menor', 'convenio', 'exame', 'exame_convenio')),
  ordem        integer not null default 0,
  ativo        boolean not null default true
);
alter table public.checkin_regra_documento enable row level security;
comment on table public.checkin_regra_documento is 'Checkin: documentos que a tela pede ao paciente conforme a marcação (menor de 18, convênio, exame). Valores iniciais são EXEMPLOS a confirmar com a recepção (docs/pendencias-do-dono.md). Sem policy.';

insert into public.checkin_regra_documento (tipo, rotulo, ajuda, por_marcacao, quando, ordem) values
  ('identidade',  'Documento oficial com foto',      'RG ou CNH, frente e verso. Foto reta, sem reflexo e sem cortar as bordas.',            false, 'sempre',         1),
  ('responsavel', 'Documento do responsável',        'Paciente menor de 18 anos: documento com foto de quem acompanha.',                      false, 'menor',          2),
  ('carteirinha', 'Carteirinha do convênio',         'Frente e verso, bem legível.',                                                          false, 'convenio',       3),
  ('pedido',      'Pedido médico',                   'Foto ou PDF do pedido do exame, com a assinatura do médico.',                           true,  'exame',          4),
  ('autorizacao', 'Autorização (guia) do convênio',  'A guia ou o código de autorização que o convênio mandou.',                              true,  'exame_convenio', 5)
on conflict (tipo) do nothing;

-- ===== 4. Documentos enviados pelo paciente =====
create table if not exists public.checkin_documento (
  id          uuid primary key default gen_random_uuid(),
  cpf_hash    text not null,
  marcacao_id text,                                    -- id do voucher; nulo = documento da visita (identidade, carteirinha)
  tipo        text not null references public.checkin_regra_documento (tipo),
  situacao    text not null check (situacao in ('recebido', 'levo_recepcao')),
  nome        text check (char_length(nome) <= 120),
  mime        text check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  tamanho     integer check (tamanho between 1 and 5242880),   -- 5 MB, igual ao limite do anexo do webchat
  dados       bytea,
  criado_em   timestamptz not null default now(),
  apagar_em   timestamptz not null default now() + interval '30 days',   -- prazo de guarda: DECISÃO DO DONO (pendências nº 8)
  constraint checkin_documento_dados_ck check ((situacao = 'recebido') = (dados is not null))
);
-- um documento por paciente, tipo e marcação: enviar de novo substitui (a Edge Function faz upsert por este índice)
create unique index if not exists checkin_documento_uq on public.checkin_documento (cpf_hash, tipo, coalesce(marcacao_id, ''));
create index if not exists checkin_documento_apagar_idx on public.checkin_documento (apagar_em);
alter table public.checkin_documento enable row level security;
comment on table public.checkin_documento is 'Checkin: fotos/PDF enviados pelo paciente (ou "levo na recepção"). Nunca vai para o Klingo. Apagado quando apagar_em passa (checkin_documento_limpar). Sem policy: a recepção abre por função própria (Fase 3).';

-- Apaga documentos vencidos. Agendar (pg_cron, 1x por dia) só depois do OK do dono.
create or replace function public.checkin_documento_limpar() returns integer
language plpgsql security definer set search_path to '' as $$
declare v_n integer;
begin
  delete from public.checkin_documento where apagar_em < now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.checkin_documento_limpar() from public, anon, authenticated;

-- ===== 5. Chaves de desligamento (tudo começa desligado) =====
insert into public.config (chave, valor) values
  ('checkin_guarda_ficha',    'nao'),   -- nao | sim: guardar a ficha e as pendências no banco
  ('checkin_pede_documentos', 'nao'),   -- nao | sim: a tela pede e guarda documentos
  ('checkin_documento_dias',  '30')     -- prazo de guarda dos documentos, em dias
on conflict (chave) do nothing;
