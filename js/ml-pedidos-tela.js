// Avisos de pedido do Mercado Livre que esperam uma decisão, no anúncio e no detalhe da peça
// (caixa #pedidosPendentes), e a marca das vendas canceladas nas listas de vendas.
// Quem muda o estoque é a função ml-anuncio, no clique da pessoa.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const unidades = quantidade => `${quantidade} un.`;
  const PERGUNTAS = {
    devolver: pedido => `Devolver ${unidades(pedido.quantidade)} ao estoque? A venda deste pedido é desfeita e o anúncio fica igual ao estoque.`,
    manter: pedido => `Manter ${unidades(pedido.quantidade)} fora do estoque? A venda continua registrada e o anúncio fica igual ao estoque.`,
    dispensar: () => "Dispensar este aviso? O estoque não muda."
  };
  const CHEGOU = pedido => `A peça já chegou? Adicionar ${unidades(pedido.quantidade)} ao estoque desfaz a venda e iguala o anúncio ao estoque.`;
  const MARCAS = { cancelado: "Cancelada, a decidir", aguardando_devolucao: "Aguardando devolução", mantido: "Cancelada, sem voltar ao estoque", devolvido: "Cancelada, estoque devolvido" };
  const aDecidir = pedido => ["cancelado", "aguardando_devolucao"].includes(pedido.situacao);

  function texto(pedido) {
    if (pedido.situacao === "aguardando_devolucao") {
      return `Pedido ${pedido.pedido_id}: aguardando a devolução chegar (${unidades(pedido.quantidade)}). Confirme só com a peça em mãos.`;
    }
    return pedido.situacao === "cancelado"
      ? `Pedido ${pedido.pedido_id} cancelado (${unidades(pedido.quantidade)}). Ajustar o estoque?`
      : `Pedido ${pedido.pedido_id} pago (${unidades(pedido.quantidade)}), mas o Pátio não tinha estoque para dar baixa.`;
  }

  function desenhar(pedido) {
    const botao = (decisao, nome, tipo) => `<button type="button" class="btn btn--${tipo} btn--compact" data-pedido="${Number(pedido.id)}" data-decisao="${decisao}">${nome}</button>`;
    const chegou = pedido.situacao === "aguardando_devolucao" ? "Chegou: adicionar ao estoque" : "Adicionar ao estoque";
    const botoes = aDecidir(pedido)
      ? `${botao("devolver", chegou, "primary")} ${botao("manter", "Não adicionar", "secondary")}`
      : `<a class="btn btn--secondary btn--compact" href="cadastro-venda.html?pecaId=${Number(pedido.peca_id)}">Registrar venda</a> ${botao("dispensar", "Dispensar", "quiet")}`;
    return `<p><span class="pill pill--warning">Mercado Livre</span> ${escapar(texto(pedido))}</p><p class="acoes-anuncio">${botoes}</p>`;
  }

  async function mostrar(pecaId, aoResolver) {
    const caixa = document.getElementById("pedidosPendentes");
    if (!caixa) return;
    let pedidos = [];

    async function carregar(recado = "") {
      try {
        pedidos = await window.supabaseService.listarPedidosPendentes(pecaId) || [];
      } catch (erro) {
        console.error("Erro ao ler os pedidos do Mercado Livre:", erro);
        recado = recado || "Não foi possível conferir os pedidos do Mercado Livre.";
      }
      caixa.innerHTML = `${pedidos.map(desenhar).join("")}<p role="status">${escapar(recado)}</p>`;
      caixa.hidden = !pedidos.length && !recado;
    }

    caixa.onclick = async evento => {
      const botao = evento.target.closest("[data-decisao]");
      if (!botao) return;
      const pedido = pedidos.find(linha => Number(linha.id) === Number(botao.dataset.pedido));
      const decisao = botao.dataset.decisao;
      if (!pedido) return;
      const pergunta = decisao === "devolver" && pedido.situacao === "aguardando_devolucao" ? CHEGOU : PERGUNTAS[decisao];
      if (!window.confirm(pergunta(pedido))) return;
      caixa.querySelectorAll("button").forEach(outro => { outro.disabled = true; });
      try {
        const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: Number(pecaId), acao: decisao, pedido: Number(pedido.id) });
        await carregar(resposta.aviso || "");
        await aoResolver?.(resposta);
      } catch (erro) {
        console.error("Erro ao resolver o pedido:", erro);
        await carregar(erro.message || "Não foi possível resolver o pedido.");
      }
    };

    await carregar();
  }

  // Para as listas de vendas: a marca das vendas que ainda existem e as que foram desfeitas.
  function separarCanceladas(registros) {
    const marcas = new Map();
    const desfeitas = [];
    for (const registro of registros || []) {
      if (registro.situacao !== "devolvido") {
        if (registro.venda_id) marcas.set(Number(registro.venda_id), MARCAS[registro.situacao]);
      } else if (registro.venda) {
        desfeitas.push({
          pedidoId: registro.pedido_id,
          pecaId: Number(registro.peca_id),
          dataVenda: registro.venda.data_venda,
          canalVenda: registro.venda.canal_venda,
          quantidadeVendida: Number(registro.venda.quantidade_vendida || 0),
          valorTotal: Number(registro.venda.valor_total || 0),
          observacoes: registro.venda.observacoes || "",
          marca: MARCAS.devolvido
        });
      }
    }
    return { marcas, desfeitas };
  }

  window.mlPedidos = { mostrar, texto, separarCanceladas };
})();
