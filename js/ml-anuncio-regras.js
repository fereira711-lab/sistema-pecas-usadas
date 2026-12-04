// O que falta para um anúncio poder ser publicado (funções puras, sem tela e sem rede).
(function () {
  // Códigos oficiais de ITEM_CONDITION no Mercado Livre.
  const CONDICOES = {
    novo: { nome: "Novo", id: "2230284" },
    usado: { nome: "Usado", id: "2230581" },
    recondicionado: { nome: "Recondicionado", id: "2230582" }
  };

  const semGarantia = nome => /sem garantia/i.test(nome);

  function calcularPendencias({ preco, saldo, temFoto, condicao, titulo, detalhes, valores = {}, tipoAnuncio, garantia = {}, totalFotos = 0, embalagem = {} }) {
    const pendencias = [];
    const nome = String(titulo || "").trim();

    if (!(Number(preco) > 0)) pendencias.push("Definir o preço de venda da peça.");
    if (!(Number(saldo) > 0)) pendencias.push("A peça está sem estoque.");
    if (!temFoto) pendencias.push("Adicionar uma foto da peça.");
    const medidas = ["altura", "largura", "comprimento", "peso"].filter(campo => Number(embalagem[campo]) > 0).length;
    if (medidas > 0 && medidas < 4) pendencias.push("Completar as medidas e o peso da embalagem.");
    if (!CONDICOES[condicao]) pendencias.push("Escolher a condição da peça.");
    if (!nome) pendencias.push("Informar o título.");
    // Fase de testes: o anúncio vai para a conta de teste e precisa se identificar como teste.
    else if (!/teste/i.test(nome)) pendencias.push("Nesta fase o título precisa conter a palavra teste.");

    if (!detalhes) {
      pendencias.push("Escolher a categoria.");
      return pendencias;
    }

    const { categoria, condicoes = [], obrigatorios = [] } = detalhes;
    if (!categoria.aceitaAnuncio) pendencias.push("Esta categoria não aceita anúncio. Escolha outra.");
    if (categoria.maxTitulo && nome.length > categoria.maxTitulo) {
      pendencias.push(`Encurtar o título: o limite desta categoria é de ${categoria.maxTitulo} caracteres.`);
    }
    if (CONDICOES[condicao] && condicoes.length && !condicoes.some(item => item.id === CONDICOES[condicao].id)) {
      pendencias.push(`Esta categoria não aceita a condição ${CONDICOES[condicao].nome}.`);
    }
    obrigatorios
      .filter(item => !String(valores[item.id] || "").trim())
      .forEach(item => pendencias.push(`Preencher ${item.nome}.`));
    if (!tipoAnuncio) pendencias.push("Escolher o tipo de anúncio.");
    if (categoria.maxFotos && totalFotos > categoria.maxFotos) pendencias.push(`Tirar fotos: esta categoria aceita no máximo ${categoria.maxFotos}.`);
    const tipoGarantia = detalhes.garantia?.tipos.find(item => item.id === garantia.tipo);
    if (tipoGarantia && !semGarantia(tipoGarantia.nome) && !(Number(garantia.prazo) >= 1)) pendencias.push("Informar o prazo da garantia.");

    return pendencias;
  }

  const SITUACOES = { active: "Ativo", paused: "Pausado", under_review: "Em revisão", closed: "Encerrado", inactive: "Inativo" };
  const DETALHES = { picture_download_pending: "aguardando o Mercado Livre baixar a foto", paused_by_seller: "pausado pelo vendedor", out_of_stock: "sem estoque" };
  const DESCRICOES = { sim: "com descrição", nao: "sem descrição", indefinida: "descrição não conferida" };

  // Frase curta sobre a última leitura do anúncio. Código desconhecido aparece como o Mercado Livre mandou.
  function resumirSituacao({ status, detalhes = [], fotos = 0, quantidade, descricao, lidaEm }) {
    const motivos = detalhes.map(item => DETALHES[item] || item).join(", ");
    const quando = lidaEm ? ` · lido em ${new Date(lidaEm).toLocaleString("pt-BR")}` : "";
    return [
      `${SITUACOES[status] || status || "Situação desconhecida"}${motivos ? ` (${motivos})` : ""}`,
      `${fotos} ${fotos === 1 ? "foto" : "fotos"}`,
      ...(Number.isInteger(quantidade) ? [`${quantidade} un. no anúncio`] : []),
      DESCRICOES[descricao] || DESCRICOES.indefinida
    ].join(" · ") + quando;
  }

  // O que acompanha a situação no resumo do anúncio: motivos, fotos e descrição.
  function complementarSituacao({ detalhes = [], fotos = 0, descricao }) {
    return [
      detalhes.map(item => DETALHES[item] || item).join(", "),
      `${fotos} ${fotos === 1 ? "foto" : "fotos"}`,
      DESCRICOES[descricao] || DESCRICOES.indefinida
    ].filter(Boolean).join(" · ");
  }

  window.mlAnuncioRegras = { CONDICOES, calcularPendencias, resumirSituacao, complementarSituacao, semGarantia };
})();
