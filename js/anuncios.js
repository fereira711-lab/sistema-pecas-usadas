// Lista dos anúncios do Mercado Livre, com as ações de cada um.
(function () {
  const el = id => document.getElementById(id);
  let linhas = [];
  let grupo = "";

  const semAcento = valor => String(valor ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const contar = (total, um, varios) => `${total} ${total === 1 ? um : varios}`;

  function avisar(texto, tipo = "") {
    el("mensagemAnuncios").textContent = texto;
    el("mensagemAnuncios").className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  // Junta cada anúncio com a peça e o saldo dela.
  function montarLinhas(anuncios, pecas, entradas) {
    return anuncios.map(anuncio => {
      const irmaos = anuncios.filter(item => Number(item.peca_id) === Number(anuncio.peca_id));
      const peca = pecas.find(item => Number(item.id) === Number(anuncio.peca_id)) || { id: anuncio.peca_id };
      return {
        anuncio,
        peca,
        posicao: irmaos.indexOf(anuncio) + 1,
        total: irmaos.length,
        nome: peca.nome || `Peça ${anuncio.peca_id}`,
        sku: peca.sku || "",
        saldo: window.supabaseService.calcularSaldoPeca(peca, entradas).quantidadeDisponivel
      };
    });
  }

  const colunas = escolha => window.mlCamposAnuncio.CAMPOS.filter(campo => campo.id !== "foto" && escolha.includes(campo.id));

  function desenharCabecalho(escolha) {
    const coluna = (nome, numero) => `<th scope="col"${numero ? ' class="num"' : ""}>${nome}</th>`;
    el("cabecalhoAnuncios").innerHTML = `<tr>${coluna("Peça")}${coluna("Estoque", true)}${colunas(escolha)
      .map(campo => coluna(campo.coluna || campo.nome, campo.numero)).join("")}<th scope="col"><span class="sr-only">Ações</span></th></tr>`;
  }

  function desenharLinha({ anuncio, peca, nome, sku, saldo, posicao, total }, escolha) {
    const campos = window.mlCamposAnuncio;
    const { escapar, classificar, botoes, marcas } = window.mlAnuncios;
    const situacao = classificar(anuncio, saldo);
    const id = Number(anuncio.peca_id);
    const marcado = marcas(anuncio);
    const celulas = colunas(escolha).map(campo => {
      const rotulo = campo.coluna || campo.nome;
      const conteudo = campo.id === "situacao"
        ? `<span class="pill pill--${situacao.pilula}">${escapar(situacao.texto)}</span> ${marcado}`
        : escapar(campos.texto(campo.id, anuncio, peca));
      return `<td data-label="${rotulo}"${campo.numero ? ' class="num"' : ""}>${conteudo}</td>`;
    }).join("");
    const miniatura = escolha.includes("foto") ? `<span class="thumb">${campos.foto(peca)}</span>` : "";
    return `<tr>
      <td data-label="Peça"><div class="item-cell">${miniatura}<div class="item-cell__text"><a class="item-cell__name" href="detalhes-produto.html?pecaId=${id}">${escapar(campos.titulo(anuncio, { ...peca, nome }))}</a><span class="item-cell__meta mono">${escapar([sku || "Sem SKU", anuncio.item_id].filter(Boolean).join(" · "))}</span>${total > 1 ? `<span class="field__hint">${posicao} de ${total} anúncios desta peça</span>` : ""}${escolha.includes("situacao") || !marcado ? "" : `<span>${marcado}</span>`}</div></div></td>
      <td class="num" data-label="Estoque">${saldo}</td>
      ${celulas}
      <td class="cell-acoes"><span class="row-actions">${botoes(anuncio, id, saldo)}</span></td>
    </tr>`;
  }

  function desenhar() {
    const palavras = semAcento(el("buscaAnuncios").value).split(/\s+/).filter(Boolean);
    const achadas = linhas.filter(linha => {
      const texto = semAcento(`${linha.nome} ${window.mlCamposAnuncio.titulo(linha.anuncio, linha.peca)} ${linha.sku} ${linha.anuncio.item_id || ""}`);
      return palavras.every(palavra => texto.includes(palavra));
    });
    const grupoDe = linha => window.mlAnuncios.classificar(linha.anuncio, linha.saldo).grupo;
    const totalDe = (lista, chave) => lista.filter(linha => !chave || grupoDe(linha) === chave).length;

    el("filtroAnuncios").querySelectorAll("[data-contagem]").forEach(contador => {
      contador.textContent = totalDe(achadas, contador.dataset.contagem);
    });
    const pausados = totalDe(linhas, "pausados");
    const duvidas = totalDe(linhas, "conferir");
    const automaticos = linhas.filter(linha => window.mlAnuncios.temAutomacao(linha.anuncio)).length;
    el("resumoAnuncios").textContent = [
      contar(linhas.length, "anúncio", "anúncios"),
      pausados ? contar(pausados, "pausado", "pausados") : "",
      duvidas ? `${duvidas} para conferir` : "",
      automaticos ? `${automaticos} com preço automático` : ""
    ].filter(Boolean).join(" · ");

    const mostradas = achadas.filter(linha => !grupo || grupoDe(linha) === grupo);
    const vazio = linhas.length ? "Nenhum anúncio encontrado para esta busca ou filtro." : "Nenhum anúncio publicado ainda.";
    const escolha = window.mlCamposAnuncio.ler();
    desenharCabecalho(escolha);
    el("tabelaAnuncios").innerHTML = mostradas.length
      ? mostradas.map(linha => desenharLinha(linha, escolha)).join("")
      : `<tr class="data-table__empty"><td colspan="${colunas(escolha).length + 3}">${vazio}</td></tr>`;
  }

  // Uma leitura por vez, para respeitar o limite de chamadas do Mercado Livre. Só lê.
  async function atualizarTodos() {
    const botao = el("botaoAtualizarTodos");
    const publicados = linhas.filter(linha => linha.anuncio.estado === "publicado");
    let falhas = 0;
    botao.disabled = true;
    for (const [indice, linha] of publicados.entries()) {
      avisar(`Atualizando ${indice + 1} de ${publicados.length}…`);
      try {
        const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: Number(linha.anuncio.peca_id), acao: "situacao", ...(linha.anuncio.item_id ? { itemId: linha.anuncio.item_id } : {}) });
        linha.anuncio.situacao = resposta.situacao;
        desenhar();
      } catch (erro) {
        console.error("Erro ao atualizar o anúncio:", erro);
        falhas += 1;
      }
    }
    botao.disabled = false;
    await carregarPedidos();
    await carregarNovidades();
    avisar(falhas ? `${falhas} de ${publicados.length} não foram atualizados. Eles mostram a última leitura.` : "Anúncios atualizados.", falhas ? "" : "success");
  }

  // Cancelamento ou venda sem estoque esperando decisão. Sem isso a lista continua funcionando.
  async function carregarPedidos() {
    try {
      const pedidos = await window.supabaseService.listarPedidosPendentes?.();
      linhas.forEach(linha => {
        linha.anuncio.pedidos = window.mlAnuncios.doAnuncio(pedidos, linha.anuncio);
      });
      desenhar();
    } catch (erro) {
      console.error("Erro ao carregar os pedidos do Mercado Livre:", erro);
    }
  }

  // Sem o histórico a lista continua funcionando.
  async function carregarNovidades() {
    try {
      const novidades = await window.supabaseService.listarNovidadesAnuncios();
      linhas.forEach(linha => {
        linha.anuncio.novidades = window.mlAnuncios.doAnuncio(novidades, linha.anuncio);
      });
      desenhar();
    } catch (erro) {
      console.error("Erro ao carregar as novidades dos anúncios:", erro);
    }
  }

  async function carregar() {
    try {
      const [anuncios, pecas, entradas] = await Promise.all([
        window.supabaseService.listarAnuncios(),
        window.supabaseService.listarPecas(),
        window.supabaseService.listarEntradasEstoque()
      ]);
      linhas = montarLinhas(anuncios || [], pecas || [], entradas || []);
      desenhar();
      el("botaoAtualizarTodos").hidden = !linhas.some(linha => linha.anuncio.estado === "publicado");
      await carregarPedidos();
      await carregarNovidades();
    } catch (erro) {
      console.error("Erro ao carregar os anúncios:", erro);
      el("resumoAnuncios").textContent = "";
      avisar("Não foi possível carregar os anúncios.");
    }
  }

  window.mlCamposAnuncio.ligarEscolha(el("botaoCampos"), el("escolhaCampos"), desenhar);
  el("botaoAtualizarTodos").addEventListener("click", atualizarTodos);
  el("buscaAnuncios").addEventListener("input", desenhar);
  el("filtroAnuncios").addEventListener("click", evento => {
    const botao = evento.target.closest("[data-grupo]");
    if (!botao) return;
    grupo = botao.dataset.grupo;
    el("filtroAnuncios").querySelectorAll("[data-grupo]").forEach(item => item.setAttribute("aria-pressed", String(item === botao)));
    desenhar();
  });
  window.mlAnuncios.ligar(el("tabelaAnuncios"), {
    avisar,
    concluir(pecaId, resposta, itemId) {
      window.mlAnuncios.aplicar(linhas.map(linha => linha.anuncio), pecaId, resposta, itemId);
      desenhar();
    }
  });
  document.addEventListener("auth:sessao-ok", carregar);
})();
