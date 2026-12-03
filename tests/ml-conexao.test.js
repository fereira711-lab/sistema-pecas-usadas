// Conexão com o Mercado Livre (supabase/functions/_shared/ml-regras.mjs), com banco e rede falsos.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-regras.mjs")));

const AGORA = Date.parse("2026-12-03T12:00:00Z");
const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app-exemplo", ML_CLIENT_SECRET: "segredo-exemplo" };
const ORIGEM = "https://patio-pecas.netlify.app";
const HORA = 60 * 60 * 1000;

function bancoFalso(conexao = null) {
  const dados = { estados: new Map(), conexao };
  return {
    dados,
    async limparEstadosVencidos() {},
    async salvarEstado(registro) { dados.estados.set(registro.estado, registro); },
    async consumirEstado(estado) {
      const registro = dados.estados.get(estado) ?? null;
      dados.estados.delete(estado);
      return registro;
    },
    async lerConexao() { return dados.conexao && { ...dados.conexao }; },
    async salvarConexao(registro) { dados.conexao = { ...registro }; },
    async reservarRenovacao(refresh, agora, ate) {
      const atual = dados.conexao;
      if (!atual || atual.refresh_token !== refresh) return false;
      if (atual.renovando_ate && atual.renovando_ate >= agora) return false;
      atual.renovando_ate = ate;
      return true;
    },
    async atualizarConexao(mudanca, refresh) {
      if (dados.conexao?.refresh_token === refresh) Object.assign(dados.conexao, mudanca);
    }
  };
}

function redeFalsa({ token = { status: 200 }, conta = {} } = {}) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    if (url.endsWith("/oauth/token")) {
      if (token.status === null) throw new Error("sem resposta");
      const corpo = token.status === 200
        ? { access_token: "acesso-novo", refresh_token: "renovacao-nova", expires_in: 21600 }
        : { error: "invalid_grant" };
      return { status: token.status, json: async () => corpo };
    }
    return { status: 200, json: async () => ({ id: 3683311088, site_id: "MLB", nickname: "TESTE", tags: ["test_user"], ...conta }) };
  };
  return { buscar, chamadas };
}

function conexaoSalva(extra = {}) {
  return {
    ml_user_id: "3683311088", apelido: "TESTE", site_id: "MLB", conta_teste: true,
    access_token: "acesso-velho", refresh_token: "renovacao-velha",
    expira_em: new Date(AGORA + 5 * 60 * 1000).toISOString(),
    situacao: "conectada", motivo: null, renovando_ate: null, ...extra
  };
}

async function iniciar(regras, banco) {
  const resultado = await regras.iniciarConexao({ env: ENV, banco, usuarioId: "u1", origem: ORIGEM, agora: AGORA, novoEstado: () => "estado-1" });
  assert.equal(resultado.status, 200);
  return resultado;
}

const retorno = (regras, banco, rede, consulta, agora = AGORA) =>
  regras.tratarRetorno({ env: ENV, banco, buscar: rede.buscar, parametros: new URLSearchParams(consulta), agora });

test("ml: conectar devolve o endereço do Mercado Livre sem o segredo", async () => {
  const regras = await carregar();
  const { corpo } = await iniciar(regras, bancoFalso());
  const url = new URL(corpo.url);

  assert.equal(url.origin, "https://auth.mercadolivre.com.br");
  assert.equal(url.searchParams.get("state"), "estado-1");
  assert.equal(url.searchParams.get("redirect_uri"), "https://projeto.exemplo/functions/v1/ml-retorno");
  assert.ok(!corpo.url.includes("segredo-exemplo"));
});

test("ml: conectar recusa outro site e aplicativo não cadastrado", async () => {
  const regras = await carregar();
  const banco = bancoFalso();

  const outro = await regras.iniciarConexao({ env: ENV, banco, usuarioId: "u1", origem: "https://outro.exemplo" });
  const semApp = await regras.iniciarConexao({ env: { SUPABASE_URL: ENV.SUPABASE_URL }, banco, usuarioId: "u1", origem: ORIGEM });

  assert.equal(outro.status, 403);
  assert.equal(semApp.status, 409);
  assert.equal(banco.dados.estados.size, 0);
});

test("ml: a conta de teste é gravada e o state só vale uma vez", async () => {
  const regras = await carregar();
  const banco = bancoFalso();
  const rede = redeFalsa();
  await iniciar(regras, banco);

  const primeiro = await retorno(regras, banco, rede, "state=estado-1&code=abc");
  const segundo = await retorno(regras, banco, rede, "state=estado-1&code=abc");

  assert.equal(primeiro.destino, `${ORIGEM}/paginas/mercado-livre.html?ml=conectada`);
  assert.equal(banco.dados.conexao.refresh_token, "renovacao-nova");
  assert.equal(segundo.status, 400);
  assert.equal(rede.chamadas.length, 2);
});

