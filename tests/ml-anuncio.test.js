// Situação e descrição de anúncio publicado (supabase/functions/_shared/ml-anuncio.mjs), sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");
const { carregarScript } = require("./helpers/carregar-script");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-anuncio.mjs")));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const REGISTRO = { id: 3, estado: "publicado", item_id: "MLB999", enviado: { descricao: "Anúncio de teste." }, resposta: { anuncio: { id: "MLB999" } } };
const ITEM = { seller_id: 3683311088, status: "paused", sub_status: ["picture_download_pending"], pictures: [{ id: "a" }] };

function cenario({ registro = REGISTRO, item = [200, ITEM], descricao = [404, {}], envio = [201, {}], dono = { id: 3683311088, tags: ["test_user"] }, saldo = 1, depois = null, mudanca = [200, {}], automacao = [404, {}], historicoQuebrado = false, comPedido = 0 } = {}) {
  const historico = [];
  let atual = item[1];
  let descricaoAtual = descricao;
  const chamadas = [];
  const gravados = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerAnuncioAtivo() { return registro; },
    async atualizarAnuncio(id, mudanca) { gravados.push({ id, ...mudanca }); },
    async registrarHistorico(linhas, sobrepor) { if (historicoQuebrado) throw new Error("sem banco"); historico.push(...linhas.map(linha => ({ ...linha, sobrepor }))); },
    async lerPecaParaAnuncio() { return { saldo }; },
    async unidadesComPedido() { return comPedido; }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body) });
    let resposta;
    if (caminho === "/users/me") resposta = [200, dono];
    else if (caminho.startsWith("/pricing-automation/")) resposta = automacao;
    else if (caminho.endsWith("/description")) {
      resposta = opcoes.method === "GET" ? descricaoAtual : envio;
      // Descrição aceita passa a ser a lida em seguida.
      if (opcoes.method !== "GET" && [200, 201].includes(envio[0])) descricaoAtual = [200, JSON.parse(opcoes.body)];
    }
    else if (opcoes.method === "PUT") {
      resposta = mudanca;
      // O anúncio falso aplica o que foi aceito, para a releitura refletir a escrita.
      if (mudanca[0] === 200) atual = { ...atual, ...JSON.parse(opcoes.body) };
      // Como no Mercado Livre: quantidade 0 pausa por falta de estoque.
      if (mudanca[0] === 200 && JSON.parse(opcoes.body).available_quantity === 0) atual = { ...atual, status: "paused", sub_status: ["out_of_stock"] };
    } else resposta = depois && chamadas.some(chamada => chamada.metodo === "PUT") ? depois : [item[0], atual];
    if (resposta[0] === null) throw new Error("sem resposta");
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const consultar = async (acao, extra = {}) => (await carregar()).consultarAnuncio({ env: ENV, banco, buscar, pedido: { pecaId: 7, acao, ...extra } });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET");
  return { banco, buscar, chamadas, gravados, historico, escritas, consultar };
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

const ATIVO = { ...ITEM, status: "active", sub_status: [], available_quantity: 1 };
const PAUSADO = { ...ATIVO, status: "paused" };
const corpos = falso => falso.escritas().map(chamada => chamada.corpo);

test("pausar: um envio só com o status e a situação vem da releitura", async () => {
  const falso = cenario({ item: [200, ATIVO] });
  const { corpo } = await falso.consultar("pausar");

  assert.deepEqual(falso.escritas(), [{ caminho: "/items/MLB999", metodo: "PUT", corpo: { status: "paused" } }]);
  assert.equal(corpo.ok, true);
  assert.equal(corpo.situacao.status, "paused");
  assert.equal(falso.gravados[0].resposta.situacao.status, "paused");
});

test("pausar e reativar: não escreve se já está, se encerrado, sem estoque ou se a conta não confere", async () => {
  const casos = [
    ["pausar", { item: [200, PAUSADO] }],
    ["pausar", { item: [200, { ...ATIVO, status: "closed" }] }],
    ["pausar", { item: [200, ATIVO], dono: { id: 2645916034, tags: [] } }],
    ["pausar", { item: [200, { ...ATIVO, seller_id: 2645916034 }] }],
    ["reativar", { item: [200, ATIVO] }],
    ["reativar", { item: [200, PAUSADO], saldo: 0 }]
  ];

  for (const [acao, caso] of casos) {
    const falso = cenario(caso);
    await falso.consultar(acao);
    assert.equal(falso.escritas().length, 0, `${acao} ${JSON.stringify(caso)}`);
  }
});

test("reativar: ajusta antes a quantidade que passa do estoque ou está zerada", async () => {
  const casos = [
    [1, 1, [{ status: "active" }]],
    [3, 2, [{ available_quantity: 2 }, { status: "active" }]],
    [0, 2, [{ available_quantity: 2 }, { status: "active" }]]
  ];

  for (const [anunciada, saldo, esperado] of casos) {
    const falso = cenario({ item: [200, { ...PAUSADO, available_quantity: anunciada }], saldo });
    const { corpo } = await falso.consultar("reativar");

    assert.deepEqual(corpos(falso), esperado);
    assert.equal(corpo.aviso, "Anúncio reativado.");
  }
});

test("reativar: se o ajuste da quantidade falha, não reativa", async () => {
  const falso = cenario({ item: [200, { ...PAUSADO, available_quantity: 3 }], saldo: 2, mudanca: [400, { message: "não" }] });
  const { corpo } = await falso.consultar("reativar");

  assert.deepEqual(corpos(falso), [{ available_quantity: 2 }]);
  assert.equal(corpo.ok, false);
});

