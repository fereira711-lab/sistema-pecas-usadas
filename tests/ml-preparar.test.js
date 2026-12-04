// Preparação do anúncio: função do servidor (só GET) e as pendências mostradas na tela.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { carregarScript } = require("./helpers/carregar-script");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-preparar.mjs")));
const { calcularPendencias } = carregarScript("js/ml-anuncio-regras.js").mlAnuncioRegras;

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const CONEXAO = { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null };
const banco = (conexao = CONEXAO) => ({ async lerConexao() { return conexao; } });

function rede(respostas) {
  const chamadas = [];
  return {
    chamadas,
    buscar: async (url, opcoes) => {
      chamadas.push({ url, metodo: opcoes.method });
      const [status, corpo] = respostas(url);
      return { status, json: async () => corpo };
    }
  };
}

const CATEGORIA = { path_from_root: [{ name: "Acessórios para Veículos" }, { name: "Cabeçotes" }], children_categories: [], settings: { listing_allowed: true, status: "enabled", max_title_length: 60 } };
const ATRIBUTOS = [
  { id: "ITEM_CONDITION", values: [{ id: "2230284", name: "Novo" }, { id: "2230581", name: "Usado" }], tags: {} },
  { id: "BRAND", name: "Marca", value_type: "string", tags: { required: true } },
  { id: "COLOR", name: "Cor", tags: {} },
  { id: "INTERNO", name: "Interno", tags: { required: true, read_only: true } }
];

test("preparo: categoria traz só os campos obrigatórios e usa só leitura", async () => {
  const { prepararAnuncio } = await carregar();
  const tipos = { available: [{ id: "gold_special" }, { id: "desconhecido" }] };
  const falsa = rede(url => [200, url.includes("listing_types") ? tipos : url.endsWith("/attributes") ? ATRIBUTOS : CATEGORIA]);

  const { status, corpo } = await prepararAnuncio({ env: ENV, banco: banco(), buscar: falsa.buscar, pedido: { acao: "categoria", categoriaId: "MLB123" } });

  assert.equal(status, 200);
  assert.deepEqual(corpo.obrigatorios.map(item => item.id), ["BRAND"]);
  assert.equal(corpo.condicoes.length, 2);
  assert.equal(corpo.categoria.aceitaAnuncio, true);
  assert.equal(corpo.categoria.maxTitulo, 60);
  assert.deepEqual(corpo.opcionais.map(item => item.id), ["COLOR"]);
  assert.deepEqual(falsa.chamadas.map(chamada => chamada.metodo), ["GET", "GET", "GET", "GET"]);
  assert.deepEqual(corpo.tiposAnuncio.map(item => item.id), ["gold_special"]);
});

test("preparo: ficha mostra código universal, esconde o que o sistema preenche e lê a garantia", async () => {
  const { lerAtributos, lerGarantia } = await carregar();
  const { opcionais } = lerAtributos([
    { id: "GTIN", tags: { hidden: true } },
    { id: "OUTRO", tags: { hidden: true } },
    { id: "SELLER_SKU", tags: {} },
    { id: "SELLER_PACKAGE_WEIGHT", tags: {} },
    { id: "DIAMETRO", value_type: "number_unit", allowed_units: [{ name: "cm" }], default_unit: "cm", tags: {} }
  ]);

  assert.deepEqual(opcionais.map(item => item.id), ["GTIN", "DIAMETRO"]);
  assert.deepEqual(opcionais[1].unidades, ["cm"]);
  assert.deepEqual(lerGarantia([
    { id: "WARRANTY_TYPE", values: [{ id: "1", name: "Garantia do vendedor" }] },
    { id: "WARRANTY_TIME", allowed_units: [{ name: "meses" }] }
  ]), { tipos: [{ id: "1", nome: "Garantia do vendedor" }], unidades: ["meses"] });
  assert.equal(lerGarantia(null), null);
});

test("preparo: sem conta de teste conectada nada é chamado", async () => {
  const { prepararAnuncio } = await carregar();

  for (const conexao of [null, { ...CONEXAO, situacao: "login_necessario" }, { ...CONEXAO, ml_user_id: "2645916034" }]) {
    const falsa = rede(() => [200, []]);
    const resultado = await prepararAnuncio({ env: ENV, banco: banco(conexao), buscar: falsa.buscar, pedido: { acao: "categorias", titulo: "cabeçote onix" } });

    assert.equal(resultado.status, 409);
    assert.equal(falsa.chamadas.length, 0);
  }
});

test("preparo: pedido inválido é recusado e falha do ML não vira lista vazia", async () => {
  const { prepararAnuncio } = await carregar();
  const falsa = rede(() => [500, null]);
  const pedir = pedido => prepararAnuncio({ env: ENV, banco: banco(), buscar: falsa.buscar, pedido });

  assert.equal((await pedir({ acao: "categoria", categoriaId: "../users/me" })).status, 400);
  assert.equal((await pedir({ acao: "publicar" })).status, 400);
  assert.equal(falsa.chamadas.length, 0);
  assert.equal((await pedir({ acao: "categorias", titulo: "cabeçote onix" })).status, 502);
});

function completo(extra = {}) {
  return {
    preco: 1200, saldo: 1, temFoto: true, tipoAnuncio: "gold_special", condicao: "usado", titulo: "Teste - cabeçote onix",
    detalhes: { categoria: { aceitaAnuncio: true, maxTitulo: 60 }, condicoes: [{ id: "2230581", nome: "Usado" }], obrigatorios: [{ id: "BRAND", nome: "Marca" }] },
    valores: { BRAND: "GM" },
    ...extra
  };
}

test("preparo: anúncio completo não tem pendência", () => {
  assert.deepEqual([...calcularPendencias(completo())], []);
});

test("preparo: cada dado que falta vira uma pendência", () => {
  const casos = [
    [{ preco: 0 }, /preço/],
    [{ saldo: 0 }, /estoque/],
    [{ temFoto: false }, /foto/],
    [{ condicao: "" }, /condição/],
    [{ condicao: "recondicionado" }, /não aceita/],
    [{ titulo: "cabeçote onix" }, /teste/],
    [{ titulo: `Teste ${"x".repeat(80)}` }, /60/],
    [{ detalhes: null }, /categoria/],
    [{ tipoAnuncio: "" }, /tipo de anúncio/],
    [{ valores: { BRAND: "  " } }, /Marca/],
    [{ embalagem: { altura: 30 } }, /embalagem/],
    [{ detalhes: { ...completo().detalhes, categoria: { aceitaAnuncio: true, maxFotos: 1 } }, totalFotos: 2 }, /fotos/],
    [{ detalhes: { ...completo().detalhes, garantia: { tipos: [{ id: "1", nome: "Garantia do vendedor" }] } }, garantia: { tipo: "1", prazo: "" } }, /prazo/]
  ];

  for (const [extra, esperado] of casos) {
    const pendencias = calcularPendencias(completo(extra));
    assert.ok(pendencias.some(item => esperado.test(item)), `${JSON.stringify(extra)} -> ${pendencias.join(" | ")}`);
  }
});
