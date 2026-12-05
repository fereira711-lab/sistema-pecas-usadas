// Um anúncio publicado: situação, descrição, pausar, reativar, editar preço e descrição e os veículos compatíveis.
// A criação do anúncio fica na tela de postagem (anunciar.js).
(function () {
  const el = id => document.getElementById(id);
  const pecaId = Number(new URLSearchParams(window.location.search).get("pecaId"));
  const BOTOES = { botaoSituacao: "situacao", botaoDescricao: "descricao", botaoPausar: "pausar", botaoReativar: "reativar", botaoIgualar: "igualar" };
  let peca = null;
  let saldo = 0;
  let anuncio = null;
  // Todos os anúncios da peça; "anuncio" é o aberto na tela.
  let anuncios = [];
  // Preço e descrição como o Mercado Livre devolveu na última leitura.
  let lido = null;
  // Uma leitura por vez: abrir a tela e a aba Editar usam a mesma.
  let leitura = null;
  // null = histórico ainda não carregado.
  let historico = null;

  function avisar(texto, tipo = "") {
    el("mensagemAnuncio").textContent = texto;
    el("mensagemAnuncio").className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  // Troca entre os anúncios da peça e criação de mais um.
  function desenharIrmaos() {
    const { escapar, classificar, endereco, nomeDoTipo } = window.mlAnuncios;
    const itens = anuncios.map(item => {
      const situacao = classificar(item, saldo);
      const dados = [nomeDoTipo(item.situacao?.tipo || item.tipo), window.mlCamposAnuncio.texto("preco", item, peca)].join(" · ");
      return `<a class="irmaos__item" href="${endereco(peca.id, item.item_id)}"${item === anuncio ? ' aria-current="true"' : ""}><strong>${escapar(dados)}</strong><span><span class="pill pill--${situacao.pilula}">${escapar(situacao.texto)}</span> <span class="mono">${escapar(item.item_id || "Sem confirmação")}</span></span></a>`;
    }).join("");
    const livre = anuncios.every(item => item.estado === "publicado");
    el("irmaosAnuncio").innerHTML = `<span class="field__label">Anúncios desta peça (${anuncios.length})</span><span class="irmaos__lista">${itens}</span>${livre
      ? `<a class="btn btn--secondary btn--compact" href="anunciar.html?pecaId=${Number(peca.id)}&outro=1">Criar outro anúncio</a>`
      : '<span class="field__hint">Confira o envio sem confirmação antes de criar outro.</span>'}`;
  }

  function mostrar() {
    desenharIrmaos();
    const publicado = anuncio.estado === "publicado";
    const situacao = window.mlAnuncios.classificar(anuncio, saldo);
    const pode = window.mlAnuncios.acoesPossiveis(anuncio, saldo);
    desenharResumo(situacao);
    const sobreAutomacao = publicado && anuncio.situacao ? window.mlAnuncios.avisoDeAutomacao(anuncio) : "";
    el("avisoAutomacao").textContent = sobreAutomacao;
    el("avisoAutomacao").hidden = !sobreAutomacao;
    // Preço controlado pela automação não é editado aqui.
    const automatico = window.mlAnuncios.temAutomacao(anuncio);
    el("precoAnuncio").disabled = automatico;
    el("precoNaPeca").disabled = automatico;
    el("avisoPrecoAutomatico").textContent = sobreAutomacao;
    el("avisoPrecoAutomatico").hidden = !sobreAutomacao;
    el("situacaoAnuncio").textContent = !publicado
      ? "O envio ficou sem confirmação. Não publique de novo: confira antes no Mercado Livre."
      : anuncio.situacao ? window.mlAnuncioRegras.complementarSituacao(anuncio.situacao) : "Situação ainda não lida.";
    el("situacaoAnuncio").hidden = !el("situacaoAnuncio").textContent;
    el("botaoSituacao").hidden = !pode.atualizar;
    el("botaoDescricao").hidden = !pode.descricao;
    el("botaoPausar").hidden = !pode.pausar;
    el("botaoReativar").hidden = !pode.reativar;
    el("botaoIgualar").hidden = !pode.igualar;
    el("botaoReativar").disabled = saldo < 1;
    el("botaoReativar").title = saldo < 1 ? "A peça está sem estoque" : "";
    // O Mercado Livre devolve o endereço do anúncio com "http".
    const link = String(anuncio.link || "").replace(/^http:\/\//, "https://");
    const comLink = link.startsWith("https://");
    el("linkMercadoLivre").hidden = !comLink;
    if (comLink) el("linkMercadoLivre").href = link;
    // Veículos só vão para anúncio confirmado.
    el("envioVeiculos").hidden = !publicado;
    el("botaoLerEdicao").hidden = !publicado;
    const abaEdicao = el("abasAnuncio").querySelector('[data-aba="editar"]');
    abaEdicao.hidden = !publicado;
    // Envio sem confirmação não tem o que editar.
    if (!publicado && !el("abaEditar").hidden) el("abasAnuncio").querySelector('[data-aba="historico"]').click();
  }

  // SKU, título e estoque sempre; o resto conforme a escolha guardada neste computador.
  function desenharResumo(situacao) {
    const campos = window.mlCamposAnuncio;
    const { escapar, marcas } = window.mlAnuncios;
    const escolha = campos.ler();
    el("skuAnuncio").textContent = [anuncio.item_id || "Sem confirmação", peca.sku || "Sem SKU"].join(" · ");
    el("tituloAnuncio").textContent = campos.titulo(anuncio, peca);
    el("fotoAnuncio").hidden = !escolha.includes("foto");
    el("fotoAnuncio").innerHTML = campos.foto(peca);
    const item = (nome, valor) => `<span><span class="faixa__rotulo">${nome}</span> <strong>${valor}</strong></span>`;
    const marcado = marcas(anuncio);
    el("dadosAnuncio").innerHTML = [
      item("Estoque", `${saldo} un.`),
      ...campos.CAMPOS.filter(campo => campo.id !== "foto" && escolha.includes(campo.id)).map(campo => (campo.id === "situacao"
        ? `<span><span class="pill pill--${situacao.pilula}">${escapar(situacao.texto)}</span> ${marcado}</span>`
        : item(campo.coluna || campo.nome, escapar(campos.texto(campo.id, anuncio, peca))))),
      !escolha.includes("situacao") && marcado ? `<span>${marcado}</span>` : ""
    ].join("");
  }

  async function agir(acao) {
    const botoes = Object.keys(BOTOES).map(el);
    botoes.forEach(botao => { botao.disabled = true; });
    avisar("Consultando o Mercado Livre…");
    try {
      const resposta = await window.mlAnuncios.executar(peca.id, acao, anuncio.item_id);
      if (!resposta) { avisar(""); return; }
      anuncio.situacao = resposta.situacao;
      const sucesso = resposta.ok !== false && !resposta.historicoFalhou;
      avisar(comHistorico(resposta, resposta.aviso || "Situação atualizada."), sucesso ? "success" : "");
    } catch (erro) {
      console.error("Erro na ação do anúncio:", erro);
      // Depois de uma falha, o envio da descrição só volta a ser oferecido após uma nova leitura.
      if (acao === "descricao" && anuncio.situacao) anuncio.situacao.descricao = "indefinida";
      avisar(erro.message || "Não foi possível consultar.");
    } finally {
      botoes.forEach(botao => { botao.disabled = false; });
      mostrar();
      carregarHistorico();
    }
  }

  const comHistorico = (resposta, texto) => (resposta.historicoFalhou ? `${texto} O histórico desta leitura não foi gravado.`.trim() : texto);

  function desenharHistorico() {
    const { descrever, onde, dataHora, origemDaHora, eNovidade } = window.mlHistorico;
    const { escapar } = window.mlAnuncios;
    const novas = historico.filter(eNovidade);
    el("contagemNovidades").textContent = novas.length;
    el("contagemNovidades").hidden = !novas.length;
    el("botaoMarcarVisto").hidden = !novas.length;
    el("resumoHistorico").textContent = novas.length
      ? `${novas.length} ${novas.length === 1 ? "novidade" : "novidades"} fora do Pátio`
      : historico.length ? "Nada novo fora do Pátio" : "Nenhuma mudança registrada desde que o histórico começou.";

    const linhas = historico.map(linha => {
      const lugar = onde(linha);
      const { texto, textos } = descrever(linha);
      const longo = textos
        ? `<details class="historico-texto"><summary>Ver o antes e o depois</summary><strong>Antes</strong><p>${escapar(textos.antes)}</p><strong>Depois</strong><p>${escapar(textos.depois)}</p></details>`
        : "";
      const qual = anuncios.length > 1 ? linha.item_id : "";
      return { quando: linha.ocorrido_em, hora: dataHora(linha.ocorrido_em), nota: [origemDaHora(linha), qual].filter(Boolean).join(" · "), lugar, texto, longo, nova: eNovidade(linha) };
    });
    // A publicação vem do próprio envio.
    for (const item of anuncios.filter(linha => linha.estado === "publicado" && linha.criado_em)) {
      linhas.push({ quando: item.criado_em, hora: dataHora(item.criado_em), nota: anuncios.length > 1 ? item.item_id : "", lugar: { texto: "No Pátio", pilula: "neutral" }, texto: "Anúncio publicado", longo: "", nova: false });
    }
    linhas.sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
    el("linhasHistorico").innerHTML = linhas.map(linha => `<tr>
      <td data-label="Quando"><div class="item-cell__text"><span class="cell-nowrap">${escapar(linha.hora)}</span><span class="item-cell__meta">${escapar(linha.nota)}</span></div></td>
      <td data-label="Onde"><span class="pill pill--${linha.lugar.pilula}">${escapar(linha.lugar.texto)}</span>${linha.nova ? ' <span class="pill pill--warning">Novo</span>' : ""}</td>
      <td data-label="O que aconteceu"><div class="historico-oque">${escapar(linha.texto)}${linha.longo}</div></td>
    </tr>`).join("");
  }

  async function carregarHistorico() {
    try {
      historico = await window.supabaseService.listarHistoricoAnuncio(pecaId) || [];
      desenharHistorico();
    } catch (erro) {
      console.error("Erro ao carregar o histórico:", erro);
      el("resumoHistorico").textContent = "Não foi possível carregar o histórico.";
    }
  }

  async function marcarVisto() {
    const ids = (historico || []).filter(window.mlHistorico.eNovidade).map(linha => linha.id);
    if (!ids.length) return;
    el("botaoMarcarVisto").disabled = true;
    try {
      await window.supabaseService.marcarHistoricoVisto(ids);
      await carregarHistorico();
      window.sidebarNavegacao?.recalcularContadorAtencao();
    } catch (erro) {
      console.error("Erro ao marcar como visto:", erro);
      avisar("Não foi possível marcar como visto.");
    } finally {
      el("botaoMarcarVisto").disabled = false;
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
    el("abaEditar").hidden = botao.dataset.aba !== "editar";
    el("abaHistorico").hidden = botao.dataset.aba !== "historico";
    el("abaVeiculos").hidden = botao.dataset.aba !== "veiculos";
    if (botao.dataset.aba === "editar") {
      if (lido) window.mlEditarAnuncio.abrir();
      else atualizar({ forcar: true });
    }
    if (botao.dataset.aba === "historico") carregarHistorico();
  }

  // "forcar" vazio preserva o que a pessoa digitou e ainda não enviou.
  function preencherEdicao(resposta, forcar = []) {
    window.mlEditarAnuncio.preencher(resposta, forcar);
    if (!forcar.includes("preco") && alteracoes()) return;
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

  const conferirEdicao = () => { el("botaoSalvarEdicao").disabled = !lido || !(alteracoes() || window.mlEditarAnuncio.cartaoDeVenda()); };

  // Lê o anúncio no Mercado Livre sem alterar nada; os campos só são preenchidos com o que está lá agora.
  function atualizar({ recado = false, forcar = false } = {}) {
    if (anuncio.estado !== "publicado") return null;
    leitura ??= (async () => {
      if (forcar) lido = null;
      conferirEdicao();
      el("botaoLerEdicao").disabled = true;
      el("botaoSituacao").disabled = true;
      // O recado da postagem continua na tela enquanto a leitura acontece.
      if (!recado) avisar("Atualizando pelo Mercado Livre…");
      try {
        const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, ...window.mlAnuncios.alvo(), acao: "situacao" });
        anuncio.situacao = resposta.situacao;
        preencherEdicao(resposta, forcar ? window.mlEditarAnuncio.TODAS : []);
        mostrar();
        if (!recado) avisar(comHistorico(resposta, ""));
        carregarHistorico();
        window.mlQualidade.mostrar(peca.id, anuncio.item_id);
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

  // Uma parte do anúncio salva sozinha (fotos, características e envio).
  async function salvarParte(parte, mudancas, conferido) {
    avisar("Enviando ao Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, ...window.mlAnuncios.alvo(), acao: "editar", ...mudancas, conferido });
      anuncio.situacao = resposta.situacao;
      const deuCerto = resposta.ok !== false && !resposta.historicoFalhou;
      // Se algo falhou, o que a pessoa escolheu continua na tela; "Ler de novo" traz o atual.
      if (resposta.ok !== false) preencherEdicao(resposta, [parte]);
      mostrar();
      avisar(comHistorico(resposta, resposta.aviso || "Anúncio atualizado."), deuCerto ? "success" : "");
      carregarHistorico();
      window.mlQualidade.mostrar(peca.id, anuncio.item_id);
    } catch (erro) {
      console.error("Erro ao editar o anúncio:", erro);
      avisar(erro.message || "Não foi possível salvar. Clique em Ler de novo antes de tentar outra vez.");
    }
  }

  // Um botão só para título, preço, tipo, garantia e descrição.
  async function salvarEdicao() {
    const mudancas = alteracoes();
    const venda = window.mlEditarAnuncio.cartaoDeVenda();
    if (!lido || (!mudancas && !venda)) return;
    const resumo = [
      "Salvar no Mercado Livre?",
      ...(venda?.linhas || []),
      mudancas?.preco ? `Preço: ${window.moedaUtils.formatarMoedaBR(lido.preco)} → ${window.moedaUtils.formatarMoedaBR(mudancas.preco)}` : "",
      mudancas?.preco ? window.mlAnuncios.avisoDeAutomacao(anuncio) : "",
      mudancas?.descricao ? "Descrição: o texto atual será substituído." : ""
    ].filter(Boolean).join("\n");
    if (!window.confirm(resumo)) return;

    const guardarNaPeca = el("precoNaPeca").checked;
    el("botaoSalvarEdicao").disabled = true;
    avisar("Enviando ao Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, ...window.mlAnuncios.alvo(), acao: "editar", ...mudancas, ...venda?.mudancas, conferido: { ...lido, ...venda?.conferido } });
      anuncio.situacao = resposta.situacao;
      let aviso = comHistorico(resposta, resposta.aviso || "Anúncio atualizado.");
      let deuCerto = resposta.ok !== false && !resposta.historicoFalhou;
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
      if (resposta.ok !== false) preencherEdicao(resposta, ["preco", "titulo", "venda"]);
      else lido = null;
      mostrar();
      avisar(aviso, deuCerto ? "success" : "");
      carregarHistorico();
      window.mlQualidade.mostrar(peca.id, anuncio.item_id);
    } catch (erro) {
      console.error("Erro ao editar o anúncio:", erro);
      lido = null;
      avisar(`${erro.message || "Não foi possível salvar."} Clique em Ler de novo antes de tentar outra vez.`);
    }
  }

  // Decidido um pedido, o estoque e o anúncio na tela precisam ser os de agora.
  async function depoisDoPedido(resposta) {
    const entradas = await window.supabaseService.listarEntradasEstoque();
    saldo = window.supabaseService.calcularSaldoPeca(peca, entradas || []).quantidadeDisponivel;
    window.mlAnuncios.aplicar(anuncios, peca.id, resposta);
    mostrar();
    carregarHistorico();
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
      const [dados, entradas, ativos] = await Promise.all([
        window.supabaseService.buscarPecaPorId(pecaId),
        window.supabaseService.listarEntradasEstoque(),
        window.supabaseService.listarAnunciosDaPeca(pecaId)
      ]);
      if (!dados) {
        el("resumoPeca").textContent = "Peça não encontrada";
        return;
      }
      peca = dados;
      anuncios = ativos;
      const endereco = new URLSearchParams(window.location.search);
      anuncio = anuncios.find(item => item.item_id && item.item_id === endereco.get("item"))
        || anuncios.find(item => item.estado === "publicado") || anuncios[0] || null;
      // O anúncio aberto fica no endereço: as chamadas e o recarregar usam o mesmo.
      if (anuncio?.item_id) {
        endereco.set("item", anuncio.item_id);
        window.history.replaceState(null, "", `?${endereco}`);
      }
      saldo = window.supabaseService.calcularSaldoPeca(peca, entradas || []).quantidadeDisponivel;
      el("resumoPeca").textContent = [peca.nome, peca.sku].filter(Boolean).join(" · ");
      if (!anuncio) {
        el("linkPostar").href = `anunciar.html?pecaId=${encodeURIComponent(peca.id)}`;
        el("semAnuncio").hidden = false;
        return;
      }
      el("linkPeca").href = `detalhes-produto.html?pecaId=${encodeURIComponent(peca.id)}`;
      el("linkEntrada").href = `detalhes-produto.html?pecaId=${encodeURIComponent(peca.id)}#nova-entrada`;
      window.mlVeiculos.definir(peca.mlFicha || {});
      window.mlEnvioVeiculos.definir(peca.mlFicha || {});
      contarVeiculos();
      el("cabecalhoSimples").hidden = true;
      el("conteudoAnuncio").hidden = false;
      mostrar();
      window.mlPedidos?.mostrar(peca.id, depoisDoPedido);
      // Vindo de um alerta, a tela já abre no histórico.
      if (new URLSearchParams(window.location.search).get("aba") === "historico") el("abasAnuncio").querySelector('[data-aba="historico"]').click();
      else carregarHistorico();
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
  window.mlCamposAnuncio.ligarEscolha(el("botaoCampos"), el("escolhaCampos"), () => { if (anuncio) mostrar(); });
  el("abasAnuncio").addEventListener("click", trocarAba);
  el("botaoMarcarVisto").addEventListener("click", marcarVisto);
  el("botaoLerEdicao").addEventListener("click", () => atualizar({ forcar: true }));
  window.mlEditarAnuncio.iniciar({ obterPeca: () => peca, salvar: salvarParte, avisar, conferirCartao: conferirEdicao });
  el("botaoSalvarEdicao").addEventListener("click", salvarEdicao);
  Object.entries(BOTOES).forEach(([id, acao]) => el(id).addEventListener("click", () => agir(acao)));
  document.addEventListener("auth:sessao-ok", carregar);
})();
