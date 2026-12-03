-- Conexao com o Mercado Livre (aprovada por Rafael em 2026-12-03).
-- As duas tabelas guardam autorizacao: so as funcoes do Supabase (service_role) acessam.
-- RLS ligada e SEM politica: anon e authenticated nao leem nem gravam. Nao criar politica aqui.

create table if not exists public.ml_conexao (
  id smallint primary key default 1 check (id = 1),
  ml_user_id text not null,
  apelido text,
  site_id text not null,
  conta_teste boolean not null,
  access_token text,
  refresh_token text,
  expira_em timestamptz,
  situacao text not null default 'conectada' check (situacao in ('conectada', 'login_necessario')),
  motivo text,
  renovando_ate timestamptz,
  conectado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.ml_oauth_estado (
  estado text primary key,
  usuario_id uuid not null,
  voltar_para text not null,
  expira_em timestamptz not null,
  criado_em timestamptz not null default now()
);

alter table public.ml_conexao enable row level security;
alter table public.ml_oauth_estado enable row level security;

revoke all on table public.ml_conexao from anon, authenticated;
revoke all on table public.ml_oauth_estado from anon, authenticated;

grant select, insert, update, delete on table public.ml_conexao to service_role;
grant select, insert, update, delete on table public.ml_oauth_estado to service_role;
