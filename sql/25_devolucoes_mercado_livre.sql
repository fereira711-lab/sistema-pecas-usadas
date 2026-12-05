-- Devolucoes e cancelamento de pedido ja enviado (aprovado por Rafael em 2026-12-05).
-- Pedido enviado que e cancelado, ou que abre devolucao, fica "aguardando a devolucao chegar":
-- o estoque so muda quando uma pessoa confirmar. Nenhuma venda, entrada ou pedido existente e alterado.
-- Nao guarda dado de comprador.

begin;

alter table public.ml_pedidos
  add column if not exists envio_id text,
  add column if not exists envio_situacao text,
  add column if not exists enviado_em timestamptz,
  add column if not exists reclamacao_id text,
  add column if not exists devolucao_situacao text;

alter table public.ml_pedidos drop constraint if exists ml_pedidos_situacao_check;
alter table public.ml_pedidos add constraint ml_pedidos_situacao_check
  check (situacao in ('baixado', 'cancelado', 'aguardando_devolucao', 'sem_estoque', 'devolvido', 'mantido', 'sem_baixa', 'anterior'));

drop index if exists public.ml_pedidos_pendentes;
create index ml_pedidos_pendentes
  on public.ml_pedidos (peca_id) where situacao in ('cancelado', 'aguardando_devolucao', 'sem_estoque');

-- A assinatura ganha os dados do envio, com valor padrao: a funcao publicada continua funcionando.
drop function if exists public.ml_registrar_pedido(text, text, bigint, bigint, integer, numeric, text, timestamptz, date);