test("ml: qualquer outra conta é recusada e nada é gravado", async () => {
  const regras = await carregar();
  const recusadas = [{ id: 2645916034 }, { tags: [] }, { site_id: "MLA" }];

  for (const conta of recusadas) {
    const banco = bancoFalso();
    await iniciar(regras, banco);
    const resultado = await retorno(regras, banco, redeFalsa({ conta }), "state=estado-1&code=abc");

    assert.ok(resultado.destino.endsWith("?ml=conta_recusada"), JSON.stringify(conta));
    assert.equal(banco.dados.conexao, null);
  }
});

test("ml: state desconhecido ou expirado não chama o Mercado Livre", async () => {
  const regras = await carregar();
  const banco = bancoFalso();
  const rede = redeFalsa();
  await iniciar(regras, banco);

  const expirado = await retorno(regras, banco, rede, "state=estado-1&code=abc", AGORA + HORA);
  const inventado = await retorno(regras, banco, rede, "state=inventado&code=abc");

  assert.equal(expirado.status, 400);
  assert.equal(inventado.status, 400);
  assert.equal(rede.chamadas.length, 0);
});

test("ml: autorização cancelada ou recusada não grava nada", async () => {
  const regras = await carregar();

  for (const [consulta, rede, esperado] of [
    ["state=estado-1&error=access_denied", redeFalsa(), "cancelada"],
    ["state=estado-1&code=abc", redeFalsa({ token: { status: 400 } }), "falhou"]
  ]) {
    const banco = bancoFalso();
    await iniciar(regras, banco);
    const resultado = await retorno(regras, banco, rede, consulta);

    assert.ok(resultado.destino.endsWith(`?ml=${esperado}`));
    assert.equal(banco.dados.conexao, null);
  }
});

test("ml: a situação nunca devolve token nem o segredo", async () => {
  const regras = await carregar();
  const banco = bancoFalso(conexaoSalva({ expira_em: new Date(AGORA + 5 * HORA).toISOString() }));
  const rede = redeFalsa();

  const situacao = await regras.consultarSituacao({ env: ENV, banco, buscar: rede.buscar, agora: AGORA });
  const texto = JSON.stringify(situacao);

  assert.equal(situacao.situacao, "conectada");
  assert.ok(!/acesso-velho|renovacao-velha|segredo-exemplo/.test(texto));
  assert.equal(rede.chamadas.length, 0);
});

test("ml: token perto de vencer é renovado uma vez, mesmo com duas consultas juntas", async () => {
  const regras = await carregar();
  const banco = bancoFalso(conexaoSalva());
  const rede = redeFalsa();
  const consultar = () => regras.consultarSituacao({ env: ENV, banco, buscar: rede.buscar, agora: AGORA });

  await Promise.all([consultar(), consultar()]);

  assert.equal(rede.chamadas.length, 1);
  assert.equal(banco.dados.conexao.refresh_token, "renovacao-nova");
  assert.equal(banco.dados.conexao.renovando_ate, null);
});

test("ml: renovação recusada ou sem resposta pede login e apaga os tokens", async () => {
  const regras = await carregar();

  for (const status of [400, null]) {
    const banco = bancoFalso(conexaoSalva());
    const situacao = await regras.consultarSituacao({ env: ENV, banco, buscar: redeFalsa({ token: { status } }).buscar, agora: AGORA });

    assert.equal(situacao.situacao, "login_necessario", String(status));
    assert.equal(banco.dados.conexao.refresh_token, null);
    assert.equal(banco.dados.conexao.access_token, null);
  }
});

test("ml: Mercado Livre fora do ar mantém a conexão", async () => {
  const regras = await carregar();
  const banco = bancoFalso(conexaoSalva());

  const situacao = await regras.consultarSituacao({ env: ENV, banco, buscar: redeFalsa({ token: { status: 503 } }).buscar, agora: AGORA });

  assert.equal(situacao.situacao, "conectada");
  assert.equal(banco.dados.conexao.refresh_token, "renovacao-velha");
});

test("ml: conta que não é a de teste nunca é renovada sozinha", async () => {
  const regras = await carregar();
  const banco = bancoFalso(conexaoSalva({ ml_user_id: "2645916034" }));
  const rede = redeFalsa();

  await regras.consultarSituacao({ env: ENV, banco, buscar: rede.buscar, agora: AGORA });

  assert.equal(rede.chamadas.length, 0);
});
