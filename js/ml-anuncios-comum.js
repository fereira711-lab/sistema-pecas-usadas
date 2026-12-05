// O que as telas de anúncios têm em comum: situação, tipo, botões e as ações sobre um anúncio publicado.
// Quem decide e confere é a função ml-anuncio; os botões pedem confirmação antes de escrever.
(function () {
  const TIPOS = { gold_special: "Clássico", gold_pro: "Premium", free: "Grátis" };
  const PERGUNTAS = {
    descricao: "Enviar a descrição deste anúncio ao Mercado Livre?",
    pausar: "Pausar este anúncio no Mercado Livre? Ele deixa de vender até ser reativado.",
    reativar: "Reativar este anúncio no Mercado Livre? Ele volta a vender, com a quantidade igual ao estoque do Pátio.",
    igualar: "Deixar a quantidade do anúncio igual ao estoque do Pátio? Se houve venda no Mercado Livre sem baixa aqui, a unidade volta a ser oferecida."
  };

  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const nomeDoTipo = tipo => TIPOS[tipo] || tipo || "—";

  // "grupo" é o filtro da lista: ativos, pausados, conferir ou outros.
  function classificar(anuncio, saldo) {
    if (anuncio.pedidos?.length) {
      const espera = anuncio.pedidos.every(pedido => pedido.situacao === "aguardando_devolucao");
      return { texto: espera ? "Aguardando devolução" : "Pedido para decidir", pilula: "warning", grupo: "conferir" };
    }
    if (anuncio.estado !== "publicado") return { texto: "Sem confirmação", pilula: "warning", grupo: "conferir" };
    const situacao = anuncio.situacao;
    if (!situacao?.status) return { texto: "Sem leitura", pilula: "neutral", grupo: "conferir" };
    if (situacao.status === "closed") return { texto: "Encerrado", pilula: "neutral", grupo: "outros" };
    if (situacao.status === "paused") return { texto: "Pausado", pilula: "neutral", grupo: "pausados" };
    if (situacao.status === "active") {
      return saldo <= 0 || (Number.isInteger(situacao.quantidade) && situacao.quantidade !== saldo)
        ? { texto: "Conferir quantidade", pilula: "warning", grupo: "conferir" }
        : { texto: "Ativo", pilula: "success", grupo: "ativos" };
    }
    const nomes = { under_review: "Em revisão", inactive: "Inativo" };
    return { texto: nomes[situacao.status] || situacao.status, pilula: "warning", grupo: "conferir" };
  }

  const temAutomacao = anuncio => anuncio?.situacao?.automacao?.tem === "sim";

  // Marcas ao lado da situação.
  function marcas(anuncio) {
    const novidades = anuncio?.novidades || [];
    const id = Number(anuncio?.peca_id);
    const link = (cor, texto) => `<a class="pill pill--${cor}" href="anuncio.html?pecaId=${id}&aba=historico">${texto}</a>`;
    return [
      novidades.some(linha => linha.evento === "venda") ? link("warning", "Venda no Mercado Livre") : "",
      novidades.some(linha => linha.evento !== "venda") ? link("info", "Mudou fora do Pátio") : "",
      temAutomacao(anuncio) ? '<span class="pill pill--info" title="O Mercado Livre controla o preço deste anúncio">Preço automático</span>' : ""
    ].filter(Boolean).join(" ");
  }

  // O que a pessoa precisa saber sobre a automação; "" quando a leitura confirmou que não há.
  function avisoDeAutomacao(anuncio) {
    const automacao = anuncio?.situacao?.automacao;
    if (!automacao || automacao.tem === "indefinida") return "Não foi possível verificar se há automação de preço. Confira no Mercado Livre antes de mudar o preço.";
    if (automacao.tem !== "sim") return "";
    const moeda = valor => window.moedaUtils.formatarMoedaBR(valor);
    const faixa = automacao.minimo && automacao.maximo ? ` entre ${moeda(automacao.minimo)} e ${moeda(automacao.maximo)}` : "";
    const parada = automacao.status && automacao.status.toUpperCase() !== "ACTIVE" ? ` (situação informada: ${automacao.status})` : "";
    return `Automação de preço${parada}: o Mercado Livre ajusta o preço${faixa}. Para mudar o preço, desative a automação no Mercado Livre.`;
  }

  // Sem leitura ainda, oferece pausar: o servidor confere a situação antes de escrever.
  function acoesPossiveis(anuncio, saldo) {
    const publicado = anuncio?.estado === "publicado";
    const status = anuncio?.situacao?.status;
    return {
      atualizar: publicado,
      pausar: publicado && !["paused", "closed"].includes(status),
      reativar: publicado && status === "paused",
      igualar: publicado && ["active", "paused"].includes(status) && saldo > 0 &&
        Number.isInteger(anuncio.situacao.quantidade) && anuncio.situacao.quantidade !== saldo,
      descricao: publicado && anuncio.situacao?.descricao === "nao"
    };
  }

  // Botões de uma linha de lista. "Reativar" fica travado sem estoque.
  function botoes(anuncio, pecaId, saldo, { pausar = true, abrir = "Abrir" } = {}) {
    const pode = acoesPossiveis(anuncio, saldo);
    const id = Number(pecaId);
    const botao = (acao, texto, travado = "") =>
      `<button type="button" class="btn btn--secondary btn--compact" data-acao="${acao}" data-peca="${id}"${travado ? ` disabled title="${travado}"` : ""}>${texto}</button>`;
    return [
      pode.atualizar ? botao("situacao", "Atualizar") : "",
      pode.igualar ? botao("igualar", "Igualar ao estoque") : "",
      pode.reativar ? botao("reativar", "Reativar", saldo > 0 ? "" : "A peça está sem estoque") : "",
      pausar && pode.pausar ? botao("pausar", "Pausar") : "",
      `<a class="btn btn--quiet btn--compact" href="anuncio.html?pecaId=${id}">${escapar(abrir)}</a>`
    ].join("");
  }

  // null = a pessoa desistiu na confirmação.
  async function executar(pecaId, acao) {
    if (PERGUNTAS[acao] && !window.confirm(PERGUNTAS[acao])) return null;
    return window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: Number(pecaId), acao });
  }

  // Liga os botões [data-acao] de um trecho da tela. "concluir" recebe a resposta e redesenha.
  function ligar(elemento, { avisar, concluir }) {
    elemento?.addEventListener("click", async evento => {
      const botao = evento.target.closest("[data-acao]");
      if (!botao) return;
      botao.disabled = true;
      avisar("Consultando o Mercado Livre…");
      try {
        const resposta = await executar(botao.dataset.peca, botao.dataset.acao);
        if (!resposta) { avisar(""); botao.disabled = false; return; }
        concluir(Number(botao.dataset.peca), resposta);
        avisar(resposta.aviso || "Situação atualizada.", resposta.ok === false ? "" : "success");
      } catch (erro) {
        console.error("Erro na ação do anúncio:", erro);
        avisar(erro.message || "Não foi possível consultar.");
        botao.disabled = false;
      }
    });
  }

  window.mlAnuncios = { nomeDoTipo, classificar, temAutomacao, marcas, avisoDeAutomacao, acoesPossiveis, botoes, executar, ligar, escapar };
})();
