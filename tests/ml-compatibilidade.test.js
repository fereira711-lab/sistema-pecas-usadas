// Envio de veículos compatíveis (supabase/functions/_shared/ml-compatibilidade.mjs), sem rede e sem banco.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { carregarScript } = require("./helpers/carregar-script");

const carregar = () => import(pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "_shared", "ml-compatibilidade.mjs")));

const ENV = { SUPABASE_URL: "https://projeto.exemplo", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "segredo" };
const VEICULO = { marca: { id: "1" }, modelo: { id: "2" }, ano: { id: "3" }, versao: { id: "4" }, motor: null };
const ITEM = { seller_id: 3683311088, user_product_id: "MLBU77", category_id: "MLB47127", domain_id: "MLB-VEHICLE_CYLINDER_HEADS", tags: ["incomplete_compatibilities"] };

const area = (value_id, value_name, opposite_values = []) => ({ value_id, value_name, opposite_values });
const POSICOES = { attributes_values: [{ attribute_id: "POSITION", values: [area("10", "Dianteira", ["11"]), area("11", "Traseira", ["10"]), area("20", "Esquerda")] }] };

function cenario({ envio = [201, { created_compatibilities_count: 5 }], veiculos = null, lista = [VEICULO], origem = null, noAnuncio = () => [{ total: 4 }, {}], reserva = true, dono = { id: 3683311088, tags: ["test_user"] } } = {}) {
  const chamadas = [];
  const gravados = [];
  const banco = {
    async lerConexao() { return { ml_user_id: "3683311088", situacao: "conectada", access_token: "acesso", expira_em: null }; },
    async lerEnvioDeVeiculos() { return { id: 3, estado: "publicado", item_id: "MLB999", resposta: { anuncio: {}, posicoes: { dominio: "MLB-VEHICLE_CYLINDER_HEADS", status: 200, corpo: POSICOES } }, veiculos }; },
    async lerVeiculosDaPeca() { return { veiculos: lista, observacaoVeiculos: "motor 1.4" }; },
    async reservarEnvioDeVeiculos(id, registro) { gravados.push(["reserva", registro]); return reserva; },
    async atualizarAnuncio(id, mudanca) { gravados.push(["grava", mudanca]); }
  };
  const buscar = async (url, opcoes) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ caminho, metodo: opcoes.method, corpo: opcoes.body && JSON.parse(opcoes.body) });
    let resposta = [200, caminho === "/items/MLB111" ? { ...ITEM, ...origem } : ITEM];
    if (caminho === "/users/me") resposta = [200, dono];
    else if (caminho.startsWith("/user-products/")) resposta = opcoes.method === "GET" ? [200, { products: noAnuncio() }] : typeof envio === "function" ? envio() : envio;
    else if (caminho.startsWith("/catalog_compatibilities/")) resposta = [200, POSICOES];
    if (resposta[0] === null) throw new Error("sem resposta");
    return { status: resposta[0], json: async () => resposta[1] };
  };
  const pedir = async (acao, conferido, posicoes, extra) => (await carregar()).tratarCompatibilidade({ env: ENV, banco, buscar, pedido: { pecaId: 7, acao, conferido, posicoes, ...extra } });
  const escritas = () => chamadas.filter(chamada => chamada.metodo !== "GET");
  return { chamadas, gravados, escritas, pedir };
}

test("compatibilidade: conferir só lê, conta o que está no anúncio e guarda as opções de posição", async () => {
  const falso = cenario();
  const { corpo } = await falso.pedir("conferir");

  assert.equal(falso.escritas().length, 0);
  assert.equal(corpo.pendentes, 1);
  assert.deepEqual(corpo.anuncio, { total: 5, incompleto: true, sugestoes: false });
  assert.equal(falso.gravados[0][1].resposta.posicoes.dominio, "MLB-VEHICLE_CYLINDER_HEADS");
});

test("compatibilidade: grava antes de enviar, manda o corpo exato e marca o que foi", async () => {
  const falso = cenario();
  const { corpo } = await falso.pedir("enviar", 1);

  assert.equal(corpo.envio, "criado");
  assert.equal(corpo.criados, 5);
  assert.equal(falso.gravados[0][0], "reserva");
  assert.deepEqual(falso.escritas(), [{
    caminho: "/user-products/MLBU77/compatibilities", metodo: "POST",
    corpo: { domain_id: "MLB-CARS_AND_VANS", category_id: "MLB47127", products_families: [{ domain_id: "MLB-CARS_AND_VANS", attributes: [{ id: "BRAND", value_id: "1" }, { id: "MODEL", value_id: "2" }, { id: "VEHICLE_YEAR", value_id: "3" }, { id: "SHORT_VERSION", value_id: "4" }], note: "motor 1.4" }] }
  }]);
  assert.deepEqual(falso.gravados[1][1].veiculos.enviados, ["1-2-3-4-"]);
});