create or replace function public.ml_registrar_pedido(
  p_pedido_id text,
  p_item_id text,
  p_anuncio_id bigint,
  p_peca_id bigint,
  p_quantidade integer,
  p_valor_unitario numeric,
  p_status text,
  p_criado_no_ml timestamptz,
  p_data_venda date,
  p_envio_id text default null,
  p_envio_situacao text default null,
  p_enviado_em timestamptz default null
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_pedido public.ml_pedidos%rowtype;
  v_saldo integer;
  v_venda_id bigint;
  v_situacao text;
begin
  if p_status not in ('paid', 'cancelled') then
    return null;
  end if;

  -- Dois avisos do mesmo pedido ao mesmo tempo esperam a vez.
  perform pg_advisory_xact_lock(hashtext(p_pedido_id || '/' || p_item_id));

  select * into v_pedido from public.ml_pedidos
  where pedido_id = p_pedido_id and item_id = p_item_id;

  if found then
    v_situacao := v_pedido.situacao;
    if p_status = 'cancelled' and v_situacao = 'baixado' then
      -- Ja enviado: a peca esta com o comprador ou no caminho, so se decide quando voltar.
      v_situacao := case when coalesce(v_pedido.enviado_em, p_enviado_em) is null then 'cancelado' else 'aguardando_devolucao' end;
    elsif p_status = 'cancelled' and v_situacao = 'sem_estoque' then
      v_situacao := 'sem_baixa';
    elsif v_situacao = 'cancelado' and v_pedido.enviado_em is null and p_enviado_em is not null then
      -- So agora se soube que tinha sido enviado.
      v_situacao := 'aguardando_devolucao';
    end if;

    update public.ml_pedidos
    set situacao = v_situacao,
        envio_id = coalesce(p_envio_id, envio_id),
        envio_situacao = coalesce(p_envio_situacao, envio_situacao),
        enviado_em = coalesce(enviado_em, p_enviado_em),
        atualizado_em = case when situacao is distinct from v_situacao then now() else atualizado_em end
    where id = v_pedido.id;
    return v_situacao;
  end if;

  if p_status = 'cancelled' then
    -- Cancelado sem ter sido baixado: fica registrado para um "pago" atrasado nao baixar.
    v_situacao := 'sem_baixa';
  elsif p_criado_no_ml is null or p_criado_no_ml < timestamptz '2026-12-04 00:00:00-03' then
    v_situacao := 'anterior';
  else
    select coalesce(sum(quantidade_total - quantidade_consumida), 0) into v_saldo
    from public.entradas_estoque where peca_id = p_peca_id;

    if v_saldo < p_quantidade then
      v_situacao := 'sem_estoque';
    else
      begin
        v_venda_id := public.registrar_venda_fifo(
          p_peca_id => p_peca_id,
          p_quantidade => p_quantidade,
          p_valor_unitario => p_valor_unitario,
          p_canal_venda => 'Mercado Livre',
          p_data_venda => p_data_venda,
          p_observacoes => 'Pedido ' || p_pedido_id || ' do Mercado Livre'
        );
        v_situacao := 'baixado';
      exception
        -- Estoque da peca divergente das entradas: avisa em vez de ficar tentando.
        when raise_exception then
          v_situacao := 'sem_estoque';
      end;
    end if;
  end if;

  insert into public.ml_pedidos (pedido_id, item_id, anuncio_id, peca_id, quantidade, situacao, venda_id, envio_id, envio_situacao, enviado_em)
  values (p_pedido_id, p_item_id, p_anuncio_id, p_peca_id, p_quantidade, v_situacao, v_venda_id, p_envio_id, p_envio_situacao, p_enviado_em);

  return v_situacao;
end;
$$;

create or replace function public.ml_decidir_pedido(p_id bigint, p_peca_id bigint, p_decisao text, p_usuario uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_pedido public.ml_pedidos%rowtype;
  v_venda public.vendas%rowtype;
  v_copia jsonb;
  v_situacao text;
begin
  select * into v_pedido from public.ml_pedidos where id = p_id and peca_id = p_peca_id for update;
  if not found then
    raise exception 'Pedido nao encontrado.';
  end if;

  if p_decisao = 'dispensar' and v_pedido.situacao = 'sem_estoque' then
    v_situacao := 'sem_baixa';
  elsif p_decisao = 'manter' and v_pedido.situacao in ('cancelado', 'aguardando_devolucao') then
    v_situacao := 'mantido';
    update public.vendas
    set observacoes = concat_ws(' · ', observacoes, 'Cancelada ou devolvida no Mercado Livre; estoque nao devolvido')
    where id = v_pedido.venda_id;
  elsif p_decisao = 'devolver' and v_pedido.situacao in ('cancelado', 'aguardando_devolucao') then
    v_situacao := 'devolvido';
    select * into v_venda from public.vendas where id = v_pedido.venda_id for update;
    if not found then
      raise exception 'A venda deste pedido nao existe mais. Confira o estoque da peca.';
    end if;
    perform 1 from public.pecas where id = v_venda.peca_id for update;

    v_copia := jsonb_build_object(
      'venda', to_jsonb(v_venda),
      'consumos', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from public.venda_consumos_estoque c where c.venda_id = v_venda.id),
      'custos', (select coalesce(jsonb_agg(to_jsonb(k)), '[]'::jsonb) from public.custos_venda k where k.venda_id = v_venda.id)
    );

    -- As unidades voltam para as mesmas entradas de onde sairam.
    update public.entradas_estoque e
    set quantidade_consumida = e.quantidade_consumida - c.total
    from (
      select entrada_estoque_id, sum(quantidade_consumida) as total
      from public.venda_consumos_estoque
      where venda_id = v_venda.id
      group by entrada_estoque_id
    ) c
    where e.id = c.entrada_estoque_id;

    update public.pecas
    set quantidade_vendida = quantidade_vendida - v_venda.quantidade_vendida,
        status = case when quantidade_vendida - v_venda.quantidade_vendida >= quantidade then 'vendida' else 'em_estoque' end
    where id = v_venda.peca_id;

    delete from public.custos_venda where venda_id = v_venda.id;
    delete from public.venda_consumos_estoque where venda_id = v_venda.id;
    delete from public.vendas where id = v_venda.id;
  else
    raise exception 'Este pedido ja foi resolvido. Atualize a pagina.';
  end if;

  update public.ml_pedidos
  set situacao = v_situacao, venda_desfeita = coalesce(v_copia, venda_desfeita),
      decidido_em = now(), atualizado_em = now(), usuario_id = p_usuario
  where id = p_id;
end;
$$;

-- Reclamacao com devolucao. Aberta: o pedido passa a esperar a peca voltar. Desistida: volta ao que era.
create or replace function public.ml_registrar_devolucao(
  p_pedido_id text,
  p_reclamacao_id text,
  p_devolucao_situacao text,
  p_aberta boolean,
  p_pedido_cancelado boolean
)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_pedido public.ml_pedidos%rowtype;
  v_situacao text;
  v_mudaram integer := 0;
begin
  for v_pedido in
    select * from public.ml_pedidos where pedido_id = p_pedido_id order by item_id
  loop
    -- A mesma trava do aviso de pedido, para os dois nao se atropelarem.
    perform pg_advisory_xact_lock(hashtext(v_pedido.pedido_id || '/' || v_pedido.item_id));
    select * into v_pedido from public.ml_pedidos where id = v_pedido.id for update;

    v_situacao := v_pedido.situacao;
    if p_aberta and v_situacao in ('baixado', 'cancelado') then
      v_situacao := 'aguardando_devolucao';
    elsif not p_aberta and v_situacao = 'aguardando_devolucao' and v_pedido.reclamacao_id = p_reclamacao_id then
      v_situacao := case when p_pedido_cancelado then 'cancelado' else 'baixado' end;
    end if;

    update public.ml_pedidos
    set situacao = v_situacao,
        reclamacao_id = p_reclamacao_id,
        devolucao_situacao = p_devolucao_situacao,
        atualizado_em = case when situacao is distinct from v_situacao then now() else atualizado_em end
    where id = v_pedido.id;

    if v_situacao <> v_pedido.situacao then
      v_mudaram := v_mudaram + 1;
    end if;
  end loop;

  return v_mudaram;
end;
$$;

revoke all on function public.ml_registrar_pedido(text, text, bigint, bigint, integer, numeric, text, timestamptz, date, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.ml_decidir_pedido(bigint, bigint, text, uuid) from public, anon, authenticated;
revoke all on function public.ml_registrar_devolucao(text, text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.ml_registrar_pedido(text, text, bigint, bigint, integer, numeric, text, timestamptz, date, text, text, timestamptz) to service_role;
grant execute on function public.ml_decidir_pedido(bigint, bigint, text, uuid) to service_role;
grant execute on function public.ml_registrar_devolucao(text, text, text, boolean, boolean) to service_role;

commit;

notify pgrst, 'reload schema';
