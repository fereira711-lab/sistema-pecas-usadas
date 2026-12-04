// Veículos compatíveis de um anúncio já publicado: conferir o que está no anúncio e enviar os da ficha.
// Só por clique de uma pessoa. Um envio por vez, em lotes, sem repetir; cada lote é gravado ANTES de sair.
// Recusa clara (4xx) libera novo envio; sem confirmação, trava. Nunca remove compatibilidade nem altera o anúncio.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const DOMINIO_VEICULOS = "MLB-CARS_AND_VANS";
const TEMPO_ENVIO_MS = 30 * 1000;
// Depois deste tempo não começa lote novo (a função tem tempo limite); o que faltar fica por enviar.
const LIMITE_DO_CLIQUE_MS = 80 * 1000;
// O Mercado Livre recusa mais de 10 por chamada ("products_families: size must be between 0 and 10").
const POR_LOTE = 10;
const MAXIMO = 200;
const MAX_OBSERVACAO = 500;
// Como no painel do Mercado Livre: cada posição combina até 4 áreas do veículo.
const MAX_AREAS = 4;
const MAX_POSICOES = 4;
const ATRIBUTOS = [["marca", "BRAND"], ["modelo", "MODEL"], ["ano", "VEHICLE_YEAR"], ["versao", "SHORT_VERSION"], ["motor", "ENGINE"]];

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro) {
  return { status, corpo: { erro } };
}

// A mesma identificação usada na tela (js/ml-veiculos.js).
export function chaveDoVeiculo(item) {
  return ATRIBUTOS.map(([campo]) => item?.[campo]?.id || "").join("-");
}

function veiculoValido(item) {
  return ATRIBUTOS.every(([campo], indice) => {
    const id = item?.[campo]?.id;
    return id ? /^\d+$/.test(id) : indice > 2;
  });
}

// Opções de posição lidas do Mercado Livre para o tipo de peça.
export function lerOpcoesDePosicao(corpo) {
  const atributo = (Array.isArray(corpo?.attributes_values) ? corpo.attributes_values : []).find(item => item?.attribute_id === "POSITION");
  return (Array.isArray(atributo?.values) ? atributo.values : [])
    .map(valor => ({ id: texto(valor?.value_id), nome: texto(valor?.value_name), opostos: Array.isArray(valor?.opposite_values) ? valor.opposite_values.map(texto) : [] }))
    .filter(valor => valor.id && valor.nome);
}

// Escolha da tela (listas de códigos) conferida contra as opções do Mercado Livre. null = inválida.
export function montarRestricoes(escolhidas, opcoes) {
  if (!Array.isArray(escolhidas) || escolhidas.length > MAX_POSICOES) return null;
  const vistas = new Set();
  const posicoes = [];
  for (const ids of escolhidas) {
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_AREAS || new Set(ids).size !== ids.length) return null;
    const valores = ids.map(id => opcoes.find(opcao => opcao.id === id));
    if (valores.some(valor => !valor || valor.opostos.some(oposto => ids.includes(oposto)))) return null;
    const marca = [...ids].sort().join("+");
    if (vistas.has(marca)) return null;
    vistas.add(marca);
    posicoes.push({ values: valores.map(valor => ({ value_id: valor.id, value_name: valor.nome })) });
  }
  return posicoes.length ? [{ attribute_id: "POSITION", attribute_values: posicoes }] : [];
}

export function montarCorpo(veiculos, observacao, categoriaId, restricoes = []) {
  return {
    domain_id: DOMINIO_VEICULOS,
    category_id: categoriaId,
    products_families: veiculos.map(item => ({
      domain_id: DOMINIO_VEICULOS,
      attributes: ATRIBUTOS.filter(([campo]) => item[campo]?.id).map(([campo, id]) => ({ id, value_id: item[campo].id })),
      ...(observacao ? { note: observacao } : {}),
      ...(restricoes.length ? { restrictions: restricoes } : {})
    }))
  };
}

function motivos(corpo) {
  const causas = [
    ...(Array.isArray(corpo?.details) ? corpo.details : []).map(texto),
    ...(Array.isArray(corpo?.cause) ? corpo.cause : []).map(causa => texto(causa?.message))
  ].filter(Boolean);
  return causas.length ? causas.slice(0, 8) : [texto(corpo?.message) || "O Mercado Livre não informou o motivo."];
}

const lerCompatibilidades = (ler, produtoId) => ler(`/user-products/${produtoId}/compatibilities?main_domain_id=${DOMINIO_VEICULOS}`);

// O que o anúncio tem agora. null = não foi possível ler: nunca vira zero.
function resumoDoAnuncio(resposta, item) {
  const produtos = resposta.status === 200 && Array.isArray(resposta.corpo?.products) ? resposta.corpo.products : null;
  return {
    total: produtos ? produtos.reduce((soma, produto) => soma + (Number.isInteger(produto?.total) ? produto.total : 1), 0) : null,
    incompleto: Array.isArray(item.tags) ? item.tags.includes("incomplete_compatibilities") : null,
    sugestoes: Array.isArray(item.tags) ? item.tags.includes("pending_compatibilities") : null
  };
}

