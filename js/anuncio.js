// Um anúncio publicado: situação, descrição, pausar, reativar e os veículos compatíveis.
// A criação do anúncio fica na tela de postagem (anunciar.js).
(function () {
  const el = id => document.getElementById(id);
  const pecaId = Number(new URLSearchParams(window.location.search).get("pecaId"));
  const BOTOES = { botaoSituacao: "situacao", botaoDescricao: "descricao", botaoPausar: "pausar", botaoReativar: "reativar" };
  let peca = null;
  let saldo = 0;
  let anuncio = null;

  function avisar(texto, tipo = "") {
    el("mensagemAnuncio").textContent = texto;
    el("mensagemAnuncio").className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  function mostrar() {
    const publicado = anuncio.estado === "publicado";
    const situacao = window.mlAnuncios.classificar(anuncio, saldo);
    const pode = window.mlAnuncios.acoesPossiveis(anuncio);
    el("pilulaAnuncio").textContent = situacao.texto;
    el("pilulaAnuncio").className = `pill pill--${situacao.pilula}`;
    el("tipoDoAnuncio").textContent = anuncio.tipo ? window.mlAnuncios.nomeDoTipo(anuncio.tipo) : "";
    el("situacaoAnuncio").textContent = !publicado
      ? "O envio ficou sem confirmação. Não publique de novo: confira antes no Mercado Livre."
      : [anuncio.situacao ? window.mlAnuncioRegras.resumirSituacao(anuncio.situacao) : "Situação ainda não lida.", `${saldo} em estoque`].join(" · ");
    el("botaoSituacao").hidden = !pode.atualizar;
    el("botaoDescricao").hidden = !pode.descricao;
    el("botaoPausar").hidden = !pode.pausar;
    el("botaoReativar").hidden = !pode.reativar;
    el("botaoReativar").disabled = saldo < 1;
    el("botaoReativar").title = saldo < 1 ? "A peça está sem estoque" : "";
    const comLink = /^https:\/\//.test(anuncio.link || "");
    el("linkMercadoLivre").hidden = !comLink;
    if (comLink) el("linkMercadoLivre").href = anuncio.link;
    // Veículos só vão para anúncio confirmado.
    el("envioVeiculos").hidden = !publicado;
  }

  async function agir(acao) {
    const botoes = Object.keys(BOTOES).map(el);
    botoes.forEach(botao => { botao.disabled = true; });
    avisar("Consultando o Mercado Livre…");
    try {
      const resposta = await window.mlAnuncios.executar(peca.id, acao);
      if (!resposta) { avisar(""); return; }
      anuncio.situacao = resposta.situacao;
      avisar(resposta.aviso || "Situação atualizada.", resposta.ok === false ? "" : "success");
    } catch (erro) {
      console.error("Erro na ação do anúncio:", erro);
      // Depois de uma falha, o envio da descrição só volta a ser oferecido após uma nova leitura.
      if (acao === "descricao" && anuncio.situacao) anuncio.situacao.descricao = "indefinida";
      avisar(erro.message || "Não foi possível consultar.");
    } finally {
      botoes.forEach(botao => { botao.disabled = false; });
      mostrar();
    }
  }

  const contarVeiculos = () => { el("contagemVeiculos").textContent = window.mlVeiculos.ler().veiculos.length; };

  async function salvarFicha() {
    // Muda só a lista, a observação e as posições; o resto da ficha continua como a postagem gravou.
    const ficha = { ...peca.mlFicha, ...window.mlVeiculos.ler(), ...window.mlEnvioVeiculos.ler() };
    try {
      await window.supabaseService.salvarFichaAnuncio(peca.id, ficha);
      peca.mlFicha = ficha;
      contarVeiculos();
      return true;
    } catch (erro) {
      console.error("Erro ao salvar a ficha:", erro);
      return false;
    }
  }

  function trocarAba(evento) {
    const botao = evento.target.closest("[data-aba]");
    if (!botao) return;
    el("abasAnuncio").querySelectorAll("[data-aba]").forEach(item => item.setAttribute("aria-pressed", String(item === botao)));
    el("abaResumo").hidden = botao.dataset.aba !== "resumo";
    el("abaVeiculos").hidden = botao.dataset.aba !== "veiculos";
  }

  // Recado deixado pela postagem logo depois de publicar.
  function mostrarRecado() {
    const recado = JSON.parse(window.sessionStorage.getItem("ml:recadoAnuncio") || "null");
    window.sessionStorage.removeItem("ml:recadoAnuncio");
    if (Number(recado?.pecaId) === pecaId) avisar(recado.texto, recado.tipo);
  }

  async function carregar() {
    try {
      const [dados, entradas, ativo] = await Promise.all([
        window.supabaseService.buscarPecaPorId(pecaId),
        window.supabaseService.listarEntradasEstoque(),
        window.supabaseService.buscarAnuncioDaPeca(pecaId)
      ]);
      if (!dados) {
        el("resumoPeca").textContent = "Peça não encontrada";
        return;
      }
      peca = dados;
      anuncio = ativo;
      saldo = window.supabaseService.calcularSaldoPeca(peca, entradas || []).quantidadeDisponivel;
      el("resumoPeca").textContent = [peca.nome, peca.sku].filter(Boolean).join(" · ");
      if (!anuncio) {
        el("linkPostar").href = `anunciar.html?pecaId=${encodeURIComponent(peca.id)}`;
        el("semAnuncio").hidden = false;
        return;
      }
      el("tituloPagina").textContent = anuncio.item_id ? `Anúncio ${anuncio.item_id}` : "Anúncio sem confirmação";
      el("linkPeca").href = `detalhes-produto.html?pecaId=${encodeURIComponent(peca.id)}`;
      el("linkEntrada").href = `detalhes-produto.html?pecaId=${encodeURIComponent(peca.id)}#nova-entrada`;
      window.mlVeiculos.definir(peca.mlFicha || {});
      window.mlEnvioVeiculos.definir(peca.mlFicha || {});
      contarVeiculos();
      el("conteudoAnuncio").hidden = false;
      mostrar();
      mostrarRecado();
    } catch (erro) {
      console.error("Erro ao carregar o anúncio:", erro);
      el("resumoPeca").textContent = "";
      avisar("Não foi possível carregar o anúncio.");
    }
  }

  window.mlEnvioVeiculos.iniciar(() => peca.id, salvarFicha);
  window.mlVeiculos.aoMudar(async () => {
    window.mlEnvioVeiculos.invalidar();
    const salvou = await salvarFicha();
    avisar(salvou ? "Veículos salvos na ficha." : "Não foi possível salvar os veículos. Use Salvar lista.", salvou ? "success" : "");
  });
  el("botaoSalvarFicha").addEventListener("click", async () => {
    const salvou = await salvarFicha();
    avisar(salvou ? "Lista salva." : "Não foi possível salvar a lista.", salvou ? "success" : "");
  });
  el("abasAnuncio").addEventListener("click", trocarAba);
  Object.entries(BOTOES).forEach(([id, acao]) => el(id).addEventListener("click", () => agir(acao)));
  document.addEventListener("auth:sessao-ok", carregar);
})();
