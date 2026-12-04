-- Embalagem, fotos extras e ficha do anuncio (aprovado por Rafael em 2026-12-04).
-- So acrescenta colunas opcionais em pecas; as politicas da tabela continuam as mesmas.

alter table public.pecas add column if not exists embalagem_altura_cm integer;
alter table public.pecas add column if not exists embalagem_largura_cm integer;
alter table public.pecas add column if not exists embalagem_comprimento_cm integer;
alter table public.pecas add column if not exists embalagem_peso_g integer;
-- Fotos alem da principal (imagem_url), na ordem do anuncio.
alter table public.pecas add column if not exists fotos_extras text[] not null default '{}';
-- Rascunho da tela de anunciar. Preco, estoque, condicao e fotos NAO ficam aqui.
alter table public.pecas add column if not exists ml_ficha jsonb;

alter table public.pecas drop constraint if exists pecas_embalagem_check;
alter table public.pecas add constraint pecas_embalagem_check check (
  (embalagem_altura_cm is null or embalagem_altura_cm between 1 and 200)
  and (embalagem_largura_cm is null or embalagem_largura_cm between 1 and 200)
  and (embalagem_comprimento_cm is null or embalagem_comprimento_cm between 1 and 200)
  and (embalagem_peso_g is null or embalagem_peso_g between 1 and 70000)
);
