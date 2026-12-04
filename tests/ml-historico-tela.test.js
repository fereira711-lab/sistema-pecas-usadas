// Textos do histórico dos anúncios e os alertas que nascem dele.
const test = require("node:test");
const assert = require("node:assert/strict");
const { carregarScript } = require("./helpers/carregar-script");

const tela = carregarScript("js/ml-historico-tela.js");
tela.moedaUtils = { formatarMoedaBR: valor => `R$ ${Number(valor).toFixed(2)}` };
const { mlHistorico } = tela;
const financeiroUtils = carregarScript("js/financeiro-utils.js").financeiroUtils;
const { alertasRegras } = carregarScript("js/alertas-regras.js");

test("Historico: textos de situacao, preco e venda", () => {
  assert.equal(mlHistorico.descrever({ evento: "mudanca", campo: "status", antes: "active", depois: "paused:out_of_stock" }).texto,
    "Situação: Ativo → Pausado (sem estoque)");
  assert.equal(mlHistorico.descrever({ evento: "mudanca", campo: "preco", antes: "500", depois: "450" }).texto, "Preço: R$ 500.00 → R$ 450.00");
  assert.equal(mlHistorico.descrever({ evento: "venda", pedido_id: "99", depois: "cancelled", quantidade: 1, valor: 500 }).texto,
    "Pedido 99 cancelado · 1 un. · R$ 500.00");
  assert.equal(mlHistorico.descrever({ evento: "mudanca", campo: "descricao", antes: "a", depois: "b" }).textos.depois, "b");
});

test("Historico: so o que veio de fora e nao foi visto e novidade", () => {
  assert.equal(mlHistorico.eNovidade({ origem: "mercado_livre", visto_em: null }), true);
  assert.equal(mlHistorico.eNovidade({ origem: "mercado_livre", visto_em: "2026-12-04T10:00:00Z" }), false);
  assert.equal(mlHistorico.eNovidade({ origem: "patio", visto_em: null }), false);
});

test("Alertas: pedido do Mercado Livre esperando decisao", () => {
  const grupos = alertasRegras.calcularAtencao({
    pecas: [], entradasEstoque: [], vendas: [], consumosEstoque: [], custosVenda: [], origens: [],
    pedidosPendentes: [{ id: 1, pedido_id: "99", peca_id: 1, quantidade: 1, situacao: "cancelado" }]
  }, { financeiro: financeiroUtils });
  assert.deepEqual(Array.from(grupos, grupo => grupo.tipo), ["pedido-mercado-livre"]);
});

test("Alertas: venda no Mercado Livre por pedido e mudanca fora do Patio por peca", () => {
  const linha = campos => ({ origem: "mercado_livre", visto_em: null, peca_id: 1, evento: "mudanca", ...campos });
  const grupos = alertasRegras.calcularAtencao({
    pecas: [], entradasEstoque: [], vendas: [], consumosEstoque: [], custosVenda: [], origens: [],
    novidadesAnuncios: [
      linha({ evento: "venda", pedido_id: "99", depois: "cancelled" }),
      linha({ evento: "venda", pedido_id: "99", depois: "paid" }),
      linha({ campo: "preco" }),
      linha({ campo: "titulo" }),
      linha({ campo: "preco", peca_id: 2, visto_em: "2026-12-04T10:00:00Z" })
    ]
  }, { financeiro: financeiroUtils });

  assert.deepEqual(Array.from(grupos, grupo => grupo.tipo), ["venda-mercado-livre", "anuncio-mudou"]);
  assert.equal(grupos[0].itens.length, 1);
  assert.equal(grupos[0].itens[0].linhas[0].depois, "cancelled");
  assert.equal(grupos[1].itens.length, 1);
});
