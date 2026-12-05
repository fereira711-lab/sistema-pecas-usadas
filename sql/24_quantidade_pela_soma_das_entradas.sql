-- Quantidade da peca pela soma das entradas de estoque (aprovado por Rafael em 2026-12-05).
-- Defeito corrigido: criar, editar ou excluir uma entrada nao atualizava pecas.quantidade, que e o
-- numero conferido por registrar_venda_fifo; a tela mostrava saldo e a venda era recusada.
-- quantidade_vendida, vendas, custos e entradas existentes nao mudam.

begin;

create or replace function public.recalcular_quantidade_da_peca(p_peca_id bigint)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_total integer;
begin
  -- Trava a peca antes de somar: duas entradas ao mesmo tempo nao se atropelam.
  perform 1 from public.pecas where id = p_peca_id for update;

  select coalesce(sum(quantidade_total), 0) into v_total
  from public.entradas_estoque
  where peca_id = p_peca_id;

  update public.pecas
  set quantidade = v_total,
      status = case when quantidade_vendida > 0 and quantidade_vendida >= v_total then 'vendida' else 'em_estoque' end
  where id = p_peca_id;
end;
$$;

create or replace function public.entradas_estoque_atualizar_peca()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op <> 'INSERT' then
    perform public.recalcular_quantidade_da_peca(old.peca_id);
  end if;

  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.peca_id is distinct from old.peca_id) then
    perform public.recalcular_quantidade_da_peca(new.peca_id);
  end if;

  return null;
end;
$$;

drop trigger if exists entradas_estoque_quantidade_da_peca on public.entradas_estoque;

-- O consumo por venda (quantidade_consumida) nao dispara: a propria venda atualiza a peca.
create trigger entradas_estoque_quantidade_da_peca
after insert or delete or update of quantidade_total, peca_id on public.entradas_estoque
for each row execute function public.entradas_estoque_atualizar_peca();

-- Acerto unico das pecas que ja estavam diferentes da soma das entradas.
select public.recalcular_quantidade_da_peca(p.id)
from public.pecas p
join (select peca_id, sum(quantidade_total) as total from public.entradas_estoque group by peca_id) e on e.peca_id = p.id
where p.quantidade <> e.total;

commit;
