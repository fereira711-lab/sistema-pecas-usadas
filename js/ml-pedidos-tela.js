// Avisos de pedido do Mercado Livre que esperam uma decisão, no anúncio e no detalhe da peça
// (caixa #pedidosPendentes). Quem muda o estoque é a função ml-anuncio, no clique da pessoa.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const unidades = quantidade => `${quantidade} un.`;
  const PERGUNTAS = {
    devolver: pedido => `Devolver ${unidades(pedido.quantidade)} ao estoque? A venda deste pedido é desfeita e o anúncio fica igual ao estoque.`,
    manter: pedido => `Manter ${unidades(pedido.quantidade)} fora do estoque? A venda continua registrada e o anúncio fica igual ao estoque.`,
    dispensar: () => "Dispensar este aviso? O estoque não muda."
  };

  function texto(pedido) {
    return pedido.situacao === "cancelado"
      ? `Pedido ${pedido.pedido_id} cancelado (${unidades(pedido.quantidade)}). Ajustar o estoque?`
      : `Pedido ${pedido.pedido_id} pago (${unidades(pedido.quantidade)}), mas o Pátio não tinha estoque para dar baixa.`;
  }

  function desenhar(pedido) {
    const botao = (decisao, nome, tipo) => `<button type="button" class="btn btn--${tipo} btn--compact" data-pedido="${Number(pedido.id)}" data-decisao="${decisao}">${nome}</button>`;
    const botoes = pedido.situacao === "cancelado"
      ? `${botao("devolver", "Adicionar ao estoque", "primary")} ${botao("manter", "Não adicionar", "secondary")}`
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
      if (!pedido || !window.confirm(PERGUNTAS[decisao](pedido))) return;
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

  window.mlPedidos = { mostrar, texto };
})();