test("sincronizar: estoque zerado pausa; estoque menor reduz a quantidade", async () => {
  const zerado = cenario({ item: [200, ATIVO], saldo: 0 });
  const pausa = (await zerado.consultar("sincronizar")).corpo;
  assert.deepEqual(corpos(zerado), [{ available_quantity: 0 }]);
  assert.deepEqual([pausa.mudou, pausa.situacao.status, pausa.situacao.quantidade], [true, "paused", 0]);

  const menor = cenario({ item: [200, { ...ATIVO, available_quantity: 3 }], saldo: 2 });
  const ajuste = (await menor.consultar("sincronizar")).corpo;
  assert.deepEqual(corpos(menor), [{ available_quantity: 2 }]);
  assert.equal(ajuste.situacao.quantidade, 2);
  assert.equal(ajuste.aviso, "Quantidade do anúncio ajustada para 2.");
});

test("sincronizar: a quantidade do anúncio sobe até o estoque", async () => {
  for (const item of [ATIVO, PAUSADO]) {
    const falso = cenario({ item: [200, { ...item, sold_quantity: 0 }], saldo: 5 });
    const { corpo } = await falso.consultar("sincronizar");
    assert.deepEqual(corpos(falso), [{ available_quantity: 5 }]);
    assert.equal(corpo.situacao.quantidade, 5);
    assert.equal(corpo.situacao.status, item.status);
  }
});

test("sincronizar: com venda no Mercado Livre, só aumenta pelo clique em igualar", async () => {
  const vendido = { ...ATIVO, sold_quantity: 1 };
  const sozinho = cenario({ item: [200, vendido], saldo: 2 });
  const aviso = (await sozinho.consultar("sincronizar")).corpo;
  assert.equal(sozinho.escritas().length, 0);
  assert.equal(aviso.confirmarAumento, true);
  assert.equal(aviso.ok, false);

  const clique = cenario({ item: [200, vendido], saldo: 2 });
  const { corpo } = await clique.consultar("igualar");
  assert.deepEqual(corpos(clique), [{ available_quantity: 2 }]);
  assert.equal(corpo.ok, true);
});

test("sincronizar: reativa só o que parou por falta de estoque", async () => {
  const pelaPatio = { ...REGISTRO, resposta: { pausadoSemEstoque: true } };
  const peloPatio = cenario({ registro: pelaPatio, item: [200, { ...PAUSADO, sub_status: ["paused_by_seller"] }], saldo: 2 });
  const { corpo } = await peloPatio.consultar("sincronizar");
  assert.deepEqual(corpos(peloPatio), [{ available_quantity: 2 }, { status: "active" }]);
  assert.equal(corpo.aviso, "Quantidade do anúncio ajustada para 2. Anúncio reativado.");
  assert.equal(peloPatio.gravados[0].resposta.pausadoSemEstoque, false);

  const semEstoque = cenario({ item: [200, { ...PAUSADO, available_quantity: 0, sub_status: ["out_of_stock"] }], saldo: 1 });
  await semEstoque.consultar("sincronizar");
  assert.deepEqual(corpos(semEstoque), [{ available_quantity: 1 }, { status: "active" }]);

  // À mão ou por outro motivo continua pausado.
  for (const caso of [
    { item: [200, { ...PAUSADO, sub_status: ["paused_by_seller"] }] },
    { registro: pelaPatio, item: [200, { ...PAUSADO, sub_status: ["picture_download_pending"] }] }
  ]) {
    const falso = cenario(caso);
    await falso.consultar("sincronizar");
    assert.equal(falso.escritas().length, 0, JSON.stringify(caso));
  }
});

test("sincronizar: a pausa por estoque zerado fica marcada; pausar à mão desmarca", async () => {
  const zerado = cenario({ item: [200, ATIVO], saldo: 0 });
  await zerado.consultar("sincronizar");
  assert.equal(zerado.gravados[0].resposta.pausadoSemEstoque, true);

  const marcado = { ...REGISTRO, resposta: { pausadoSemEstoque: true } };
  for (const [acao, item, esperado] of [["situacao", PAUSADO, true], ["situacao", ATIVO, false], ["pausar", PAUSADO, false]]) {
    const falso = cenario({ registro: marcado, item: [200, item] });
    await falso.consultar(acao);
    assert.equal(falso.gravados[0].resposta.pausadoSemEstoque, esperado, `${acao} ${item.status}`);
  }
});

test("sincronizar: não escreve sem necessidade", async () => {
  const casos = [
    { item: [200, ATIVO], saldo: 1 },
    { item: [200, PAUSADO], saldo: 0 },
    { item: [200, { ...ATIVO, status: "closed" }], saldo: 0 },
    { item: [200, { ...ATIVO, status: "closed" }], saldo: 5 }
  ];

  for (const caso of casos) {
    const falso = cenario(caso);
    const { corpo } = await falso.consultar("sincronizar");
    assert.equal(falso.escritas().length, 0, JSON.stringify(caso));
    assert.equal(corpo.ok, true);
    assert.equal(corpo.mudou, false);
  }
});

test("sincronizar: dúvida ou falha nunca é dada como ajustada", async () => {
  const casos = [
    { item: [200, { ...ATIVO, status: "under_review" }], saldo: 0 },
    { item: [200, { ...ATIVO, available_quantity: undefined }], saldo: 1 },
    { item: [200, ATIVO], saldo: 0, mudanca: [500, null] },
    { item: [200, ATIVO], saldo: 0, mudanca: [null] },
    // Aceito pelo Mercado Livre, mas a releitura continua igual.
    { item: [200, { ...ATIVO, available_quantity: 3 }], saldo: 2, depois: [200, { ...ATIVO, available_quantity: 3 }] }
  ];

  for (const caso of casos) {
    const falso = cenario(caso);
    const { corpo } = await falso.consultar("sincronizar");
    assert.equal(corpo.ok, false, JSON.stringify(caso));
    assert.ok(corpo.aviso);
    assert.ok(falso.escritas().length <= 1);
  }
});

