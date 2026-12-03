// O que falta para um anúncio poder ser publicado (funções puras, sem tela e sem rede).
(function () {
  // Códigos oficiais de ITEM_CONDITION no Mercado Livre.
  const CONDICOES = {
    novo: { nome: "Novo", id: "2230284" },
    usado: { nome: "Usado", id: "2230581" },
    recondicionado: { nome: "Recondicionado", id: "2230582" }
  };

  function calcularPendencias({ preco, saldo, temFoto, condicao, titulo, detalhes, valores = {}, tipoAnuncio }) {
    const pendencias = [];
    const nome = String(titulo || "").trim();

    if (!(Number(preco) > 0)) pendencias.push("Definir o preço de venda da peça.");
    if (!(Number(saldo) > 0)) pendencias.push("A peça está sem estoque.");
    if (!temFoto) pendencias.push("Adicionar uma foto da peça.");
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

    return pendencias;
  }

  window.mlAnuncioRegras = { CONDICOES, calcularPendencias };
})();
