// Publicação de anúncio (supabase/functions/_shared/ml-publicar.mjs), com banco e Mercado Livre falsos.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-publicar.mjs")));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const PECA = { preco: 1200, saldo: 1, condicao: "usado", imagemUrl: "https://projeto.exemplo/storage/v1/object/public/pecas/a.png" };
const CATEGORIA = { path_from_root: [{ name: "Cabeçotes" }], children_categories: [], settings: { listing_allowed: true, status: "enabled", max_title_length: 200 } };
const ATRIBUTOS = [
  { id: "ITEM_CONDITION", values: [{ id: "2230581", name: "Usado" }], tags: {} },
  { id: "BRAND", name: "Marca", tags: { required: true }, values: [{ id: "111", name: "Chevrolet" }] }
];
const PEDIDO = {
  pecaId: 7, titulo: "Teste - cabeçote onix", categoriaId: "MLB123", tipoAnuncio: "gold_special",
  descricao: "Anúncio de teste.", atributos: { BRAND: "chevrolet" },
  conferido: { preco: 1200, quantidade: 1, condicao: "usado" }
};

function cenario({ peca = PECA, conta = {}, criacao = [201, { id: "MLB999", permalink: "https://produto.exemplo/MLB999" }], descricao = [201, {}], ocupado = false, conexao = {} } = {}) {
  const chamadas = [];
  const registros = [];
  const banco = {
    registros,
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null, ...conexao }; },
    async lerPecaParaAnuncio() { return peca; },
    async reservarAnuncio(registro) {
      if (ocupado) return null;
      registros.push({ ...registro });
      return registros.length;
    },
    async atualizarAnuncio(id, mudanca) { Object.assign(registros[id - 1], mudanca); }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body), gravados: registros.length });
    let resposta;
    if (caminho === "/users/me") resposta = [200, { id: 3683311088, tags: ["test_user", "user_product_seller"], ...conta }];
    else if (caminho.endsWith("/available_listing_types")) resposta = [200, { available: [{ id: "gold_special" }] }];
    else if (caminho.endsWith("/attributes")) resposta = [200, ATRIBUTOS];
    else if (caminho.startsWith("/categories/")) resposta = [200, CATEGORIA];
    else if (caminho.endsWith("/description")) resposta = descricao;
    else resposta = criacao;
    if (resposta[0] === null) throw new Error("sem resposta");
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const publicar = async (pedido = PEDIDO) => (await carregar()).publicarAnuncio({ env: ENV, banco, buscar, pedido, usuarioId: "u1" });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET");
  return { banco, chamadas, escritas, publicar };
}

test("publicar: grava antes de enviar, usa os dados do banco e manda a descrição", async () => {
  const falso = cenario();
  const { status, corpo } = await falso.publicar();
  const [criacao, descricao] = falso.escritas();

  assert.equal(status, 200);
  assert.equal(corpo.estado, "publicado");
  assert.equal(criacao.caminho, "/items");
  assert.equal(criacao.gravados, 1);
  assert.equal(criacao.corpo.family_name, "Teste - cabeçote onix");
  assert.equal(criacao.corpo.price, 1200);
  assert.equal(criacao.corpo.available_quantity, 1);
  assert.equal(criacao.corpo.condition, undefined);
  assert.deepEqual(criacao.corpo.attributes, [{ id: "BRAND", value_id: "111" }, { id: "ITEM_CONDITION", value_id: "2230581" }]);
  assert.equal(descricao.caminho, "/items/MLB999/description");
  assert.equal(falso.banco.registros[0].estado, "publicado");
  assert.equal(falso.banco.registros[0].item_id, "MLB999");
});

test("publicar: recusa clara libera a peça e mostra o motivo", async () => {
  const falso = cenario({ criacao: [400, { message: "Validation error", cause: [{ type: "warning", message: "aviso" }, { type: "error", message: "Marca inválida" }] }] });
  const { corpo } = await falso.publicar();

  assert.equal(corpo.estado, "recusado");
  assert.deepEqual(corpo.erros, ["Marca inválida"]);
  assert.equal(falso.banco.registros[0].estado, "recusado");
  assert.equal(falso.escritas().length, 1);
});

test("publicar: sem confirmação trava e não repete", async () => {
  for (const criacao of [[null], [500, null], [409, {}], [408, {}], [201, {}]]) {
    const falso = cenario({ criacao });
    const { corpo } = await falso.publicar();

    assert.equal(corpo.estado, "sem_resposta", String(criacao[0]));
    assert.equal(falso.banco.registros[0].estado, "sem_resposta");
    assert.equal(falso.escritas().length, 1);
  }
});

test("publicar: peça com envio ativo não envia de novo", async () => {
  const falso = cenario({ ocupado: true });

  assert.equal((await falso.publicar()).status, 409);
  assert.equal(falso.escritas().length, 0);
});

test("publicar: outra conta não envia nada", async () => {
  for (const extra of [{ conta: { id: 2645916034 } }, { conta: { tags: [] } }, { conexao: { ml_user_id: "2645916034" } }]) {
    const falso = cenario(extra);

    assert.equal((await falso.publicar()).status, 409);
    assert.equal(falso.escritas().length, 0);
    assert.equal(falso.banco.registros.length, 0);
  }
});

test("publicar: dado faltando ou diferente do conferido não envia nada", async () => {
  const casos = [
    [{ peca: { ...PECA, condicao: "" } }, PEDIDO],
    [{ peca: { ...PECA, saldo: 0 } }, PEDIDO],
    [{ peca: { ...PECA, imagemUrl: "https://outro.exemplo/a.png" } }, PEDIDO],
    [{ peca: { ...PECA, preco: 900 } }, PEDIDO],
    [{}, { ...PEDIDO, titulo: "cabeçote onix" }],
    [{}, { ...PEDIDO, tipoAnuncio: "gold_pro" }],
    [{}, { ...PEDIDO, atributos: {} }]
  ];

  for (const [extra, pedido] of casos) {
    const falso = cenario(extra);
    const resultado = await falso.publicar(pedido);

    assert.equal(resultado.status, 400, JSON.stringify([extra, pedido]));
    assert.equal(falso.escritas().length, 0);
    assert.equal(falso.banco.registros.length, 0);
  }
});

test("publicar: falha na descrição não desfaz o anúncio", async () => {
  const falso = cenario({ descricao: [500, null] });
  const { corpo } = await falso.publicar();

  assert.equal(corpo.estado, "publicado");
  assert.match(corpo.aviso, /descrição/);
  assert.equal(falso.banco.registros[0].estado, "publicado");
  assert.equal(falso.escritas().length, 2);
});