test("tela: o aviso só aparece quando mudou ou falhou, e falha oferece repetir", async () => {
  const casos = [
    { anuncio: null, escondido: true, chamadas: 0 },
    { anuncio: { estado: "sem_resposta" }, escondido: false, chamadas: 0, texto: /sem confirmação/ },
    { resposta: { ok: true, mudou: false }, escondido: true, chamadas: 1 },
    { resposta: { ok: true, mudou: true, aviso: "Anúncio pausado." }, escondido: false, chamadas: 1, texto: /Anúncio pausado/ },
    { resposta: { ok: false, aviso: "Recusado." }, escondido: false, chamadas: 1, texto: /data-sincronizar="7"/ },
    { erro: "Sem rede.", escondido: false, chamadas: 1, texto: /estoque antigo[\s\S]*data-sincronizar/ }
  ];

  for (const caso of casos) {
    const caixa = { hidden: true, innerHTML: "", addEventListener() {} };
    const tela = carregarScript("js/ml-sincronizar.js", { elementos: { avisoAnuncio: caixa } });
    let chamadas = 0;
    tela.supabaseService = {
      async listarAnunciosDaPeca() { return "anuncio" in caso ? (caso.anuncio ? [caso.anuncio] : []) : [{ estado: "publicado" }]; },
      async chamarFuncao() { chamadas += 1; if (caso.erro) throw new Error(caso.erro); return caso.resposta; }
    };
    tela.console = { error() {} };
    await tela.mlSincronizar.sincronizar(7);

    assert.equal(caixa.hidden, caso.escondido, JSON.stringify(caso));
    assert.equal(chamadas, caso.chamadas);
    if (caso.texto) assert.match(caixa.innerHTML, caso.texto);
  }
});

test("tela: a situação do anúncio considera o estoque da peça", () => {
  const { mlAnuncios } = carregarScript("js/ml-anuncios-comum.js");
  const anuncio = (status, quantidade) => ({ estado: "publicado", situacao: { status, quantidade } });
  const casos = [
    [anuncio("active", 1), 1, "Ativo", "ativos"],
    [anuncio("active", 2), 1, "Conferir quantidade", "conferir"],
    [anuncio("active", 1), 2, "Conferir quantidade", "conferir"],
    [anuncio("active", 1), 0, "Conferir quantidade", "conferir"],
    [anuncio("paused", 1), 0, "Pausado", "pausados"],
    [anuncio("closed", 0), 0, "Encerrado", "outros"],
    [{ estado: "sem_resposta" }, 1, "Sem confirmação", "conferir"],
    [{ estado: "publicado", situacao: null }, 1, "Sem leitura", "conferir"]
  ];
  for (const [item, saldo, texto, grupo] of casos) {
    const lido = mlAnuncios.classificar(item, saldo);
    assert.deepEqual([lido.texto, lido.grupo], [texto, grupo]);
  }
});

test("tela: reativar fica travado sem estoque e envio sem confirmação não oferece ação", () => {
  const { mlAnuncios } = carregarScript("js/ml-anuncios-comum.js");
  const pausado = { estado: "publicado", situacao: { status: "paused" } };
  assert.match(mlAnuncios.botoes(pausado, 7, 0), /data-acao="reativar"[^>]*disabled/);
  assert.doesNotMatch(mlAnuncios.botoes(pausado, 7, 1), /disabled/);
  assert.doesNotMatch(mlAnuncios.botoes(pausado, 7, 1), /data-acao="pausar"/);
  assert.doesNotMatch(mlAnuncios.botoes({ estado: "enviando" }, 7, 1), /data-acao/);
});

test("tela: reativar só chama o servidor depois da confirmação", async () => {
  const tela = carregarScript("js/ml-anuncios-comum.js");
  let chamadas = 0;
  tela.supabaseService = { async chamarFuncao() { chamadas += 1; return {}; } };
  tela.confirm = () => false;
  assert.equal(await tela.mlAnuncios.executar(7, "reativar"), null);
  assert.equal(chamadas, 0);
  tela.confirm = () => true;
  await tela.mlAnuncios.executar(7, "reativar");
  await tela.mlAnuncios.executar(7, "situacao");
  assert.equal(chamadas, 2);
});

