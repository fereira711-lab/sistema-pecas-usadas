-- Registro do envio de veiculos compativeis ao anuncio (aprovado por Rafael em 2026-12-04).
-- Guarda o que ja foi enviado e impede dois envios ao mesmo tempo. So a funcao do Supabase grava;
-- as permissoes e politicas de ml_anuncios continuam as mesmas.
alter table public.ml_anuncios add column if not exists veiculos jsonb;
