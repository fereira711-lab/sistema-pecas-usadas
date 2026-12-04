// Perguntas (supabase/functions/_shared/ml-perguntas.mjs) e respostas prontas, sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-perguntas.mjs")));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const PERGUNTA = { id: 111, seller_id: 3683311088, status: "UNANSWERED", item_id: "MLB999", text: "Tem disponível?", date_created: "2026-12-04T10:00:00.000-04:00", from: { id: 555 } };

function cenario({ busca = [200, { total: 1, questions: [PERGUNTA] }], pergunta = [200, PERGUNTA], envio = [201, {}], dono = { id: 3683311088, tags: ["test_user"] } } = {}) {
  const chamadas = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerPecasPorAnuncios() { return { MLB999: { nome: "Cabeçote", preco: 1200, saldo: 1, condicao: "usado", compatibilidade: "Onix 1.4" } }; }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, consulta: new URL(url).searchParams, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body) });
    let resposta;
    if (caminho === "/users/me") resposta = [200, dono];
    else if (caminho === "/questions/search") resposta = busca;
    else if (caminho.startsWith("/questions/")) resposta = pergunta;
    else if (caminho === "/answers") resposta = envio;
    else resposta = [200, { title: "Teste - cabeçote" }];
    if (resposta[0] === null) throw new Error("sem resposta");
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const tratar = async pedido => (await carregar()).tratarPerguntas({ env: ENV, banco, buscar, pedido });
  const responder = () => tratar({ acao: "responder", perguntaId: 111, texto: "Temos sim." });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET");
  return { tratar, responder, escritas, chamadas };
}

test("listar: só lê, liga a peça e não leva dado do comprador", async () => {
  const falso = cenario();
  const { corpo } = await falso.tratar({ acao: "listar" });

  assert.equal(corpo.perguntas.length, 1);
  assert.equal(corpo.perguntas[0].peca.nome, "Cabeçote");
  assert.equal(corpo.perguntas[0].titulo, "Teste - cabeçote");
  assert.doesNotMatch(JSON.stringify(corpo), /555|from/);
  assert.equal(falso.escritas().length, 0);
});

test("listar: pergunta estranha é contada e falha de leitura não vira lista vazia", async () => {
  const outra = cenario({ busca: [200, { total: 2, questions: [PERGUNTA, { ...PERGUNTA, seller_id: 2645916034 }] }] });
  assert.equal((await outra.tratar({ acao: "listar" })).corpo.ignoradas, 1);

  assert.equal((await cenario({ busca: [500, null] }).tratar({ acao: "listar" })).status, 502);
});

test("listar: respondidas vêm separadas, com a resposta", async () => {
  const respondida = { ...PERGUNTA, id: 222, status: "ANSWERED", answer: { text: "Temos sim.", date_created: "2026-12-04T11:00:00.000-04:00" } };
  const falso = cenario({ busca: [200, { total: 1, questions: [respondida] }] });
  const { corpo } = await falso.tratar({ acao: "listar", situacao: "respondidas" });

  assert.equal(corpo.perguntas[0].resposta, "Temos sim.");
  assert.equal(corpo.ignoradas, 0);
  assert.equal(falso.chamadas[0].consulta.get("status"), "ANSWERED");
  assert.equal(falso.chamadas[0].consulta.get("sort_types"), "DESC");
  assert.equal((await falso.tratar({ acao: "listar", situacao: "outra" })).status, 400);
  assert.equal(falso.escritas().length, 0);
});

test("responder: confere e envia uma vez", async () => {
  const falso = cenario();
  const { corpo } = await falso.responder();

  assert.equal(corpo.estado, "enviada");
  const enviadas = falso.escritas().map(({ caminho, metodo, corpo }) => ({ caminho, metodo, corpo }));
  assert.deepEqual(enviadas, [{ caminho: "/answers", metodo: "POST", corpo: { question_id: 111, text: "Temos sim." } }]);
});

test("responder: não envia se a conta ou a pergunta não conferem", async () => {
  const casos = [
    { dono: { id: 2645916034, tags: [] } },
    { pergunta: [200, { ...PERGUNTA, status: "ANSWERED" }] },
    { pergunta: [200, { ...PERGUNTA, seller_id: 2645916034 }] },
    { pergunta: [null] }
  ];
  for (const caso of casos) {
    const falso = cenario(caso);
    await falso.responder();
    assert.equal(falso.escritas().length, 0, JSON.stringify(caso));
  }
});

test("responder: recusa e falta de confirmação não são repetidas", async () => {
  for (const [envio, estado] of [[[400, { message: "texto não permitido" }], "recusada"], [[500, null], "sem_resposta"], [[null], "sem_resposta"]]) {
    const falso = cenario({ envio });
    assert.equal((await falso.responder()).corpo.estado, estado);
    assert.equal(falso.escritas().length, 1);
  }
});

test("respostas prontas: usam só o que a peça tem", () => {
  const contexto = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", "ml-perguntas-regras.js"), "utf8"), contexto);
  const { respostasProntas } = contexto.window.mlPerguntasRegras;
  const nomes = peca => Array.from(respostasProntas(peca), item => item.nome);

  assert.deepEqual(nomes(null), []);
  assert.deepEqual(nomes({ saldo: 0, condicao: "", compatibilidade: " " }), ["Sem estoque"]);
  assert.deepEqual(nomes({ saldo: 2, preco: 10, condicao: "usado", compatibilidade: "Onix" }), ["Disponibilidade", "Condição", "Compatibilidade"]);
});