test("compatibilidade: recusa libera, falta de resposta trava e nada é marcado como enviado", async () => {
  for (const [envio, estado] of [[[400, { message: "inválido" }], "recusado"], [[500, null], "sem_resposta"], [[null, null], "sem_resposta"]]) {
    const falso = cenario({ envio });
    const { corpo } = await falso.pedir("enviar", 1);
    assert.equal(corpo.envio, estado);
    assert.deepEqual(falso.gravados.at(-1)[1].veiculos.enviados, []);
    assert.equal(falso.escritas().length, 1);
  }
});

const muitos = total => Array.from({ length: total }, (_, i) => ({ ...VEICULO, ano: { id: String(100 + i) } }));

test("compatibilidade: manda em lotes de 10 e grava o que já foi antes do lote seguinte", async () => {
  const falso = cenario({ lista: muitos(24) });
  const { corpo } = await falso.pedir("enviar", 24);

  assert.deepEqual(falso.escritas().map(chamada => chamada.corpo.products_families.length), [10, 10, 4]);
  assert.equal(falso.gravados[1][1].veiculos.enviados.length, 10);
  assert.deepEqual([corpo.envio, corpo.criados, corpo.enviados, corpo.pendentes], ["criado", 15, 24, 0]);
});

test("compatibilidade: recusa no segundo lote para o envio e mantém o primeiro", async () => {
  const respostas = [[201, { created_compatibilities_count: 5 }], [400, { details: ["motivo do Mercado Livre"] }]];
  const falso = cenario({ lista: muitos(24), envio: () => respostas.shift() });
  const { corpo } = await falso.pedir("enviar", 24);

  assert.equal(falso.escritas().length, 2);
  assert.deepEqual([corpo.envio, corpo.enviadosAgora, corpo.pendentes], ["recusado", 10, 14]);
  assert.deepEqual(corpo.erros, ["motivo do Mercado Livre"]);
  assert.equal(falso.gravados.at(-1)[1].veiculos.enviados.length, 10);
});

test("compatibilidade: posição vai em cada item, com os nomes oficiais", async () => {
  const falso = cenario();
  const { corpo } = await falso.pedir("enviar", 1, [["10", "20"]]);

  assert.equal(corpo.envio, "criado");
  assert.deepEqual(falso.escritas()[0].corpo.products_families[0].restrictions, [{
    attribute_id: "POSITION", attribute_values: [{ values: [{ value_id: "10", value_name: "Dianteira" }, { value_id: "20", value_name: "Esquerda" }] }]
  }]);
});

test("compatibilidade: posição inventada, oposta ou repetida não é enviada", async () => {
  for (const posicoes of [[["99"]], [["10", "11"]], [["20"], ["20"]], [[]], "10"]) {
    const falso = cenario();
    const { status } = await falso.pedir("enviar", 1, posicoes);
    assert.equal(status, 400);
    assert.equal(falso.escritas().length, 0);
  }
});

const compativel = (id, extra) => ({ catalog_product_id: id, catalog_product_name: `Carro ${id}`, source: "SELLER", ...extra });
const posicao = (...nomes) => [{ attribute_id: "POSITION", attribute_values: [{ values: nomes.map(value_name => ({ value_name })) }] }];

test("compatibilidade: conferir lista o que está no anúncio, com posição, observação e o que dá para mudar", async () => {
  const falso = cenario({ noAnuncio: () => [compativel("MLB1", { note: "motor 1.4", restrictions: posicao("Dianteira", "Esquerda") }), compativel("MLB2", { source: "CATALOGO" })] });
  const { corpo } = await falso.pedir("conferir");

  assert.deepEqual(corpo.lista, [
    { id: "MLB1", nome: "Carro MLB1", nota: "motor 1.4", posicoes: ["Dianteira Esquerda"], editavel: true },
    { id: "MLB2", nome: "Carro MLB2", nota: "", posicoes: [], editavel: false }
  ]);
});

test("compatibilidade: alterar a posição mantém a observação e confere na leitura", async () => {
  let atual = compativel("MLB1", { note: "motor 1.4" });
  const falso = cenario({ noAnuncio: () => [atual], envio: () => { atual = { ...atual, restrictions: posicao("Esquerda", "Dianteira") }; return [200, {}]; } });
  const { corpo } = await falso.pedir("alterar", undefined, [["10", "20"]], { ids: ["MLB1"] });

  assert.deepEqual([corpo.alteracao, corpo.confirmado], ["aceita", true]);
  assert.equal(falso.escritas()[0].metodo, "PUT");
  assert.equal(falso.escritas()[0].corpo.update.products[0].note, "motor 1.4");
});

