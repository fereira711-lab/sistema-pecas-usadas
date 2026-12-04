-- Fecha o acesso sem login a view de saldos (aprovado por Rafael em 2026-12-04).
-- A view roda com as permissoes de quem a criou, entao a RLS das tabelas nao protegia
-- quem chegasse so com a chave publica. Nenhum dado e alterado.
revoke all on table public.vw_saldos_entradas_estoque from anon, public;
