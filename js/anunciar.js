// Preparação do anúncio de uma peça: condição, título, categoria e campos exigidos. Não publica.
(function () {
  const el = id => document.getElementById(id);
  const mensagem = el("mensagemAnuncio");
  const condicao = el("condicaoPeca");
  const titulo = el("tituloAnuncio");
  const botaoSugerir = el("botaoSugerirCategoria");
  const campoCategoria = el("campoCategoria");
  const categoria = el("categoriaAnuncio");
  const campos = el("camposObrigatorios");
  const regras = window.mlAnuncioRegras;
  const pecaId = Number(new URLSearchParams(window.location.search).get("pecaId"));

  let peca = null;
  let saldo = 0;
  let detalhes = null;
  let pedidoCategoria = 0;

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

  function valoresDosCampos() {
    return Object.fromEntries([...campos.querySelectorAll("[data-atributo]")].map(campo => [campo.dataset.atributo, campo.value]));
  }

  function conferir() {
    const pendencias = regras.calcularPendencias({
      preco: peca.precoVenda,
      saldo,
      temFoto: Boolean(peca.imagemUrl),
      condicao: condicao.value,
      titulo: titulo.value,
      detalhes,
      valores: valoresDosCampos()
    });
    el("situacaoPreparo").textContent = pendencias.length ? "Incompleto" : "Dados completos";
    el("situacaoPreparo").className = `pill ${pendencias.length ? "pill--warning" : "pill--success"}`;
    el("listaPendencias").innerHTML = pendencias.map(item => `<li>${escaparHtml(item)}</li>`).join("");

    const limite = detalhes?.categoria.maxTitulo;
    el("contagemTitulo").textContent = `${titulo.value.trim().length}${limite ? ` de ${limite}` : ""} caracteres`;
  }

  function montarCampos() {
    campos.innerHTML = (detalhes?.obrigatorios || []).map((item, indice) => {
      const lista = item.valores.length
        ? `<datalist id="valores${indice}">${item.valores.map(valor => `<option value="${escaparHtml(valor.nome)}"></option>`).join("")}</datalist>`
        : "";
      return `
        <div class="field">
          <label class="field__label" for="atributo${indice}">${escaparHtml(item.nome)}</label>
          <input id="atributo${indice}" class="input" type="text" autocomplete="off" data-atributo="${escaparHtml(item.id)}"${lista ? ` list="valores${indice}"` : ""}>
          ${lista}
        </div>`;
    }).join("");
  }

  async function carregarCategoria() {
    const pedido = ++pedidoCategoria;
    detalhes = null;
    campos.innerHTML = "";
    el("caminhoCategoria").textContent = "";
    conferir();
    if (!categoria.value) return;

    avisar("Consultando a categoria…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-preparar", { acao: "categoria", categoriaId: categoria.value });
      if (pedido !== pedidoCategoria) return;
      detalhes = resposta;
      el("caminhoCategoria").textContent = resposta.categoria.caminho.join(" › ");
      montarCampos();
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
      el("conteudoAnuncio").hidden = false;
      mostrarFoto();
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
  document.addEventListener("auth:sessao-ok", carregar);
})();
