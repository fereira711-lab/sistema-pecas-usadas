// Anúncio de uma peça: condição, foto, título, categoria, campos exigidos e publicação na conta de teste.
// A publicação é uma tentativa só; quem decide e grava é a função ml-publicar.
(function () {
  const el = id => document.getElementById(id);
  const mensagem = el("mensagemAnuncio");
  const condicao = el("condicaoPeca");
  const titulo = el("tituloAnuncio");
  const botaoSugerir = el("botaoSugerirCategoria");
  const campoCategoria = el("campoCategoria");
  const categoria = el("categoriaAnuncio");
  const campos = el("camposObrigatorios");
  const opcionais = el("camposOpcionais");
  const garantiaTipo = el("garantiaTipo");
  const garantiaPrazo = el("garantiaPrazo");
  const garantiaUnidade = el("garantiaUnidade");
  const botaoValidar = el("botaoValidar");
  const tipoAnuncio = el("tipoAnuncio");
  const descricao = el("descricaoAnuncio");
  const botaoPublicar = el("botaoPublicar");
  const regras = window.mlAnuncioRegras;
  const pecaId = Number(new URLSearchParams(window.location.search).get("pecaId"));

  let peca = null;
  let saldo = 0;
  let detalhes = null;
  let pedidoCategoria = 0;
  let anuncio = null;
  let enviando = false;

  function escaparHtml(valor) {
    return String(valor ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function avisar(texto, tipo = "") {
    mensagem.textContent = texto;
    mensagem.className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  // Campo com unidade (número + cm, kg…) vira um texto só.
  function valorDoCampo(campo) {
    const unidade = opcionais.querySelector(`[data-unidade="${CSS.escape(campo.dataset.atributo)}"]`)
      || campos.querySelector(`[data-unidade="${CSS.escape(campo.dataset.atributo)}"]`);
    const valor = campo.value.trim();
    return valor && unidade ? `${valor} ${unidade.value}` : valor;
  }

  function valoresDosCampos() {
    return Object.fromEntries([...campos.querySelectorAll("[data-atributo]"), ...opcionais.querySelectorAll("[data-atributo]")]
      .filter(campo => !campo.disabled)
      .map(campo => [campo.dataset.atributo, valorDoCampo(campo)]));
  }

  function naoSeAplica() {
    return [...opcionais.querySelectorAll("[data-nsa]:checked")].map(campo => campo.dataset.nsa);
  }

  function garantia() {
    return { tipo: garantiaTipo.value, prazo: garantiaPrazo.value, unidade: garantiaUnidade.value };
  }

  function conferir() {
    const pendencias = regras.calcularPendencias({
      preco: peca.precoVenda,
      saldo,
      temFoto: Boolean(peca.imagemUrl),
      condicao: condicao.value,
      titulo: titulo.value,
      detalhes,
      valores: valoresDosCampos(),
      tipoAnuncio: tipoAnuncio.value,
      garantia: garantia()
    });
    el("situacaoPreparo").textContent = pendencias.length ? "Incompleto" : "Dados completos";
    el("situacaoPreparo").className = `pill ${pendencias.length ? "pill--warning" : "pill--success"}`;
    el("listaPendencias").innerHTML = pendencias.map(item => `<li>${escaparHtml(item)}</li>`).join("");

    botaoPublicar.disabled = enviando || Boolean(anuncio) || pendencias.length > 0;
    // Conferir não publica: continua disponível mesmo com a peça já anunciada.
    botaoValidar.disabled = enviando || pendencias.length > 0;

    const tipoGarantia = detalhes?.garantia?.tipos.find(item => item.id === garantiaTipo.value);
    el("camposPrazo").hidden = !tipoGarantia || regras.semGarantia(tipoGarantia.nome);

    const limite = detalhes?.categoria.maxTitulo;
    el("contagemTitulo").textContent = `${titulo.value.trim().length}${limite ? ` de ${limite}` : ""} caracteres`;
  }

  // Atributo do tipo "list" ou sim/não só aceita os valores do Mercado Livre; os demais aceitam texto, com sugestões.
  function montarEntrada(item, indice, obrigatorio) {
    const base = `id="atributo${indice}" data-atributo="${escaparHtml(item.id)}"`;
    const opcoes = item.valores.map(valor => escaparHtml(valor.nome));

    if (["list", "boolean"].includes(item.tipo) && opcoes.length) {
      const vazia = !obrigatorio || opcoes.length > 1 ? `<option value="">${obrigatorio ? "Escolha" : "Não informar"}</option>` : "";
      return `<select ${base} class="select">${vazia}${opcoes.map(nome => `<option value="${nome}">${nome}</option>`).join("")}</select>`;
    }

    if (item.tipo === "number_unit" && item.unidades?.length) {
      const unidades = item.unidades.map(nome => `<option value="${escaparHtml(nome)}"${nome === item.unidadePadrao ? " selected" : ""}>${escaparHtml(nome)}</option>`).join("");
      return `<input ${base} class="input" type="number" min="0" step="any">
          <select class="select" data-unidade="${escaparHtml(item.id)}" aria-label="Unidade de ${escaparHtml(item.nome)}">${unidades}</select>`;
    }

    if (!opcoes.length) return `<input ${base} class="input" type="text" maxlength="255" autocomplete="off">`;
    return `<input ${base} class="input" type="text" maxlength="255" autocomplete="off" list="valores${indice}">
          <datalist id="valores${indice}">${opcoes.map(nome => `<option value="${nome}"></option>`).join("")}</datalist>`;
  }

  function montarCampo(item, indice, obrigatorio) {
    const dispensa = obrigatorio ? "" : `<label class="field__hint"><input type="checkbox" data-nsa="${escaparHtml(item.id)}"> Não se aplica</label>`;
    return `
        <div class="field">
          <label class="field__label" for="atributo${indice}">${escaparHtml(item.nome)}</label>
          ${montarEntrada(item, indice, obrigatorio)}
          ${dispensa}
        </div>`;
  }

  function montarCampos() {
    const exigidos = detalhes?.obrigatorios || [];
    const extras = detalhes?.opcionais || [];
    campos.innerHTML = exigidos.map((item, indice) => montarCampo(item, indice, true)).join("");
    opcionais.innerHTML = extras.map((item, indice) => montarCampo(item, exigidos.length + indice, false)).join("");
    el("blocoOpcionais").hidden = !extras.length;
    el("resumoOpcionais").textContent = `Mais características (${extras.length}, opcionais)`;
  }

  function montarGarantia() {
    const aceita = detalhes?.garantia;
    el("blocoGarantia").hidden = !aceita;
    garantiaTipo.innerHTML = `<option value="">Não informar</option>${(aceita?.tipos || []).map(item => `<option value="${escaparHtml(item.id)}">${escaparHtml(item.nome)}</option>`).join("")}`;
    garantiaUnidade.innerHTML = (aceita?.unidades || []).map(nome => `<option value="${escaparHtml(nome)}">${escaparHtml(nome)}</option>`).join("");
    garantiaPrazo.value = "";
  }

  function montarTipos() {
    const tipos = detalhes?.tiposAnuncio || [];
    const inicial = detalhes ? "Escolha o tipo" : "Escolha a categoria primeiro";
    tipoAnuncio.innerHTML = `<option value="">${inicial}</option>${tipos.map(item => `<option value="${escaparHtml(item.id)}">${escaparHtml(item.nome)}</option>`).join("")}`;
  }

  function mostrarSituacao() {
    const publicado = anuncio?.estado === "publicado";
    const situacao = anuncio?.situacao;
    el("acompanhamento").hidden = !publicado;
    el("situacaoAnuncio").textContent = situacao ? regras.resumirSituacao(situacao) : "";
    el("botaoDescricao").hidden = !(publicado && situacao?.descricao === "nao");
  }

  async function consultar(acao) {
    if (acao === "descricao" && !window.confirm("Enviar a descrição deste anúncio ao Mercado Livre?")) return;
    const botoes = [el("botaoSituacao"), el("botaoDescricao")];
    botoes.forEach(botao => { botao.disabled = true; });
    avisar("Consultando o Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, acao });
      anuncio.situacao = resposta.situacao;
      mostrarSituacao();
      avisar(resposta.aviso || "Situação atualizada.", "success");
    } catch (erro) {
      console.error("Erro ao consultar o anúncio:", erro);
      // Depois de uma falha, o envio só volta a ser oferecido após uma nova leitura.
      if (acao === "descricao") el("botaoDescricao").hidden = true;
      avisar(erro.message || "Não foi possível consultar.");
    } finally {
      botoes.forEach(botao => { botao.disabled = false; });
    }
  }

  function mostrarAnuncio() {
    mostrarSituacao();
    if (!anuncio) return;
    el("resultadoPublicacao").innerHTML = anuncio.estado === "publicado"
      ? `<p><span class="pill pill--success">Publicado</span> ${escaparHtml(anuncio.item_id)}${/^https:\/\//.test(anuncio.link || "") ? ` · <a href="${escaparHtml(anuncio.link)}" target="_blank" rel="noopener">Ver no Mercado Livre</a>` : ""}</p>`
      : `<p><span class="pill pill--warning">Aguardando conferência</span> O envio ficou sem confirmação. Não publique de novo: confira antes no Mercado Livre.</p>`;
  }

  async function lerAnuncio() {
    anuncio = await window.supabaseService.buscarAnuncioDaPeca(peca.id);
    mostrarAnuncio();
  }

  function dadosDoEnvio() {
    return {
      pecaId: peca.id,
      titulo: titulo.value.trim(),
      categoriaId: categoria.value,
      tipoAnuncio: tipoAnuncio.value,
      descricao: descricao.value.trim(),
      atributos: valoresDosCampos(),
      naoSeAplica: naoSeAplica(),
      garantia: garantia(),
      retirada: el("retiradaLocal").value,
      conferido: { preco: peca.precoVenda, quantidade: saldo, condicao: condicao.value }
    };
  }

  function listar(titulo, itens) {
    return itens?.length ? `<p>${titulo}</p><ul>${itens.map(item => `<li>${escaparHtml(item)}</li>`).join("")}</ul>` : "";
  }

  async function validar() {
    const saida = el("resultadoValidacao");
    botaoValidar.disabled = true;
    saida.textContent = "Conferindo no Mercado Livre…";
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-publicar", { ...dadosDoEnvio(), acao: "validar" });
      saida.innerHTML = (resposta.estado === "valido"
        ? `<p><span class="pill pill--success">Aceito na conferência</span> Nada foi publicado.</p>`
        : `<p><span class="pill pill--warning">Precisa ajustar</span> Nada foi publicado.</p>`)
        + listar("Problemas:", resposta.erros) + listar("Avisos:", resposta.avisos);
    } catch (erro) {
      console.error("Erro ao conferir o anúncio:", erro);
      saida.textContent = erro.message || "Não foi possível conferir.";
    } finally {
      conferir();
    }
  }

  async function publicar() {
    const resumo = [
      "Publicar este anúncio na conta de teste?",
      "",
      titulo.value.trim(),
      `${window.moedaUtils.formatarMoedaBR(peca.precoVenda)} · ${saldo} un. · ${regras.CONDICOES[condicao.value].nome}`,
      `Tipo: ${tipoAnuncio.selectedOptions[0].textContent}`
    ].join("\n");
    if (!window.confirm(resumo)) return;

    enviando = true;
    conferir();
    avisar("Enviando ao Mercado Livre…");
    el("resultadoPublicacao").innerHTML = "";
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-publicar", dadosDoEnvio());
      await lerAnuncio();
      if (resposta.estado === "publicado") {
        avisar(resposta.aviso || "Anúncio publicado.", resposta.aviso ? "" : "success");
      } else if (resposta.estado === "recusado") {
        avisar("O Mercado Livre recusou o anúncio. Nada foi criado.");
        el("resultadoPublicacao").innerHTML = `<ul>${resposta.erros.map(item => `<li>${escaparHtml(item)}</li>`).join("")}</ul>`;
      } else {
        avisar("O envio ficou sem confirmação.");
      }
    } catch (erro) {
      console.error("Erro ao publicar:", erro);
      avisar(erro.message || "Não foi possível publicar.");
      // Sem resposta da função não prova que nada saiu: a situação é relida no banco.
      try {
        await lerAnuncio();
      } catch {
        anuncio = { estado: "sem_resposta" };
        mostrarAnuncio();
      }
    } finally {
      enviando = false;
      conferir();
    }
  }

  async function carregarCategoria() {
    const pedido = ++pedidoCategoria;
    detalhes = null;
    montarCampos();
    montarGarantia();
    el("resultadoValidacao").textContent = "";
    el("caminhoCategoria").textContent = "";
    montarTipos();
    conferir();
    if (!categoria.value) return;

    avisar("Consultando a categoria…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-preparar", { acao: "categoria", categoriaId: categoria.value });
      if (pedido !== pedidoCategoria) return;
      detalhes = resposta;
      el("caminhoCategoria").textContent = resposta.categoria.caminho.join(" › ");
      montarCampos();
      montarGarantia();
      montarTipos();
      avisar("");
    } catch (erro) {
      if (pedido !== pedidoCategoria) return;
      console.error("Erro ao consultar a categoria:", erro);
      avisar(erro.message);
    }
    conferir();
  }

  async function sugerir() {
    botaoSugerir.disabled = true;
    avisar("Consultando o Mercado Livre…");
    try {
      const { categorias } = await window.supabaseService.chamarFuncao("ml-preparar", { acao: "categorias", titulo: titulo.value.trim() });
      if (!categorias.length) {
        avisar("O Mercado Livre não sugeriu categoria para esse título. Descreva melhor a peça.");
        return;
      }
      categoria.innerHTML = categorias.map(item => `<option value="${escaparHtml(item.id)}">${escaparHtml(item.nome)}${item.dominio ? ` (${escaparHtml(item.dominio)})` : ""}</option>`).join("");
      campoCategoria.hidden = false;
      await carregarCategoria();
    } catch (erro) {
      console.error("Erro ao sugerir categoria:", erro);
      avisar(erro.message);
    } finally {
      botaoSugerir.disabled = false;
    }
  }

  function mostrarFoto() {
    const url = peca.imagemUrl;
    el("previaFoto").hidden = !url;
    if (url) el("previaFoto").src = url;
    el("situacaoFoto").textContent = url ? "" : "A peça ainda não tem foto. O Mercado Livre exige ao menos uma.";
    el("botaoFoto").textContent = url ? "Trocar foto" : "Adicionar foto";
  }

  async function enviarFoto() {
    const arquivo = el("arquivoFoto").files[0];
    if (!arquivo) return;
    if (!arquivo.type.startsWith("image/")) {
      avisar("Selecione um arquivo de imagem.");
      return;
    }

    el("botaoFoto").disabled = true;
    avisar("Enviando a foto…");
    try {
      const url = await window.supabaseService.uploadImagemPeca(arquivo, peca);
      await window.supabaseService.definirImagemPeca(peca.id, url);
      peca.imagemUrl = url;
      mostrarFoto();
      avisar("Foto salva na peça.", "success");
    } catch (erro) {
      console.error("Erro ao enviar a foto:", erro);
      avisar("Não foi possível salvar a foto.");
    } finally {
      el("botaoFoto").disabled = false;
      el("arquivoFoto").value = "";
      conferir();
    }
  }

  async function salvarCondicao() {
    const anterior = peca.condicao || "";
    condicao.disabled = true;
    try {
      await window.supabaseService.definirCondicaoPeca(peca.id, condicao.value);
      peca.condicao = condicao.value;
      avisar("Condição salva na peça.", "success");
    } catch (erro) {
      console.error("Erro ao salvar a condição:", erro);
      condicao.value = anterior;
      avisar("Não foi possível salvar a condição.");
    } finally {
      condicao.disabled = false;
      conferir();
    }
  }

  async function carregar() {
    try {
      const [dados, entradas] = await Promise.all([
        window.supabaseService.buscarPecaPorId(pecaId),
        window.supabaseService.listarEntradasEstoque()
      ]);
      if (!dados) {
        el("resumoPeca").textContent = "Peça não encontrada";
        return;
      }
      peca = dados;
      saldo = window.supabaseService.calcularSaldoPeca(peca, entradas).quantidadeDisponivel;
      el("voltarPeca").href = `detalhes-produto.html?pecaId=${encodeURIComponent(peca.id)}`;
      el("resumoPeca").textContent = [
        peca.nome,
        peca.sku,
        peca.precoVenda > 0 ? window.moedaUtils.formatarMoedaBR(peca.precoVenda) : "Sem preço",
        `${saldo} em estoque`
      ].filter(Boolean).join(" · ");
      condicao.value = peca.condicao || "";
      titulo.value = `Teste - ${peca.nome}`.slice(0, 120);
      descricao.value = [
        "Anúncio de teste. Não comprar.",
        peca.compatibilidade ? `Compatível com: ${peca.compatibilidade}` : "",
        peca.observacoes
      ].filter(Boolean).join("\n");
      el("conteudoAnuncio").hidden = false;
      mostrarFoto();
      await lerAnuncio();
      conferir();
    } catch (erro) {
      console.error("Erro ao carregar a peça:", erro);
      avisar("Não foi possível carregar a peça.");
    }
  }

  el("botaoFoto").addEventListener("click", () => el("arquivoFoto").click());
  el("arquivoFoto").addEventListener("change", enviarFoto);
  botaoSugerir.addEventListener("click", sugerir);
  categoria.addEventListener("change", carregarCategoria);
  condicao.addEventListener("change", salvarCondicao);
  titulo.addEventListener("input", conferir);
  campos.addEventListener("input", conferir);
  opcionais.addEventListener("change", evento => {
    const marca = evento.target.dataset.nsa;
    if (marca) {
      opcionais.querySelectorAll(`[data-atributo="${CSS.escape(marca)}"], [data-unidade="${CSS.escape(marca)}"]`)
        .forEach(campo => { campo.disabled = evento.target.checked; });
    }
    conferir();
  });
  [garantiaTipo, garantiaPrazo].forEach(campo => campo.addEventListener("input", conferir));
  botaoValidar.addEventListener("click", validar);
  tipoAnuncio.addEventListener("change", conferir);
  botaoPublicar.addEventListener("click", publicar);
  el("botaoSituacao").addEventListener("click", () => consultar("situacao"));
  el("botaoDescricao").addEventListener("click", () => consultar("descricao"));
  document.addEventListener("auth:sessao-ok", carregar);
})();