test("tela: depois de uma entrada nova, ajusta o anúncio ao estoque e mostra os botões", async () => {
  const caixa = { hidden: true, innerHTML: "", addEventListener() {}, querySelector: () => null };
  const tela = carregarScript("js/ml-anuncios-comum.js", { elementos: { avisoAnuncio: caixa } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", "ml-sincronizar.js"), "utf8"), tela);
  let chamadas = 0;
  tela.supabaseService = {
    async listarAnunciosDaPeca() { return [{ peca_id: 7, estado: "publicado", situacao: { status: "paused", quantidade: 1 } }]; },
    async listarEntradasEstoque() { return []; },
    calcularSaldoPeca: () => ({ quantidadeDisponivel: 2 }),
    async chamarFuncao(nome, pedido) { chamadas += 1; assert.equal(pedido.acao, "sincronizar"); return { situacao: { status: "paused", quantidade: 1 }, aviso: "Recado do ajuste." }; }
  };
  await tela.mlSincronizar.atalhos(7);

  assert.equal(caixa.hidden, false);
  assert.match(caixa.innerHTML, /Pausado/);
  assert.match(caixa.innerHTML, /data-acao="reativar" data-peca="7">/);
  assert.match(caixa.innerHTML, /anuncio\.html\?pecaId=7/);
  assert.equal(chamadas, 1);
  assert.match(caixa.innerHTML, /data-acao="igualar" data-peca="7">/);
  assert.match(caixa.innerHTML, /Recado do ajuste/);
});

const EDITAVEL = { ...ATIVO, price: 500 };
const COM_TEXTO = [200, { plain_text: "Texto antigo" }];
const VISTO = { preco: 500, descricao: "Texto antigo" };

test("editar: envia só o que mudou, confere na releitura e grava o confirmado", async () => {
  const falso = cenario({ item: [200, EDITAVEL], descricao: COM_TEXTO, envio: [200, {}] });
  const { corpo } = await falso.consultar("editar", { preco: 450, descricao: "Texto novo", conferido: VISTO });

  assert.deepEqual(corpos(falso), [{ price: 450 }, { plain_text: "Texto novo" }]);
  assert.deepEqual(falso.escritas().map(chamada => chamada.metodo), ["PUT", "PUT"]);
  assert.equal(corpo.ok, true);
  assert.equal(corpo.precoAlterado, 450);
  assert.equal(corpo.textoDescricao, "Texto novo");
  assert.equal(corpo.situacao.preco, 450);
  assert.equal(falso.gravados[0].preco, 450);
  assert.equal(falso.gravados[0].enviado.descricao, "Texto novo");

  const soPreco = cenario({ item: [200, EDITAVEL], descricao: COM_TEXTO });
  await soPreco.consultar("editar", { preco: 450, descricao: "Texto antigo", conferido: VISTO });
  assert.deepEqual(corpos(soPreco), [{ price: 450 }]);
});

test("editar: nada sai se o pedido é inválido, o anúncio mudou, está encerrado ou a conta não confere", async () => {
  const casos = [
    [{ preco: 0 }, {}],
    [{ descricao: "  " }, {}],
    [{ descricao: "<b>negrito</b>" }, {}],
    [{}, {}],
    [{ preco: 450, conferido: { preco: 999 } }, {}],
    [{ descricao: "Texto novo", conferido: { descricao: "outra" } }, {}],
    [{ preco: 450, conferido: VISTO }, { item: [200, { ...EDITAVEL, status: "closed" }] }],
    [{ preco: 450, conferido: VISTO }, { dono: { id: 2645916034, tags: [] } }],
    [{ preco: 500, descricao: "Texto antigo", conferido: VISTO }, {}]
  ];

  for (const [pedido, caso] of casos) {
    const falso = cenario({ item: [200, EDITAVEL], descricao: COM_TEXTO, ...caso });
    await falso.consultar("editar", pedido);
    assert.equal(falso.escritas().length, 0, JSON.stringify(pedido));
  }
});

test("editar: preço recusado não grava e segura a descrição", async () => {
  const falso = cenario({ item: [200, EDITAVEL], descricao: COM_TEXTO, mudanca: [400, { message: "price not allowed" }] });
  const { corpo } = await falso.consultar("editar", { preco: 450, descricao: "Texto novo", conferido: VISTO });

  assert.equal(falso.escritas().length, 1);
  assert.equal(corpo.ok, false);
  assert.match(corpo.aviso, /price not allowed.*descrição não foi enviada/);
  assert.equal(falso.gravados[0].preco, undefined);
  assert.equal(falso.gravados[0].enviado, undefined);
});

test("automação de preço: é marcada, trava o preço e dúvida não vira certeza", async () => {
  const casos = [
    [[404, {}], "nao"],
    [[200, { status: "ACTIVE", min_price: 10, max_price: 20 }], "sim"],
    [[200, {}], "indefinida"],
    [[500, null], "indefinida"],
    [[null], "indefinida"]
  ];
  for (const [automacao, esperado] of casos) {
    const { corpo } = await cenario({ automacao }).consultar("situacao");
    assert.equal(corpo.situacao.automacao.tem, esperado, JSON.stringify(automacao));
  }

  const falso = cenario({ item: [200, EDITAVEL], descricao: COM_TEXTO, automacao: [200, { status: "ACTIVE" }] });
  const { status, corpo } = await falso.consultar("editar", { preco: EDITAVEL.price + 1, conferido: { preco: EDITAVEL.price } });
  assert.equal(status, 409);
  assert.match(corpo.erro, /automação de preço/);
  assert.equal(falso.escritas().length, 0);
});

const LIDA = { status: "active", detalhes: [], fotos: 1, fotosIds: ["a"], titulo: "Peça", quantidade: 1, preco: 100, descricao: "sim", textoDescricao: "Texto", automacao: { tem: "nao" }, lidaEm: "2026-12-04T10:00:00.000Z" };
const COM_LEITURA = { ...REGISTRO, resposta: { situacao: LIDA } };
const NO_ML = { ...ITEM, status: "active", sub_status: [], title: "Peça", price: 120, available_quantity: 1, last_updated: "2026-12-04T11:00:00.000Z" };

test("histórico: mudança de fora é gravada com a hora do Mercado Livre", async () => {
  const falso = cenario({ registro: COM_LEITURA, item: [200, NO_ML], descricao: [200, { plain_text: "Texto" }] });
  await falso.consultar("situacao");

  assert.equal(falso.historico.length, 1);
  const [linha] = falso.historico;
  assert.deepEqual([linha.campo, linha.antes, linha.depois, linha.origem], ["preco", "100", "120", "mercado_livre"]);
  assert.equal(linha.ocorrido_em, NO_ML.last_updated);
  assert.equal(linha.hora_do_ml, true);
  assert.equal(linha.visto_em, undefined);

  // O mesmo fato lido de novo tem a mesma chave.
  const outra = cenario({ registro: COM_LEITURA, item: [200, NO_ML], descricao: [200, { plain_text: "Texto" }] });
  await outra.consultar("situacao");
  assert.equal(outra.historico[0].chave, linha.chave);
});

test("histórico: ação do Pátio fica no nome de quem fez; recusa vira tentativa", async () => {
  const registro = { ...REGISTRO, resposta: { situacao: { ...LIDA, preco: 120 } } };
  const falso = cenario({ registro, item: [200, NO_ML], descricao: [200, { plain_text: "Texto" }] });
  await falso.consultar("pausar");
  assert.deepEqual(falso.historico.map(linha => [linha.campo, linha.origem, linha.sobrepor]), [["status", "patio", true]]);

  const recusado = cenario({ registro, item: [200, NO_ML], descricao: [200, { plain_text: "Texto" }], mudanca: [400, { message: "não" }] });
  await recusado.consultar("pausar");
  assert.deepEqual(recusado.historico.map(linha => linha.evento), ["tentativa"]);
});

test("histórico: dúvida não vira mudança e falha ao gravar mantém a leitura anterior", async () => {
  const duvida = cenario({ registro: COM_LEITURA, item: [200, { ...NO_ML, price: 100 }], descricao: [500, null], automacao: [500, null] });
  await duvida.consultar("situacao");
  assert.equal(duvida.historico.length, 0);

  const quebrado = cenario({ registro: COM_LEITURA, item: [200, NO_ML], historicoQuebrado: true });
  const { corpo } = await quebrado.consultar("situacao");
  assert.equal(corpo.historicoFalhou, true);
  assert.equal(quebrado.gravados[0].resposta, undefined);
});

test("aviso: só o do aplicativo e da conta é gravado; venda pede a baixa, sem comprador e sem alterar o anúncio", async () => {
  const modulo = await import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-notificacao.mjs")));
  const falso = cenario({ registro: COM_LEITURA, item: [200, NO_ML] });
  const avisos = [];
  const marcas = [];
  const registrados = [];
  Object.assign(falso.banco, {
    async guardarAviso(linha) { avisos.push(linha); return { id: 1, tentativas: 0, ...linha }; },
    async marcarAviso(id, mudanca) { marcas.push(mudanca); },
    async registrarPedido(dados) { registrados.push(dados); },
    async lerAnuncioPorItem(itemId) { return itemId === "MLB999" ? { id: 3, peca_id: 7, item_id: "MLB999" } : null; }
  });
  const pedido = { id: 55, status: "paid", date_closed: "2026-12-04T11:30:00.000Z", seller: { id: 3683311088 }, buyer: { nickname: "FULANO" }, order_items: [{ item: { id: "MLB999" }, quantity: 1, unit_price: 120 }] };
  const buscar = async (url, opcoes) => new URL(url).pathname === "/orders/55" ? { status: 200, json: async () => pedido } : falso.buscar(url, opcoes);
  const contexto = { env: ENV, banco: falso.banco, buscar };
  const corpo = { topic: "orders_v2", resource: "/orders/55", user_id: 3683311088, application_id: "app", sent: "2026-12-04T11:30:01.000Z" };

  assert.equal(await modulo.receberAviso({ ...contexto, corpo: { ...corpo, user_id: 1 } }), null);
  assert.equal(await modulo.receberAviso({ ...contexto, corpo: { ...corpo, resource: "http://outro" } }), null);
  assert.equal(avisos.length, 0);

  const aviso = await modulo.receberAviso({ ...contexto, corpo });
  assert.equal(await modulo.processarAviso(contexto, aviso), true);
  const venda = falso.historico.find(linha => linha.evento === "venda");
  assert.deepEqual([venda.pedido_id, venda.quantidade, venda.valor, venda.ocorrido_em], ["55", 1, 120, pedido.date_closed]);
  assert.doesNotMatch(JSON.stringify(falso.historico), /FULANO/);
  assert.equal(falso.escritas().length, 0);
  assert.ok(marcas.at(-1).processado_em);
  assert.deepEqual(registrados, [{ p_pedido_id: "55", p_item_id: "MLB999", p_anuncio_id: 3, p_peca_id: 7, p_quantidade: 1, p_valor_unitario: 120,
    p_status: "paid", p_criado_no_ml: null, p_data_venda: "2026-12-04" }]);

  // Duas linhas do mesmo anúncio no pedido viram uma baixa só; pedido ainda não pago não baixa.
  registrados.length = 0;
  pedido.order_items.push({ item: { id: "MLB999" }, quantity: 2, unit_price: 90 });
  await modulo.processarAviso(contexto, aviso);
  assert.deepEqual([registrados.length, registrados[0].p_quantidade, registrados[0].p_valor_unitario], [1, 3, 100]);
  registrados.length = 0;
  pedido.status = "payment_required";
  await modulo.processarAviso(contexto, aviso);
  assert.equal(registrados.length, 0);
});

test("aumento: venda já tratada no Pátio não trava mais a quantidade", async () => {
  const falso = cenario({ registro: COM_LEITURA, item: [200, { ...NO_ML, status: "active", sub_status: [], available_quantity: 1, sold_quantity: 2 }], saldo: 3, comPedido: 2 });
  const { corpo } = await falso.consultar("sincronizar");
  assert.equal(corpo.confirmarAumento, false);
  assert.deepEqual(falso.escritas().map(chamada => chamada.corpo), [{ available_quantity: 3 }]);
});

test("pedido: a decisão grava no banco e o mesmo clique iguala o anúncio", async () => {
  const { decidirPedido } = await import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-pedidos.mjs")));
  const falso = cenario({ registro: COM_LEITURA, item: [200, { ...NO_ML, status: "active", sub_status: [], available_quantity: 1, sold_quantity: 1 }], saldo: 2 });
  const decisoes = [];
  let recusa = null;
  falso.banco.decidirPedido = async dados => { decisoes.push(dados); return recusa; };
  const decidir = pedido => decidirPedido({ env: ENV, banco: falso.banco, buscar: falso.buscar, pedido, usuarioId: "u" });

  assert.equal((await decidir({ pecaId: 7, acao: "apagar", pedido: 1 })).status, 400);
  assert.equal(decisoes.length, 0);

  const feito = await decidir({ pecaId: 7, acao: "devolver", pedido: 4 });
  assert.deepEqual(decisoes[0], { p_id: 4, p_peca_id: 7, p_decisao: "devolver", p_usuario: "u" });
  assert.match(feito.corpo.aviso, /^Unidades devolvidas ao estoque\. /);
  assert.deepEqual(falso.escritas().map(chamada => chamada.corpo), [{ available_quantity: 2 }]);

  recusa = "Este pedido ja foi resolvido. Atualize a pagina.";
  const repetido = await decidir({ pecaId: 7, acao: "devolver", pedido: 4 });
  assert.deepEqual([repetido.status, repetido.corpo.erro], [409, recusa]);
  assert.equal(falso.escritas().length, 1);

  recusa = null;
  await decidir({ pecaId: 7, acao: "dispensar", pedido: 5 });
  assert.equal(falso.escritas().length, 1);
});

const importar = nome => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", nome)));

test("devolução a caminho: só reduz ou pausa, nunca aumenta nem reativa", async () => {
  const ativo = quantidade => [200, { ...NO_ML, status: "active", sub_status: [], available_quantity: quantidade, sold_quantity: 1 }];

  const reduz = cenario({ registro: COM_LEITURA, item: ativo(3), saldo: 2 });
  await reduz.consultar("segurar");
  assert.deepEqual(reduz.escritas().map(chamada => chamada.corpo), [{ available_quantity: 2 }]);

  const pausa = cenario({ registro: COM_LEITURA, item: ativo(1), saldo: 0 });
  await pausa.consultar("segurar");
  assert.deepEqual(pausa.escritas().map(chamada => chamada.corpo), [{ available_quantity: 0 }]);

  const sobe = cenario({ registro: COM_LEITURA, item: ativo(1), saldo: 5 });
  await sobe.consultar("segurar");
  assert.equal(sobe.escritas().length, 0);

  const parado = cenario({ registro: COM_LEITURA, item: [200, { ...NO_ML, status: "paused", sub_status: ["out_of_stock"], available_quantity: 0 }], saldo: 2 });
  await parado.consultar("segurar");
  assert.equal(parado.escritas().length, 0);
});

function avisos({ pedido, envio = [200, { status: "ready_to_ship" }], reclamacao, devolucao, esperando = false, item, saldo = 2 }) {
  const falso = cenario({ registro: COM_LEITURA, item: [200, item || { ...NO_ML, status: "active", sub_status: [], available_quantity: 3, sold_quantity: 1 }], saldo });
  const registrados = [];
  const devolucoes = [];
  let espera = esperando;
  Object.assign(falso.banco, {
    async guardarAviso(linha) { return { id: 1, tentativas: 0, ...linha }; },
    async marcarAviso() {},
    async registrarPedido(dados) { registrados.push(dados); },
    async registrarDevolucao(dados) { devolucoes.push(dados); espera = dados.p_aberta; },
    async temEstoqueADecidir() { return espera; },
    async lerPedidoPorEnvio(id) { return id === "900" ? "55" : null; },
    async lerAnuncioPorItem() { return { id: 3, peca_id: 7, item_id: "MLB999" }; }
  });
  const respostas = { "/orders/55": [200, pedido], "/shipments/900": envio, "/post-purchase/v1/claims/77": reclamacao, "/post-purchase/v2/claims/77/returns": devolucao };
  const buscar = async (url, opcoes) => {
    const resposta = respostas[new URL(url).pathname];
    const achada = typeof resposta === "function" ? resposta() : resposta;
    return achada ? { status: achada[0], json: async () => achada[1] } : falso.buscar(url, opcoes);
  };
  const esperas = [];
  const contexto = { env: ENV, banco: falso.banco, buscar, esperar: async ms => { esperas.push(ms); } };
  const enviar = async (modulo, topic, resource) => {
    const aviso = await modulo.receberAviso({ ...contexto, corpo: { topic, resource, user_id: 3683311088, application_id: "app" } });
    return aviso && modulo.processarAviso(contexto, aviso);
  };
  return { falso, registrados, devolucoes, esperas, enviar };
}

const PEDIDO = { id: 55, status: "cancelled", seller: { id: 3683311088 }, shipping: { id: 900 }, order_items: [{ item: { id: "MLB999" }, quantity: 1, unit_price: 100 }] };

test("envio: o pedido leva quando a peça saiu; sem leitura do envio o cancelamento espera e a venda não", async () => {
  const modulo = await importar("ml-notificacao.mjs");
  const enviado = avisos({ pedido: PEDIDO, envio: [200, { status: "shipped", status_history: { date_shipped: "2026-12-05T10:00:00Z" } }] });
  assert.equal(await enviado.enviar(modulo, "shipments", "/shipments/900"), true);
  const dados = enviado.registrados[0];
  assert.deepEqual([dados.p_envio_id, dados.p_envio_situacao, dados.p_enviado_em], ["900", "shipped", "2026-12-05T10:00:00Z"]);

  const alheio = avisos({ pedido: PEDIDO });
  assert.equal(await alheio.enviar(modulo, "shipments", "/shipments/111"), true);
  assert.equal(alheio.registrados.length, 0);

  const naoSaiu = avisos({ pedido: PEDIDO });
  await naoSaiu.enviar(modulo, "orders_v2", "/orders/55");
  assert.equal(naoSaiu.registrados[0].p_enviado_em, null);

  const cancelado = avisos({ pedido: PEDIDO, envio: [500, {}] });
  assert.equal(await cancelado.enviar(modulo, "orders_v2", "/orders/55"), false);
  assert.equal(cancelado.registrados.length, 0);

  const pago = avisos({ pedido: { ...PEDIDO, status: "paid" }, envio: [500, {}] });
  assert.equal(await pago.enviar(modulo, "orders_v2", "/orders/55"), true);
  assert.equal(pago.registrados.length, 1);
});

test("reclamação: com devolução o pedido espera e o anúncio é segurado; sem devolução nada acontece", async () => {
  const modulo = await importar("ml-notificacao.mjs");
  const reclamacao = [200, { resource: "order", resource_id: 55 }];
  const pago = { ...PEDIDO, status: "paid" };

  const aberta = avisos({ pedido: pago, reclamacao, devolucao: [200, { status: "opened" }] });
  assert.equal(await aberta.enviar(modulo, "post_purchase", "post-purchase/v1/claims/77"), true);
  assert.deepEqual(aberta.devolucoes, [{ p_pedido_id: "55", p_reclamacao_id: "77", p_devolucao_situacao: "opened", p_aberta: true, p_pedido_cancelado: false }]);
  assert.deepEqual(aberta.falso.escritas().map(chamada => chamada.corpo), [{ available_quantity: 2 }]);

  const desistida = avisos({ pedido: pago, reclamacao, devolucao: [200, { status: "cancelled" }] });
  await desistida.enviar(modulo, "post_purchase", "/post-purchase/v1/claims/77");
  assert.equal(desistida.devolucoes[0].p_aberta, false);
  assert.equal(desistida.falso.escritas().length, 0);

  const semDevolucao = avisos({ pedido: pago, reclamacao, devolucao: [404, {}] });
  assert.equal(await semDevolucao.enviar(modulo, "post_purchase", "/post-purchase/v1/claims/77"), true);
  assert.equal(semDevolucao.devolucoes.length + semDevolucao.registrados.length, 0);

  // O Mercado Livre repõe a quantidade no cancelamento: o aviso do anúncio segura de novo.
  const reposto = avisos({ pedido: pago, esperando: true });
  await reposto.enviar(modulo, "items", "/items/MLB999");
  assert.deepEqual(reposto.falso.escritas().map(chamada => chamada.corpo), [{ available_quantity: 2 }]);
});

test("listas de vendas: a venda desfeita volta como cancelada; as outras ganham a marca", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const contexto = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", "ml-pedidos-tela.js"), "utf8"), contexto);
  const { marcas, desfeitas } = contexto.window.mlPedidos.separarCanceladas([
    { situacao: "aguardando_devolucao", venda_id: 4 },
    { situacao: "devolvido", pedido_id: "9", peca_id: 7, venda: { data_venda: "2026-12-05", canal_venda: "Mercado Livre", quantidade_vendida: 1, valor_total: "1500.00" } },
    { situacao: "devolvido", venda: null }
  ]);
  assert.equal(marcas.get(4), "Aguardando devolução");
  assert.deepEqual([desfeitas.length, desfeitas[0].valorTotal, desfeitas[0].pedidoId], [1, 1500, "9"]);
});


test("entrada manual: avisa as pendências do pedido e só salva se a pessoa confirmar", async () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  let pendentes = [];
  const perguntas = [];
  const contexto = {
    console: { error() {} },
    window: {
      supabaseService: { listarPedidosPendentes: async () => { if (!pendentes) throw new Error("sem rede"); return pendentes; } },
      confirm: texto => { perguntas.push(texto); return false; }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", "ml-pedidos-tela.js"), "utf8"), contexto);
  const { confirmarEntradaManual } = contexto.window.mlPedidos;

  assert.equal(await confirmarEntradaManual(7), true);
  assert.equal(perguntas.length, 0);

  pendentes = [{ pedido_id: "11", quantidade: 1, situacao: "aguardando_devolucao" }, { pedido_id: "12", quantidade: 2, situacao: "sem_estoque" }];
  assert.equal(await confirmarEntradaManual(7), false);
  assert.match(perguntas[0], /Pedido 11 \(1 un\.\): aguardando a devolução/);
  assert.match(perguntas[0], /contar duas vezes/);
  assert.match(perguntas[0], /registre essa venda/);

  pendentes = null;
  assert.equal(await confirmarEntradaManual(7), false);
  assert.match(perguntas[1], /Não foi possível conferir/);
});

test("leitura recusada por excesso (429): tenta de novo antes de deixar para a rotina", async () => {
  const modulo = await importar("ml-notificacao.mjs");
  const reclamacao = [200, { resource: "order", resource_id: 55 }];
  const pago = { ...PEDIDO, status: "paid" };
  let recusas = 1;
  const passa = avisos({ pedido: pago, reclamacao, devolucao: () => recusas-- > 0 ? [429, {}] : [404, {}] });
  assert.equal(await passa.enviar(modulo, "post_purchase", "/post-purchase/v1/claims/77"), true);
  assert.deepEqual(passa.esperas, [1500]);

  const insiste = avisos({ pedido: pago, reclamacao, devolucao: [429, {}] });
  assert.equal(await insiste.enviar(modulo, "post_purchase", "/post-purchase/v1/claims/77"), false);
  assert.deepEqual(insiste.esperas, [1500, 4000]);
});

test("estoque zerado: se o Mercado Livre recusa a quantidade 0, só pausa; pausa à mão não é tocada", async () => {
  const recusaZero = opcoes => {
    const falso = cenario(opcoes);
    const original = falso.buscar;
    falso.buscar = async (url, pedido) => {
      if (pedido.method === "PUT" && JSON.parse(pedido.body).available_quantity === 0) {
        falso.chamadas.push({ caminho: new URL(url).pathname, metodo: "PUT", corpo: JSON.parse(pedido.body) });
        return { status: 400, json: async () => ({ message: "invalid quantity" }) };
      }
      return original(url, pedido);
    };
    falso.sincronizar = async () => (await carregar()).consultarAnuncio({ env: ENV, banco: falso.banco, buscar: falso.buscar, pedido: { pecaId: 7, acao: "sincronizar" } });
    return falso;
  };

  const ativo = recusaZero({ item: [200, ATIVO], saldo: 0 });
  const pausa = (await ativo.sincronizar()).corpo;
  assert.deepEqual(corpos(ativo), [{ available_quantity: 0 }, { status: "paused" }]);
  assert.deepEqual([pausa.ok, pausa.situacao.status], [true, "paused"]);
  assert.equal(ativo.gravados[0].resposta.pausadoSemEstoque, true);

  const marcado = { ...REGISTRO, resposta: { pausadoSemEstoque: true } };
  const doPatio = recusaZero({ registro: marcado, item: [200, { ...PAUSADO, sub_status: ["paused_by_seller"] }], saldo: 0 });
  const quieto = (await doPatio.sincronizar()).corpo;
  assert.deepEqual([corpos(doPatio).length, quieto.ok], [1, true]);

  const aMao = cenario({ item: [200, { ...PAUSADO, sub_status: ["paused_by_seller"] }], saldo: 0 });
  await aMao.consultar("sincronizar");
  assert.equal(aMao.escritas().length, 0);

  const { mlCamposAnuncio } = carregarScript("js/ml-campos-anuncio.js");
  const noAnuncio = (status, quantidade) => mlCamposAnuncio.texto("noanuncio", { situacao: { status, quantidade } });
  assert.deepEqual([noAnuncio("paused", 1), noAnuncio("paused", 0), noAnuncio("active", 2)], ["0 à venda (pausado)", "0", "2"]);
});

// Dois anúncios da mesma peça, cada um com a própria situação no Mercado Livre.
function doisAnuncios({ saldo, quantidade = 3, status = "active" }) {
  const item = () => [200, { ...NO_ML, status, sub_status: [], available_quantity: quantidade, sold_quantity: 0 }];
  const primeiro = cenario({ registro: COM_LEITURA, item: item(), saldo });
  const segundo = cenario({ registro: { ...COM_LEITURA, id: 4, item_id: "MLB111" }, item: item(), saldo });
  const registros = [{ ...COM_LEITURA, estado: "publicado", item_id: "MLB999" }, { ...COM_LEITURA, id: 4, estado: "publicado", item_id: "MLB111" }];
  Object.assign(primeiro.banco, {
    async lerAnunciosDaPeca() { return registros; },
    async lerAnuncioAtivo(pecaId, itemId) { return registros.find(linha => linha.item_id === itemId) ?? null; }
  });
  const buscar = (url, opcoes) => (url.includes("MLB111") ? segundo : primeiro).buscar(url, opcoes);
  return { primeiro, segundo, banco: primeiro.banco, buscar };
}

test("vários anúncios: o estoque vale para todos; escolhendo um, só ele muda", async () => {
  const { consultarAnuncio } = await importar("ml-anuncio.mjs");
  const todos = doisAnuncios({ saldo: 2 });
  const pedir = pedido => consultarAnuncio({ env: ENV, banco: todos.banco, buscar: todos.buscar, pedido: { pecaId: 7, ...pedido } });

  const { corpo } = await pedir({ acao: "sincronizar" });
  assert.deepEqual(corpo.porAnuncio.map(linha => linha.itemId), ["MLB999", "MLB111"]);
  for (const falso of [todos.primeiro, todos.segundo]) assert.deepEqual(falso.escritas().map(chamada => chamada.corpo), [{ available_quantity: 2 }]);
  assert.match(corpo.aviso, /MLB999: .*MLB111: /);

  await pedir({ acao: "pausar", itemId: "MLB111" });
  assert.equal(todos.primeiro.escritas().length, 1);
  assert.equal(todos.segundo.escritas().length, 2);

  // Sem dizer qual, uma ação que não é de estoque não escolhe sozinha.
  assert.equal((await pedir({ acao: "pausar" })).status, 409);
});

test("vários anúncios: depois da venda em um, os outros só reduzem ou pausam", async () => {
  const modulo = await importar("ml-notificacao.mjs");
  for (const [saldo, quantidade, escritas] of [[2, 3, [{ available_quantity: 2 }]], [0, 1, [{ available_quantity: 0 }]], [5, 1, []]]) {
    const todos = doisAnuncios({ saldo, quantidade });
    Object.assign(todos.banco, {
      async guardarAviso(linha) { return { id: 1, tentativas: 0, ...linha }; },
      async marcarAviso() {},
      async registrarPedido() {},
      async lerAnuncioPorItem(itemId) { return itemId === "MLB999" ? { id: 3, peca_id: 7, item_id: "MLB999" } : null; }
    });
    const pedido = { id: 55, status: "paid", seller: { id: 3683311088 }, order_items: [{ item: { id: "MLB999" }, quantity: 1, unit_price: 120 }] };
    const buscar = async (url, opcoes) => new URL(url).pathname === "/orders/55" ? { status: 200, json: async () => pedido } : todos.buscar(url, opcoes);
    const contexto = { env: ENV, banco: todos.banco, buscar };
    const aviso = await modulo.receberAviso({ ...contexto, corpo: { topic: "orders_v2", resource: "/orders/55", user_id: 3683311088, application_id: "app" } });

    assert.equal(await modulo.processarAviso(contexto, aviso), true);
    assert.equal(todos.primeiro.escritas().length, 0, "o anúncio vendido só é lido");
    assert.deepEqual(todos.segundo.escritas().map(chamada => chamada.corpo), escritas, `saldo ${saldo}`);
  }
});
