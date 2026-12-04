// Respostas prontas montadas só com os dados da peça (funções puras, sem IA, sem tela e sem rede).
(function () {
  const CONDICOES = { novo: "nova", usado: "usada", recondicionado: "recondicionada" };

  function respostasProntas(peca) {
    if (!peca) return [];
    const prontas = [];
    const saldo = Number(peca.saldo);
    const preco = Number(peca.preco);

    if (saldo > 0) {
      const valor = preco > 0 ? ` O preço é ${preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.` : "";
      prontas.push({ nome: "Disponibilidade", texto: `Olá! Temos disponível, ${saldo} ${saldo === 1 ? "unidade" : "unidades"}.${valor}` });
    } else {
      prontas.push({ nome: "Sem estoque", texto: "Olá! No momento estamos sem estoque desta peça." });
    }
    if (CONDICOES[peca.condicao]) prontas.push({ nome: "Condição", texto: `Olá! A peça é ${CONDICOES[peca.condicao]}.` });
    const compatibilidade = String(peca.compatibilidade || "").trim();
    if (compatibilidade) {
      prontas.push({ nome: "Compatibilidade", texto: `Olá! Compatibilidade informada: ${compatibilidade}. Confira o modelo, o ano e o motor do seu veículo.` });
    }
    return prontas;
  }

  window.mlPerguntasRegras = { respostasProntas };
})();
