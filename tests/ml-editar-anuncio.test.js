// Edição do anúncio inteiro (supabase/functions/_shared/ml-editar.mjs, pela ação "editar"), sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const carregar = nome => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", nome)));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const FOTO = "https://projeto.exemplo/storage/v1/object/public/pecas/nova.jpg";
const ITEM = {
  seller_id: 3683311088, status: "active", sub_status: [], price: 500, available_quantity: 1, sold_quantity: 0,
  title: "Peça teste", category_id: "MLB100", listing_type_id: "gold_special",
  pictures: [{ id: "a", secure_url: "https://img/a" }, { id: "b", secure_url: "https://img/b" }],
  attributes: [{ id: "BRAND", name: "Marca", value_name: "Fiat" }, { id: "ITEM_CONDITION", name: "Condição", value_id: "2230284", value_name: "Novo" }],
  sale_terms: [], shipping: { local_pick_up: false }
};
const CATEGORIA = {
  "/categories/MLB100": { path_from_root: [{ name: "Peças" }], children_categories: [], settings: { listing_allowed: true, status: "enabled", max_title_length: 60, max_pictures_per_item: 3 } },
  "/categories/MLB100/attributes": [
    { id: "BRAND", name: "Marca", value_type: "string", tags: { required: true } },
    { id: "COLOR", name: "Cor", value_type: "string", values: [{ id: "52049", name: "Preto" }] },
    { id: "ITEM_CONDITION", name: "Condição", values: [{ id: "2230284", name: "Novo" }, { id: "2230581", name: "Usado" }] }
  ],
  "/users/3683311088/available_listing_types": { available: [{ id: "gold_special" }, { id: "gold_pro" }] },
  "/categories/MLB100/sale_terms": [
    { id: "WARRANTY_TYPE", values: [{ id: "2230280", name: "Garantia do vendedor" }] },
    { id: "WARRANTY_TIME", allowed_units: [{ name: "dias" }] }
  ]
};

function cenario({ item = ITEM, peca = { condicao: "usado", imagemUrl: FOTO, fotosExtras: [], embalagem: { altura: 10, largura: 20, comprimento: 30, peso: 800 } }, recusar = null } = {}) {
  let atual = structuredClone(item);
  const chamadas = [];
  const gravados = [];
  const historico = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerAnuncioAtivo() { return { id: 3, estado: "publicado", item_id: "MLB999", enviado: { anuncio: { price: 500 } }, resposta: {} }; },
    async atualizarAnuncio(id, mudanca) { gravados.push(mudanca); },
    async registrarHistorico(linhas) { historico.push(...linhas); },
    async lerPecaParaAnuncio() { return { saldo: 1, ...peca }; }
  };
  // O anúncio falso aplica o que foi aceito, para a releitura refletir a escrita.
  const aplicar = (caminho, corpo) => {
    if (caminho.endsWith("/listing_type")) atual.listing_type_id = corpo.id;
    else if (caminho.endsWith("/family_name")) atual.family_name = corpo.family_name;
    else if (corpo.pictures) atual.pictures = corpo.pictures.map((foto, indice) => (foto.id ? { id: foto.id } : { id: `nova${indice}` }));
    else if (corpo.attributes) {
      for (const novo of corpo.attributes) atual.attributes = [...atual.attributes.filter(linha => linha.id !== novo.id), novo];
    } else atual = { ...atual, ...corpo };
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body) });
    let resposta;
    if (caminho === "/users/me") resposta = [200, { id: 3683311088, tags: ["test_user"] }];
    else if (CATEGORIA[caminho]) resposta = [200, CATEGORIA[caminho]];
    else if (caminho.startsWith("/pricing-automation/") || caminho.endsWith("/description")) resposta = [404, {}];
    else if (opcoes.method !== "GET") {
      if (recusar?.(caminho, JSON.parse(opcoes.body))) resposta = [400, { message: "recusado no teste" }];
      else { aplicar(caminho, JSON.parse(opcoes.body)); resposta = [200, {}]; }
    } else resposta = [200, atual];
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const editar = async extra => (await carregar("ml-anuncio.mjs")).consultarAnuncio({ env: ENV, banco, buscar, pedido: { pecaId: 7, acao: "editar", ...extra } });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET").map(({ metodo, caminho, corpo }) => [metodo, caminho, corpo]);
  return { editar, escritas, gravados, historico };
}

