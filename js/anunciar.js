// Anúncio de uma peça: condição, fotos, embalagem, título, categoria, campos exigidos e publicação na conta de teste.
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
  let fotos = [];
  const camposMedida = [...document.querySelectorAll("[data-medida]")];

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
      temFoto: fotos.length > 0,
      totalFotos: fotos.length,
      embalagem: embalagem(),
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
    // Sem leitura ainda, oferece pausar: o servidor confere a situação antes de escrever.
    el("botaoPausar").hidden = !publicado || ["paused", "closed"].includes(situacao?.status);
    el("botaoReativar").hidden = !(publicado && situacao?.status === "paused");
  }

  async function consultar(acao) {
    const PERGUNTAS = {
      descricao: "Enviar a descrição deste anúncio ao Mercado Livre?",
      pausar: "Pausar este anúncio no Mercado Livre? Ele deixa de vender até ser reativado.",
      reativar: "Reativar este anúncio no Mercado Livre? Ele volta a vender. Se anunciar mais que o estoque, a quantidade é reduzida."
    };
    if (PERGUNTAS[acao] && !window.confirm(PERGUNTAS[acao])) return;
    const botoes = ["botaoSituacao", "botaoDescricao", "botaoPausar", "botaoReativar"].map(el);
    botoes.forEach(botao => { botao.disabled = true; });
    avisar("Consultando o Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId: peca.id, acao });
      anuncio.situacao = resposta.situacao;
      mostrarSituacao();
      avisar(resposta.aviso || "Situação atualizada.", resposta.ok === false ? "" : "success");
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
    window.mlEnvioVeiculos.mostrar(anuncio?.estado === "publicado");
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
      conferido: { preco: peca.precoVenda, quantidade: saldo, condicao: condicao.value, fotos: fotos.length }
    };
  }

  function listar(titulo, itens) {
    return itens?.length ? `<p>${titulo}</p><ul>${itens.map(item => `<li>${escaparHtml(item)}</li>`).join("")}</ul>` : "";
  }

  async function validar() {
    const saida = el("resultadoValidacao");
    botaoValidar.disabled = true;
    saida.textContent = "Conferindo no Mercado Livre…";
    await salvarFicha();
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
      `Tipo: ${tipoAnuncio.selectedOptions[0].textContent} · ${fotos.length} ${fotos.length === 1 ? "foto" : "fotos"}`
    ].join("\n");
    if (!window.confirm(resumo)) return;

    enviando = true;
    conferir();
    avisar("Enviando ao Mercado Livre…");
    el("resultadoPublicacao").innerHTML = "";
    await salvarFicha();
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
      mostrarFotos();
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

  function mostrarFotos() {
    const limite = detalhes?.categoria.maxFotos;
    el("situacaoFoto").textContent = fotos.length
      ? `${fotos.length}${limite ? ` de ${limite}` : ""} ${fotos.length === 1 && !limite ? "foto" : "fotos"}. A primeira é a capa.`
      : "A peça ainda não tem foto. O Mercado Livre exige ao menos uma.";
    el("listaFotos").innerHTML = fotos.map((url, indice) => `
        <div class="field">
          <img src="${escaparHtml(url)}" alt="Foto ${indice + 1} da peça" width="180">
          ${indice ? `<button type="button" class="btn btn--secondary" data-capa="${indice}">Usar como capa</button>` : `<span class="field__hint">Capa</span>`}
          <button type="button" class="btn btn--secondary" data-tirar="${indice}">Tirar</button>
        </div>`).join("");
  }

  // Só mostra a mudança depois de gravada.
  async function gravarFotos(novas) {
    await window.supabaseService.definirFotosPeca(peca.id, novas);
    fotos = novas;
    peca.imagemUrl = novas[0] || "";
    mostrarFotos();
    conferir();
  }

  async function enviarFotos() {
    const arquivos = [...el("arquivoFoto").files];
    if (!arquivos.length) return;
    if (arquivos.some(arquivo => !arquivo.type.startsWith("image/"))) {
      avisar("Selecione apenas imagens.");
      return;
    }

    el("botaoFoto").disabled = true;
    try {
      for (const [indice, arquivo] of arquivos.entries()) {
        avisar(`Enviando foto ${indice + 1} de ${arquivos.length}…`);
        const url = await window.supabaseService.uploadImagemPeca(arquivo, peca);
        await gravarFotos([...fotos, url]);
      }
      avisar("Fotos salvas na peça.", "success");
    } catch (erro) {
      console.error("Erro ao enviar a foto:", erro);
      avisar("Não foi possível salvar todas as fotos. Confira a lista.");
    } finally {
      el("botaoFoto").disabled = false;
      el("arquivoFoto").value = "";
    }
  }

  async function mudarFoto(evento) {
    const botao = evento.target.closest("[data-capa], [data-tirar]");
    if (!botao) return;
    const tirar = botao.dataset.tirar !== undefined;
    const indice = Number(tirar ? botao.dataset.tirar : botao.dataset.capa);
    if (tirar && !window.confirm("Tirar esta foto da peça?")) return;

    botao.disabled = true;
    const outras = fotos.filter((_, posicao) => posicao !== indice);
    try {
      await gravarFotos(tirar ? outras : [fotos[indice], ...outras]);
      avisar("Fotos salvas na peça.", "success");
    } catch (erro) {
      console.error("Erro ao mudar as fotos:", erro);
      botao.disabled = false;
      avisar("Não foi possível salvar as fotos.");
    }
  }

  // A tela mostra o peso em kg; o banco e o Mercado Livre recebem gramas.
  const fator = campo => (campo.dataset.medida === "peso" ? 1000 : 1);

  function embalagem() {
    return Object.fromEntries(camposMedida.map(campo => [campo.dataset.medida, campo.value === "" ? null : Math.round(Number(campo.value) * fator(campo))]));
  }

  async function salvarEmbalagem() {
    if (camposMedida.some(campo => !campo.checkValidity())) {
      avisar("Medida ou peso inválido: medidas em cm inteiros (até 200) e peso até 70 kg. Nada foi salvo.");
      return;
    }
    try {
      await window.supabaseService.definirEmbalagemPeca(peca.id, embalagem());
      avisar("Embalagem salva na peça.", "success");
    } catch (erro) {
      console.error("Erro ao salvar a embalagem:", erro);
      avisar("Não foi possível salvar a embalagem.");
    }
  }

  function camposDaFicha() {
    return [...campos.querySelectorAll("[data-atributo], [data-unidade]"), ...opcionais.querySelectorAll("[data-atributo], [data-unidade]")];
  }

  function chaveDoCampo(campo) {
    return campo.dataset.atributo ? campo.dataset.atributo : `unidade:${campo.dataset.unidade}`;
  }

  async function salvarFicha() {
    // Sem a categoria carregada os campos estão vazios na tela: não grava por cima do que já foi salvo.
    if (!detalhes && peca.mlFicha?.categoria) return false;
    const opcao = categoria.selectedOptions[0];
    const ficha = {
      titulo: titulo.value,
      descricao: descricao.value,
      categoria: detalhes ? { id: categoria.value, nome: opcao.textContent } : null,
      tipoAnuncio: tipoAnuncio.value,
      campos: Object.fromEntries(camposDaFicha().map(campo => [chaveDoCampo(campo), campo.value])),
      naoSeAplica: naoSeAplica(),
      garantia: garantia(),
      retirada: el("retiradaLocal").value,
      ...window.mlVeiculos.ler(),
      ...window.mlEnvioVeiculos.ler()
    };
    try {
      await window.supabaseService.salvarFichaAnuncio(peca.id, ficha);
      peca.mlFicha = ficha;
      return true;
    } catch (erro) {
      console.error("Erro ao salvar a ficha:", erro);
      return false;
    }
  }

  async function clicarSalvarFicha() {
    const salvou = await salvarFicha();
    avisar(salvou ? "Ficha salva." : "Não foi possível salvar a ficha.", salvou ? "success" : "");
  }

  async function restaurarFicha(ficha) {
    titulo.value = ficha.titulo || titulo.value;
    descricao.value = ficha.descricao ?? descricao.value;
    el("retiradaLocal").value = ficha.retirada || "";
    window.mlVeiculos.definir(ficha);
    window.mlEnvioVeiculos.definir(ficha);
    if (!ficha.categoria) return;

    categoria.innerHTML = `<option value="${escaparHtml(ficha.categoria.id)}">${escaparHtml(ficha.categoria.nome)}</option>`;
    campoCategoria.hidden = false;
    await carregarCategoria();
    if (!detalhes) return;

    tipoAnuncio.value = ficha.tipoAnuncio || "";
    camposDaFicha().forEach(campo => {
      const valor = ficha.campos?.[chaveDoCampo(campo)];
      if (valor) campo.value = valor;
    });
    (ficha.naoSeAplica || []).forEach(id => {
      const marca = opcionais.querySelector(`[data-nsa="${CSS.escape(id)}"]`);
      if (marca) marca.click();
    });
    garantiaTipo.value = ficha.garantia?.tipo || "";
    garantiaPrazo.value = ficha.garantia?.prazo || "";
    if (ficha.garantia?.unidade) garantiaUnidade.value = ficha.garantia.unidade;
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
      fotos = [peca.imagemUrl, ...(peca.fotosExtras || [])].filter(Boolean);
      camposMedida.forEach(campo => {
        const valor = peca.embalagem?.[campo.dataset.medida];
        campo.value = valor ? valor / fator(campo) : "";
      });
      titulo.value = `Teste - ${peca.nome}`.slice(0, 120);
      descricao.value = [
        "Anúncio de teste. Não comprar.",
        peca.compatibilidade ? `Compatível com: ${peca.compatibilidade}` : "",
        peca.observacoes
      ].filter(Boolean).join("\n");
      el("conteudoAnuncio").hidden = false;
      mostrarFotos();
      await lerAnuncio();
      if (peca.mlFicha) await restaurarFicha(peca.mlFicha);
      conferir();
    } catch (erro) {
      console.error("Erro ao carregar a peça:", erro);
      avisar("Não foi possível carregar a peça.");
    }
  }

  el("botaoFoto").addEventListener("click", () => el("arquivoFoto").click());
  el("arquivoFoto").addEventListener("change", enviarFotos);
  el("listaFotos").addEventListener("click", mudarFoto);
  el("camposEmbalagem").addEventListener("input", conferir);
  el("camposEmbalagem").addEventListener("change", salvarEmbalagem);
  el("botaoSalvarFicha").addEventListener("click", clicarSalvarFicha);
  window.mlEnvioVeiculos.iniciar(() => peca.id, salvarFicha);
  window.mlVeiculos.aoMudar(async () => {
    window.mlEnvioVeiculos.invalidar();
    const salvou = await salvarFicha();
    avisar(salvou ? "Veículos salvos na ficha." : "Não foi possível salvar os veículos. Use Salvar ficha.", salvou ? "success" : "");
  });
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
  el("botaoPausar").addEventListener("click", () => consultar("pausar"));
  el("botaoReativar").addEventListener("click", () => consultar("reativar"));
  document.addEventListener("auth:sessao-ok", carregar);
})();