export async function tratarCompatibilidade({ env, banco, buscar, pedido, agora = Date.now(), relogio = Date.now }) {
  const pecaId = Number(pedido?.pecaId);
  const acao = pedido?.acao;
  if (!Number.isInteger(pecaId) || pecaId <= 0 || !["conferir", "enviar"].includes(acao)) return falha(400, "Pedido inválido.");

  const registro = await banco.lerEnvioDeVeiculos(pecaId);
  if (!registro || registro.estado !== "publicado" || !/^MLB\d+$/.test(texto(registro.item_id))) {
    return falha(409, "Esta peça não tem anúncio publicado.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de continuar.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });

  const leitura = await ler(`/items/${registro.item_id}`);
  if (leitura.status !== 200 || !leitura.corpo) return falha(502, "Não foi possível ler o anúncio no Mercado Livre.");
  const item = leitura.corpo;
  if (String(item.seller_id) !== CONTA_TESTE) return falha(409, "O anúncio não é da conta de teste.");
  const produtoId = texto(item.user_product_id);
  if (!/^MLBU\d+$/.test(produtoId)) return falha(409, "O anúncio não tem o código de produto do vendedor. Informe os veículos no painel do Mercado Livre.");

  const ficha = await banco.lerVeiculosDaPeca(pecaId);
  const lista = (Array.isArray(ficha?.veiculos) ? ficha.veiculos : []).filter(veiculoValido);
  const anteriores = registro.veiculos?.enviados ?? [];
  const pendentes = lista.filter(veiculo => !anteriores.includes(chaveDoVeiculo(veiculo)));

  if (acao === "conferir") {
    // Opções de posição e compatibilidades do anúncio: guardadas como vieram, para conferir o formato.
    const dominio = texto(item.domain_id);
    let posicoes = null;
    if (/^MLB-[A-Z0-9_]+$/.test(dominio)) {
      const lidas = await ler(`/catalog_compatibilities/restrictions/values?main_domain_id=${DOMINIO_VEICULOS}&secondary_domain_id=${dominio}`);
      posicoes = { dominio, status: lidas.status, corpo: lidas.corpo };
    }
    const atuais = await lerCompatibilidades(ler, produtoId);
    await banco.atualizarAnuncio(registro.id, { resposta: { ...registro.resposta, ...(posicoes ? { posicoes } : {}), compatibilidades: atuais } });
    return {
      status: 200,
      corpo: {
        envio: registro.veiculos?.estado ?? null, enviados: anteriores.length, pendentes: pendentes.length,
        posicoes: posicoes?.status === 200 ? lerOpcoesDePosicao(posicoes.corpo) : null,
        anuncio: resumoDoAnuncio(atuais, item)
      }
    };
  }

  const observacao = texto(ficha?.observacaoVeiculos);
  if (!pendentes.length) return falha(409, "Não há veículo novo para enviar.");
  if (pendentes.length > MAXIMO) return falha(409, `Envie no máximo ${MAXIMO} veículos.`);
  if (observacao.length > MAX_OBSERVACAO) return falha(400, `A observação passa de ${MAX_OBSERVACAO} caracteres.`);
  if (Number(pedido.conferido) !== pendentes.length) return falha(409, "A lista mudou. Confira de novo antes de enviar.");

  const guardadas = registro.resposta?.posicoes;
  const opcoes = guardadas?.dominio === texto(item.domain_id) ? lerOpcoesDePosicao(guardadas.corpo) : [];
  const restricoes = montarRestricoes(pedido.posicoes ?? [], opcoes);
  if (!restricoes) return falha(400, "Posição inválida para esta peça. Confira o anúncio e escolha de novo.");

  // O dono do token é conferido no próprio Mercado Livre antes de qualquer escrita.
  const dono = await ler("/users/me");
  if (dono.status !== 200 || String(dono.corpo?.id) !== CONTA_TESTE || !dono.corpo.tags?.includes("test_user")) {
    return falha(409, "Não foi possível confirmar a conta de teste. Nada foi enviado.");
  }

  const categoriaId = texto(item.category_id);
  const em = new Date(agora).toISOString();
  const inicio = relogio();
  let enviados = anteriores;
  let criados = 0;
  let estado = null;
  let ultimo = null;

  for (let i = 0; i < pendentes.length; i += POR_LOTE) {
    if (i && relogio() - inicio > LIMITE_DO_CLIQUE_MS) break;
    const lote = pendentes.slice(i, i + POR_LOTE);
    const corpo = montarCorpo(lote, observacao, categoriaId, restricoes);
    const chaves = lote.map(chaveDoVeiculo);
    const antes = { estado: "enviando", enviados, ultimo: { em, chaves, corpo } };
    if (i) await banco.atualizarAnuncio(registro.id, { veiculos: antes });
    else if (!await banco.reservarEnvioDeVeiculos(registro.id, antes)) {
      return falha(409, "Há um envio em andamento ou sem confirmação. Confira o anúncio no Mercado Livre.");
    }

    const resposta = await chamar(buscar, `/user-products/${produtoId}/compatibilities`, {
      method: "POST",
      headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(corpo)
    }, TEMPO_ENVIO_MS);

    const criado = resposta.status === 200 || resposta.status === 201;
    const recusado = resposta.status >= 400 && resposta.status < 500 && resposta.status !== 408 && resposta.status !== 409;
    estado = criado ? "criado" : recusado ? "recusado" : "sem_resposta";
    ultimo = { em, chaves, corpo, status: resposta.status, resposta: resposta.corpo };
    if (!criado) break;
    enviados = [...enviados, ...chaves];
    const total = resposta.corpo?.created_compatibilities_count;
    criados = criados === null || !Number.isInteger(total) ? null : criados + total;
  }

  await banco.atualizarAnuncio(registro.id, { veiculos: { estado, enviados, ultimo }, atualizado_em: em });
  const enviadosAgora = enviados.length - anteriores.length;

  return {
    status: 200,
    corpo: {
      envio: estado,
      criados,
      enviadosAgora,
      erros: estado === "recusado" ? motivos(ultimo.resposta) : [],
      pendentes: pendentes.length - enviadosAgora,
      enviados: enviados.length,
      anuncio: enviadosAgora ? resumoDoAnuncio(await lerCompatibilidades(ler, produtoId), item) : null
    }
  };
}