test("título: um envio, e produto do vendedor muda o nome da família", async () => {
  const simples = cenario();
  const { corpo } = await simples.editar({ titulo: "Peça teste nova", conferido: { titulo: "Peça teste" } });
  assert.deepEqual(simples.escritas(), [["PUT", "/items/MLB999", { title: "Peça teste nova" }]]);
  assert.equal(corpo.ok, true);
  assert.equal(corpo.campos.titulo, "Peça teste nova");
  assert.equal(simples.gravados[0].titulo, "Peça teste nova");

  const familia = cenario({ item: { ...ITEM, family_name: "Família teste" } });
  await familia.editar({ titulo: "Outra teste", conferido: { titulo: "Família teste" } });
  assert.deepEqual(familia.escritas(), [["PUT", "/items/MLB999/family_name", { family_name: "Outra teste" }]]);
});

test("fotos: reordena, tira e inclui foto da peça", async () => {
  const falso = cenario();
  const { corpo } = await falso.editar({ fotos: [{ id: "b" }, { source: FOTO }], conferido: { fotos: ["a", "b"] } });
  assert.deepEqual(falso.escritas(), [["PUT", "/items/MLB999", { pictures: [{ id: "b" }, { source: FOTO }] }]]);
  assert.equal(corpo.ok, true);
});

test("características: só o que mudou, e a condição vem da peça", async () => {
  const falso = cenario();
  const { corpo } = await falso.editar({
    caracteristicas: { atributos: { BRAND: "Fiat", COLOR: "preto" }, condicao: true },
    conferido: { atributos: { BRAND: "Fiat", COLOR: "" }, condicaoId: "2230284" }
  });
  assert.deepEqual(falso.escritas(), [["PUT", "/items/MLB999", { attributes: [{ id: "COLOR", value_id: "52049" }, { id: "ITEM_CONDITION", value_id: "2230581" }] }]]);
  assert.equal(corpo.ok, true);
});

test("venda e envio: garantia, retirada e embalagem, com o tipo por último", async () => {
  const falso = cenario();
  const { corpo } = await falso.editar({
    venda: { tipo: "gold_pro", garantia: { tipo: "2230280", prazo: "90", unidade: "dias" }, retirada: "sim", embalagem: true },
    conferido: { tipo: "gold_special", garantia: "", retirada: "nao" }
  });
  assert.deepEqual(falso.escritas(), [
    ["PUT", "/items/MLB999", { sale_terms: [{ id: "WARRANTY_TYPE", value_id: "2230280" }, { id: "WARRANTY_TIME", value_name: "90 dias" }] }],
    ["PUT", "/items/MLB999", { shipping: { local_pick_up: true } }],
    ["PUT", "/items/MLB999", { attributes: [
      { id: "SELLER_PACKAGE_HEIGHT", value_name: "10 cm" }, { id: "SELLER_PACKAGE_WIDTH", value_name: "20 cm" },
      { id: "SELLER_PACKAGE_LENGTH", value_name: "30 cm" }, { id: "SELLER_PACKAGE_WEIGHT", value_name: "800 g" }
    ] }],
    ["POST", "/items/MLB999/listing_type", { id: "gold_pro" }]
  ]);
  assert.equal(corpo.ok, true);
  assert.equal(falso.gravados[0].enviado.anuncio.listing_type_id, "gold_pro");
  assert.equal(corpo.situacao.tipo, "gold_pro");
});

test("o primeiro passo recusado para os seguintes", async () => {
  const falso = cenario({ recusar: (caminho, corpo) => Boolean(corpo.shipping) });
  const { corpo } = await falso.editar({
    venda: { tipo: "gold_pro", garantia: { tipo: "2230280", prazo: "90", unidade: "dias" }, retirada: "sim" },
    conferido: { tipo: "gold_special", garantia: "", retirada: "nao" }
  });
  assert.equal(falso.escritas().length, 2);
  assert.equal(corpo.ok, false);
  assert.match(corpo.aviso, /Garantia alterada\..*recusado no teste/);
});

