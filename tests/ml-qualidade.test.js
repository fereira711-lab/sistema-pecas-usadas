// Notas do anúncio (supabase/functions/_shared/ml-qualidade.mjs), sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-qualidade.mjs")));

const QUALIDADE = {
  score: 92.6, level_wording: "Profissional",
  buckets: [
    { key: "CHARACTERISTICS", status: "COMPLETED", variables: [{ key: "GTIN", status: "COMPLETED" }] },
    { key: "MIDIA", status: "PENDING", title: "Mídia", variables: [{ key: "VIDEO", status: "PENDING", title: "Vídeo", rules: [{ status: "PENDING", wordings: { title: "Crie um vídeo" } }] }] }
  ]
};
const EXPERIENCIA = { reputation: { color: "RED", text: "Ruim", value: 30 }, subtitles: [{ order: 0, text: "Evite enviar <b>unidades</b> com defeito." }], metrics_details: { problems: [] } };

function cenario(respostas) {
  const chamadas = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerAnuncioAtivo() { return { id: 3, estado: "publicado", item_id: "MLB999" }; }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push([opcoes.method, caminho]);
    const [status, corpo] = respostas[caminho] || [404, {}];
    return { status, json: async () => corpo };
  };
  const consultar = async () => (await carregar()).consultarQualidade({ env: {}, banco, buscar, pedido: { pecaId: 7 } });
  return { consultar, chamadas };
}

test("qualidade: nota, objetivo pendente e experiência de compra, só com leituras", async () => {
  const falso = cenario({
    "/items/MLB999": [200, { seller_id: 3683311088 }],
    "/item/MLB999/performance": [200, QUALIDADE],
    "/reputation/items/MLB999/purchase_experience/integrators": [200, EXPERIENCIA]
  });
  const { corpo } = await falso.consultar();
  assert.deepEqual(corpo.qualidade, { nota: 93, nivel: "Profissional", pendentes: ["Crie um vídeo"] });
  assert.deepEqual(corpo.experiencia, { nota: 30, nivel: "Ruim", cor: "red", textos: ["Evite enviar unidades com defeito."] });
  assert.ok(falso.chamadas.every(([metodo]) => metodo === "GET"));
});

test("qualidade: tenta pelo produto do vendedor e informa o código quando não há resposta", async () => {
  const falso = cenario({
    "/items/MLB999": [200, { seller_id: 3683311088, user_product_id: "MLBU1" }],
    "/user-product/MLBU1/performance": [200, QUALIDADE]
  });
  const { corpo } = await falso.consultar();
  assert.equal(corpo.qualidade.nota, 93);
  assert.deepEqual(corpo.experiencia, { indisponivel: 404 });
});

test("qualidade: anúncio de outra conta não é consultado", async () => {
  const falso = cenario({ "/items/MLB999": [200, { seller_id: 1 }] });
  const resultado = await falso.consultar();
  assert.equal(resultado.status, 502);
  assert.equal(falso.chamadas.length, 1);
});
