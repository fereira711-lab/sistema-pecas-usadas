// Um anúncio publicado: situação, descrição, pausar, reativar, editar preço e descrição e os veículos compatíveis.
// A criação do anúncio fica na tela de postagem (anunciar.js).
(function () {
  const el = id => document.getElementById(id);
  const pecaId = Number(new URLSearchParams(window.location.search).get("pecaId"));
  const BOTOES = { botaoSituacao: "situacao", botaoDescricao: "descricao", botaoPausar: "pausar", botaoReativar: "reativar" };
  let peca = null;
  let saldo = 0;
  let anuncio = null;
  // Preço e descrição como o Mercado Livre devolveu na última leitura.
  let lido = null;
  // Uma leitura por vez: abrir a tela e a aba Editar usam a mesma.
  let leitura = null;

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
    el("marcasAnuncio").innerHTML = window.mlAnuncios.marcas(anuncio);
    const sobreAutomacao = publicado && anuncio.situacao ? window.mlAnuncios.avisoDeAutomacao(anuncio) : "";
    el("avisoAutomacao").textContent = sobreAutomacao;
    el("avisoAutomacao").hidden = !sobreAutomacao;
    // Preço controlado pela automação não é editado aqui.
    const automatico = window.mlAnuncios.temAutomacao(anuncio);
    el("precoAnuncio").disabled = automatico;
    el("precoNaPeca").disabled = automatico;
    el("avisoPrecoAutomatico").textContent = sobreAutomacao;
    el("avisoPrecoAutomatico").hidden = !sobreAutomacao;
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
    el("abasAnuncio").querySelector('[data-aba="editar"]').hidden = !publicado;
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
    el("abaEditar").hidden = botao.dataset.aba !== "editar";
    el("abaVeiculos").hidden = botao.dataset.aba !== "veiculos";
    if (botao.dataset.aba === "editar" && !lido) atualizar();
  }

  function preencherEdicao(resposta) {
    lido = { preco: resposta.situacao.preco, descricao: resposta.textoDescricao || "" };
    el("precoAnuncio").value = lido.preco ?? "";
    el("textoDescricao").value = lido.descricao;
    conferirEdicao();
  }

  // O que a pessoa mudou em relação à leitura; null se não há o que enviar.
  function alteracoes() {
    if (!lido) return null;
    const preco = Number(el("precoAnuncio").value);
    const descricao = el("textoDescricao").value.trim();
    const mudancas = {
      ...(!window.mlAnuncios.temAutomacao(anuncio) && preco > 0 && preco !== lido.preco ? { preco } : {}),
      ...(descricao && descricao !== lido.descricao.trim() ? { descricao } : {})
    };
    return Object.keys(mudancas).length ? mudancas : null;
  }

  const conferirEdicao = () => { el("botaoSalvarEdicao").disabled = !alteracoes(); };

  // Lê o anúncio no Mercado Livre sem alterar nada; os campos só são preenchidos com o que está lá agora.
  function atualizar({ recado = false } = {}) {
    if (anuncio.estado !== "publicado") return null;
    leitura ??= (async () => {
      lido = null;
      conferirEdicao();
      el("botaoLerEdicao").disabled = true;
      el("botaoSituacao").disabled = true;
      // O recado da postagem continua na tela enquanto a leitura acontece.
      if (!recado) avisar("Atualizando pelo Mercado Livre…");
      try {
        const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, acao: "situacao" });
        anuncio.situacao = resposta.situacao;
        preencherEdicao(resposta);
        mostrar();
        if (!recado) avisar("");
      } catch (erro) {
        console.error("Erro ao atualizar o anúncio:", erro);
        avisar(`${erro.message || "Não foi possível ler o anúncio."} A tela mostra a última leitura.`);
      } finally {
        el("botaoLerEdicao").disabled = false;
        el("botaoSituacao").disabled = false;
        leitura = null;
      }
    })();
    return leitura;
  }

  async function salvarEdicao() {
    const mudancas = alteracoes();
    if (!mudancas) return;
    const resumo = [
      "Salvar no Mercado Livre?",
      mudancas.preco ? `Preço: ${window.moedaUtils.formatarMoedaBR(lido.preco)} → ${window.moedaUtils.formatarMoedaBR(mudancas.preco)}` : "",
      mudancas.preco ? window.mlAnuncios.avisoDeAutomacao(anuncio) : "",
      mudancas.descricao ? "Descrição: o texto atual será substituído." : ""
    ].filter(Boolean).join("\n");
    if (!window.confirm(resumo)) return;

    const guardarNaPeca = el("precoNaPeca").checked;
    el("botaoSalvarEdicao").disabled = true;
    avisar("Enviando ao Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, acao: "editar", ...mudancas, conferido: lido });
      anuncio.situacao = resposta.situacao;
      let aviso = resposta.aviso || "Anúncio atualizado.";
      let deuCerto = resposta.ok !== false;
      if (resposta.precoAlterado && guardarNaPeca) {
        try {
          await window.supabaseService.definirPrecoPeca(peca.id, resposta.precoAlterado);
          peca.precoVenda = resposta.precoAlterado;
        } catch (erro) {
          console.error("Erro ao gravar o preço na peça:", erro);
          aviso += " O preço da peça no Pátio não foi gravado.";
          deuCerto = false;
        }
      }
      // Se algo falhou, o que a pessoa digitou continua na tela; "Ler de novo" traz o atual.
      if (resposta.ok !== false) preencherEdicao(resposta);
      else lido = null;
      mostrar();
      avisar(aviso, deuCerto ? "success" : "");
    } catch (erro) {
      console.error("Erro ao editar o anúncio:", erro);
      lido = null;
      avisar(`${erro.message || "Não foi possível salvar."} Clique em Ler de novo antes de tentar outra vez.`);
    }
  }

  // Recado deixado pela postagem logo depois de publicar.
  function mostrarRecado() {
    const recado = JSON.parse(window.sessionStorage.getItem("ml:recadoAnuncio") || "null");
    window.sessionStorage.removeItem("ml:recadoAnuncio");
    if (Number(recado?.pecaId) !== pecaId) return false;
    avisar(recado.texto, recado.tipo);
    return true;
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
      await atualizar({ recado: mostrarRecado() });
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
  el("precoAnuncio").addEventListener("input", conferirEdicao);
  el("textoDescricao").addEventListener("input", conferirEdicao);
  el("botaoLerEdicao").addEventListener("click", () => atualizar());
  el("botaoSalvarEdicao").addEventListener("click", salvarEdicao);
  Object.entries(BOTOES).forEach(([id, acao]) => el(id).addEventListener("click", () => agir(acao)));
  document.addEventListener("auth:sessao-ok", carregar);
})();
