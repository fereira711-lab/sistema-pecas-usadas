// Situação e descrição de anúncio publicado (supabase/functions/_shared/ml-anuncio.mjs), sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-anuncio.mjs")));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const REGISTRO = { id: 3, estado: "publicado", item_id: "MLB999", enviado: { descricao: "Anúncio de teste." }, resposta: { anuncio: { id: "MLB999" } } };
const ITEM = { seller_id: 3683311088, status: "paused", sub_status: ["picture_download_pending"], pictures: [{ id: "a" }] };

function cenario({ registro = REGISTRO, item = [200, ITEM], descricao = [404, {}], envio = [201, {}], dono = { id: 3683311088, tags: ["test_user"] } } = {}) {
  const chamadas = [];
  const gravados = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerAnuncioAtivo() { return registro; },
    async atualizarAnuncio(id, mudanca) { gravados.push({ id, ...mudanca }); }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body) });
    let resposta;
    if (caminho === "/users/me") resposta = [200, dono];
    else if (caminho.endsWith("/description")) resposta = opcoes.method === "GET" ? descricao : envio;
    else resposta = item;
    if (resposta[0] === null) throw new Error("sem resposta");
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const consultar = async acao => (await carregar()).consultarAnuncio({ env: ENV, banco, buscar, pedido: { pecaId: 7, acao } });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET");
  return { chamadas, gravados, escritas, consultar };
}

test("situação: só lê e guarda a leitura sem perder a resposta anterior", async () => {
  const falso = cenario();
  const { status, corpo } = await falso.consultar("situacao");

  assert.equal(status, 200);
  assert.equal(corpo.situacao.status, "paused");
  assert.deepEqual(corpo.situacao.detalhes, ["picture_download_pending"]);
  assert.equal(corpo.situacao.fotos, 1);
  assert.equal(corpo.situacao.descricao, "nao");
  assert.equal(falso.escritas().length, 0);
  assert.deepEqual(falso.gravados[0].resposta.anuncio, { id: "MLB999" });
});

test("descrição: envia uma vez o texto gravado quando o anúncio está sem", async () => {
  const falso = cenario();
  const { corpo } = await falso.consultar("descricao");

  assert.deepEqual(falso.escritas(), [{ caminho: "/items/MLB999/description", metodo: "POST", corpo: { plain_text: "Anúncio de teste." } }]);
  assert.equal(corpo.situacao.descricao, "sim");
});

test("descrição: não envia se já existe, se a leitura é duvidosa ou se a conta não confere", async () => {
  const casos = [
    { descricao: [200, { plain_text: "Já tem" }] },
    { descricao: [429, null] },
    { descricao: [null] },
    { dono: { id: 2645916034, tags: [] } },
    { item: [200, { ...ITEM, seller_id: 2645916034 }] },
    { registro: { ...REGISTRO, estado: "sem_resposta" } },
    { registro: { ...REGISTRO, enviado: {} } }
  ];

  for (const caso of casos) {
    const falso = cenario(caso);
    await falso.consultar("descricao");
    assert.equal(falso.escritas().length, 0, JSON.stringify(caso));
  }
});

test("descrição: sem confirmação não é dada como enviada nem repetida", async () => {
  for (const envio of [[429, {}], [500, null], [null]]) {
    const falso = cenario({ envio });
    const { corpo } = await falso.consultar("descricao");

    assert.equal(corpo.situacao.descricao, "indefinida");
    assert.match(corpo.aviso, /não foi confirmada/);
    assert.equal(falso.escritas().length, 1);
  }
});
