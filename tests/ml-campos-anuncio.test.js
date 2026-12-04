// Escolha e textos dos campos mostrados no resumo e na lista de anúncios.
const test = require("node:test");
const assert = require("node:assert/strict");
const { carregarScript } = require("./helpers/carregar-script");

const tela = carregarScript("js/ml-campos-anuncio.js");
tela.moedaUtils = { formatarMoedaBR: valor => `R$ ${Number(valor).toFixed(2)}` };
tela.mlAnuncios = { nomeDoTipo: tipo => (tipo === "gold_pro" ? "Premium" : "—"), escapar: valor => String(valor) };
const { mlCamposAnuncio: campos } = tela;
const PADRAO = "foto,preco,situacao,tipo,noanuncio,condicao";

test("Campos: sem escolha guardada vale o padrao; escolha antiga nao esconde campo novo", () => {
  assert.equal(campos.escolhidos(null).join(), PADRAO);
  assert.equal(campos.escolhidos("não é json").join(), PADRAO);
  assert.equal(campos.escolhidos('{"foto":false,"vendas":true}').join(), "preco,situacao,tipo,noanuncio,condicao,vendas");
});

test("Campos: textos a partir do anuncio e da peca", () => {
  const anuncio = { peca_id: 1, tipo: "gold_pro", situacao: { preco: 850, quantidade: 1, vendidos: 0, titulo: "Título no ML" } };
  const peca = { nome: "Peça", condicao: "usado", mlFicha: { categoria: { nome: "Cabeçotes (Motor)" } } };
  assert.deepEqual(["preco", "tipo", "noanuncio", "condicao", "categoria", "vendas", "leitura"].map(id => campos.texto(id, anuncio, peca)),
    ["R$ 850.00", "Premium", "1", "Usado", "Cabeçotes", "0", "—"]);
  assert.equal(campos.titulo(anuncio, peca), "Título no ML");
  assert.equal(campos.titulo({ peca_id: 1 }, peca), "Peça");
  assert.equal(campos.texto("preco", { peca_id: 1 }, {}), "—");
});

test("Campos: garantia como foi publicada", () => {
  assert.equal(campos.garantia(null), "Não informada");
  assert.equal(campos.garantia([{ id: "WARRANTY_TYPE", value_id: "1" }, { id: "WARRANTY_TIME", value_name: "90 dias" }]), "90 dias");
  assert.equal(campos.garantia([{ id: "WARRANTY_TYPE", value_id: "2" }]), "Sem garantia");
});

test("Campos: foto so com endereco https", () => {
  assert.match(campos.foto({ imagemUrl: "https://x/y.jpg" }), /<img /);
  assert.match(campos.foto({ imagemUrl: "javascript:alert(1)" }), /ri-image-line/);
});