test("compatibilidade: remover manda só os marcados e avisa quando a leitura não mostra a mudança", async () => {
  const falso = cenario({ noAnuncio: () => [compativel("MLB1"), compativel("MLB2")], envio: [200, {}] });
  const { corpo } = await falso.pedir("remover", undefined, undefined, { ids: ["MLB2"] });

  assert.deepEqual(falso.escritas()[0].corpo.delete, { products: [{ id: "MLB2" }] });
  assert.deepEqual([corpo.alteracao, corpo.confirmado], ["aceita", false]);
});

test("compatibilidade: não muda veículo do catálogo, que não está no anúncio ou sem marcar", async () => {
  for (const ids of [["MLB2"], ["MLB9"], [], undefined]) {
    const falso = cenario({ noAnuncio: () => [compativel("MLB1"), compativel("MLB2", { source: "CATALOGO" })] });
    const { status } = await falso.pedir("remover", undefined, undefined, { ids });
    assert.ok(status === 400 || status === 409);
    assert.equal(falso.escritas().length, 0);
  }
});

test("compatibilidade: busca nos veículos do anúncio ignora acento e ordem das palavras", () => {
  const { filtrar } = carregarScript("js/ml-no-anuncio.js").mlNoAnuncio;
  const itens = [{ nome: "Gm Onix 2026", posicoes: ["Intermédio"], nota: "" }, { nome: "Prisma 2018", posicoes: [], nota: "" }];
  assert.equal(filtrar(itens, "intermedio onix").length, 1);
});

test("compatibilidade: ver o anúncio de origem só lê e conta o que dá para copiar", async () => {
  const falso = cenario({ noAnuncio: () => [compativel("MLB1"), compativel("MLB2", { source: "CATALOGO" })], origem: { user_product_id: "MLBU88", title: "Outro anúncio" } });
  const { corpo } = await falso.pedir("origem", undefined, undefined, { anuncio: "mlb-111" });

  assert.deepEqual(corpo, { anuncio: "MLB111", titulo: "Outro anúncio", copiaveis: 1, doCatalogo: 1 });
  assert.equal(falso.escritas().length, 0);
});

test("compatibilidade: copiar envia o corpo documentado e informa quantos apareceram", async () => {
  let atual = [compativel("MLB1")];
  const falso = cenario({ noAnuncio: () => atual, origem: { user_product_id: "MLBU88" }, envio: () => { atual = [...atual, compativel("MLB3")]; return [201, {}]; } });
  const { corpo } = await falso.pedir("copiar", 1, undefined, { anuncio: "MLB111", detalhes: true });

  assert.deepEqual([corpo.copia, corpo.novos], ["aceita", 1]);
  assert.deepEqual(falso.escritas(), [{
    caminho: "/user-products/MLBU77/compatibilities/copy-paste", metodo: "POST",
    corpo: { domain_id: "MLB-CARS_AND_VANS", category_id: "MLB47127", user_product_id: "MLBU88", extended_information: true }
  }]);
});

test("compatibilidade: não copia do próprio anúncio, de outra conta ou com código inválido", async () => {
  for (const [origem, anuncio] of [[{ user_product_id: "MLBU88" }, "MLB999"], [{ seller_id: 1, user_product_id: "MLBU88" }, "MLB111"], [{ user_product_id: "MLBU77" }, "MLB111"], [{}, "abc"]]) {
    const falso = cenario({ noAnuncio: () => [compativel("MLB1")], origem });
    const { status } = await falso.pedir("copiar", 1, undefined, { anuncio });
    assert.ok(status === 400 || status === 409);
    assert.equal(falso.escritas().length, 0);
  }
});

test("compatibilidade: não envia sem reserva, com lista diferente, já enviada ou em outra conta", async () => {
  const casos = [[{ reserva: false }, 1], [{}, 2], [{ veiculos: { estado: "criado", enviados: ["1-2-3-4-"] } }, 0], [{ dono: { id: 1, tags: [] } }, 1]];
  for (const [opcoes, conferido] of casos) {
    const falso = cenario(opcoes);
    const { status } = await falso.pedir("enviar", conferido);
    assert.equal(status, 409);
    assert.equal(falso.escritas().length, 0);
  }
});

test("compatibilidade: tela e servidor identificam o veículo do mesmo jeito", async () => {
  const { chaveDoVeiculo } = await carregar();
  const { chave } = carregarScript("js/ml-veiculos.js").mlVeiculos;
  assert.equal(chaveDoVeiculo(VEICULO), chave(VEICULO));
});
