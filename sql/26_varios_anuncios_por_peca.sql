-- Varios anuncios por peca (aprovado por Rafael em 2026-12-05).
-- So troca a trava: publicados passam a ser livres; um envio em andamento ou sem confirmacao
-- continua travando a peca, para um clique repetido nao criar dois anuncios. Nenhum dado e alterado.
-- Aplicar SO DEPOIS de publicar as funcoes que ja aceitam mais de um anuncio por peca.

begin;

drop index if exists public.ml_anuncios_um_ativo_por_peca;
create unique index if not exists ml_anuncios_um_envio_por_peca
  on public.ml_anuncios (peca_id) where estado in ('enviando', 'sem_resposta');

commit;