test("nada sai se a leitura mudou, há venda, a foto é estranha ou falta campo obrigatório", async () => {
  const vendido = { ...ITEM, sold_quantity: 2 };
  const casos = [
    [{ titulo: "Sem a palavra", conferido: { titulo: "Peça teste" } }],
    [{ titulo: "Novo teste", conferido: { titulo: "outro" } }],
    [{ titulo: "Novo teste", conferido: { titulo: "Peça teste" } }, { item: vendido }],
    [{ fotos: [], conferido: { fotos: ["a", "b"] } }],
    [{ fotos: [{ id: "a" }], conferido: { fotos: ["a"] } }],
    [{ fotos: [{ id: "zzz" }], conferido: { fotos: ["a", "b"] } }],
    [{ fotos: [{ id: "a" }, { source: "https://outro.site/x.jpg" }], conferido: { fotos: ["a", "b"] } }],
    [{ fotos: [{ id: "a" }, { id: "b" }, { source: FOTO }, { source: `${FOTO}2` }], conferido: { fotos: ["a", "b"] } }, { peca: { imagemUrl: FOTO, fotosExtras: [`${FOTO}2`] } }],
    [{ caracteristicas: { atributos: { BRAND: "" } }, conferido: { atributos: { BRAND: "Fiat" } } }],
    [{ caracteristicas: { atributos: { BRAND: "Ford" } }, conferido: { atributos: { BRAND: "VW" } } }],
    [{ caracteristicas: { atributos: {}, condicao: true }, conferido: { condicaoId: "2230284" } }, { item: vendido }],
    [{ venda: { tipo: "free" }, conferido: { tipo: "gold_special" } }],
    [{ venda: { embalagem: true }, conferido: {} }, { peca: { embalagem: null } }],
    // Um erro em uma parte segura o pedido inteiro.
    [{ preco: 450, venda: { tipo: "free" }, conferido: { preco: 500, tipo: "gold_special" } }]
  ];
  for (const [pedido, caso] of casos) {
    const falso = cenario(caso);
    await falso.editar(pedido);
    assert.deepEqual(falso.escritas(), [], JSON.stringify(pedido));
  }
});

test("histórico: mudança de tipo, garantia e característica vira linha; leitura antiga não inventa mudança", async () => {
  const { compararLeituras } = await carregar("ml-historico.mjs");
  const { retratoDosCampos } = await carregar("ml-editar.mjs");
  const antes = retratoDosCampos(ITEM);
  const depois = retratoDosCampos({
    ...ITEM, listing_type_id: "gold_pro", sale_terms: [{ id: "WARRANTY_TYPE", value_name: "Sem garantia" }],
    attributes: [{ id: "BRAND", name: "Marca", value_name: "Ford" }, ITEM.attributes[1]]
  });
  const linhas = compararLeituras(antes, depois);
  assert.deepEqual(linhas.map(linha => linha.campo), ["tipo", "garantia", "caracteristicas"]);
  assert.equal(linhas[2].antes, "Marca: Fiat");
  assert.equal(linhas[2].depois, "Marca: Ford");
  assert.deepEqual(compararLeituras({}, depois), []);
});

test("vários valores: vão separados por vírgula e a releitura vale em qualquer ordem", async () => {
  CATEGORIA["/categories/MLB200"] = CATEGORIA["/categories/MLB100"];
  CATEGORIA["/categories/MLB200/attributes"] = [{ id: "POSICAO", name: "Posição", value_type: "string", tags: { multivalued: true } }];
  CATEGORIA["/categories/MLB200/sale_terms"] = [];
  const falso = cenario({ item: { ...ITEM, category_id: "MLB200", attributes: [{ id: "POSICAO", name: "Posição", value_name: "Direita", values: [{ name: "Direita" }, { name: "Esquerda" }] }] } });
  // O que já tem vários valores é comparado pelo conjunto lido.
  const { corpo } = await falso.editar({ caracteristicas: { atributos: { POSICAO: "Traseira, Dianteira" } }, conferido: { atributos: { POSICAO: "Direita, Esquerda" } } });
  assert.deepEqual(falso.escritas(), [["PUT", "/items/MLB999", { attributes: [{ id: "POSICAO", value_name: "Traseira, Dianteira" }] }]]);
  assert.equal(corpo.ok, true);
  assert.equal(corpo.campos.atributos.POSICAO, "Traseira, Dianteira");
});

test("título, preço e tipo saem num pedido só, com o tipo antes de qualquer descrição", async () => {
  const falso = cenario();
  const { corpo } = await falso.editar({ preco: 600, titulo: "Peça teste nova", venda: { tipo: "gold_pro" }, conferido: { preco: 500, titulo: "Peça teste", tipo: "gold_special" } });
  assert.deepEqual(falso.escritas().map(([metodo, caminho]) => `${metodo} ${caminho}`), ["PUT /items/MLB999", "PUT /items/MLB999", "POST /items/MLB999/listing_type"]);
  assert.equal(corpo.ok, true);
});
