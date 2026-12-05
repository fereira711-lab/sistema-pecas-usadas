// Publicação de um anúncio. Uma tentativa, sem repetir: o envio fica gravado ANTES de sair, e um
// resultado sem confirmação trava a peça (o índice único do banco impede um segundo envio).
// Nunca encerra, apaga nem altera anúncio (a edição fica em ml-anuncio.mjs). Condição, preço, estoque, fotos e embalagem vêm do banco, não da tela.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";
import { detalharCategoria } from "./ml-preparar.mjs";

export const CONDICOES = { novo: "2230284", usado: "2230581", recondicionado: "2230582" };

const TEMPO_ENVIO_MS = 30 * 1000;
const MAX_DESCRICAO = 5000;
const MAX_VALOR = 255;
// Resposta "Não se aplica" de uma característica opcional.
export const NAO_SE_APLICA = { value_id: "-1", value_name: null };
// Embalagem: o Mercado Livre descarta o número sem a unidade (provado na conta de teste, na Vitrine).
const EMBALAGEM = [
  ["altura", "SELLER_PACKAGE_HEIGHT", "cm"],
  ["largura", "SELLER_PACKAGE_WIDTH", "cm"],
  ["comprimento", "SELLER_PACKAGE_LENGTH", "cm"],
  ["peso", "SELLER_PACKAGE_WEIGHT", "g"]
];

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro, erros) {
  return { status, corpo: erros ? { erro, erros } : { erro } };
}

export function atributo(item, valor) {
  const oficial = item.valores.find(opcao => opcao.nome.toLowerCase() === valor.toLowerCase());
  return oficial ? { id: item.id, value_id: oficial.id } : { id: item.id, value_name: valor };
}

export function fotosDaPeca(peca) {
  return [peca.imagemUrl, ...(peca.fotosExtras || [])].map(texto).filter(Boolean);
}

// Os quatro valores ou nenhum. null = incompleta.
export function montarEmbalagem(embalagem) {
  const preenchidos = EMBALAGEM.filter(([campo]) => Number(embalagem?.[campo]) > 0);
  if (!preenchidos.length) return [];
  if (preenchidos.length < EMBALAGEM.length) return null;
  return EMBALAGEM.map(([campo, id, unidade]) => ({ id, value_name: `${Number(embalagem[campo])} ${unidade}` }));
}

// Só entram campos que a categoria informou; o que a tela mandar a mais é ignorado.
function montarAtributos({ obrigatorios, opcionais }, pedido, peca) {
  const valor = item => texto(pedido.atributos?.[item.id]);
  const marcados = Array.isArray(pedido.naoSeAplica) ? pedido.naoSeAplica : [];
  const atributos = obrigatorios.map(item => atributo(item, valor(item)));
  for (const item of opcionais) {
    if (marcados.includes(item.id)) atributos.push({ id: item.id, ...NAO_SE_APLICA });
    else if (valor(item)) atributos.push(atributo(item, valor(item)));
  }
  if (texto(peca.sku)) atributos.push({ id: "SELLER_SKU", value_name: texto(peca.sku) });
  return [...atributos, ...montarEmbalagem(peca.embalagem), { id: "ITEM_CONDITION", value_id: CONDICOES[peca.condicao] }];
}

// Garantia é opcional. null = não informada. { erro } = incompleta ou fora do que a categoria aceita.
export function montarGarantia(aceita, pedida) {
  if (!texto(pedida?.tipo)) return null;
  const tipo = aceita?.tipos.find(item => item.id === pedida.tipo);
  if (!tipo) return { erro: "Escolha um tipo de garantia aceito pela categoria." };
  const termos = [{ id: "WARRANTY_TYPE", value_id: tipo.id }];
  if (/sem garantia/i.test(tipo.nome)) return { termos };
  const prazo = Number(pedida.prazo);
  if (!Number.isInteger(prazo) || prazo < 1 || prazo > 999 || !aceita.unidades.includes(pedida.unidade)) {
    return { erro: "Informe o prazo da garantia." };
  }
  return { termos: [...termos, { id: "WARRANTY_TIME", value_name: `${prazo} ${pedida.unidade}` }] };
}

function conferirPedido({ env, peca, pedido, detalhes }) {
  const titulo = texto(pedido.titulo);
  const { categoria, condicoes, obrigatorios, tiposAnuncio } = detalhes;
  const erros = [];

  if (!(peca.preco > 0)) erros.push("A peça está sem preço de venda.");
  if (!(peca.saldo > 0)) erros.push("A peça está sem estoque.");
  const fotos = fotosDaPeca(peca);
  const doSistema = foto => foto.startsWith(`${env.SUPABASE_URL}/storage/v1/object/public/`);
  if (!texto(peca.imagemUrl) || !fotos.every(doSistema)) erros.push("A peça está sem foto no sistema.");
  if (categoria.maxFotos && fotos.length > categoria.maxFotos) erros.push(`Esta categoria aceita no máximo ${categoria.maxFotos} fotos.`);
  if (!montarEmbalagem(peca.embalagem)) erros.push("Complete as medidas e o peso da embalagem.");
  if (!CONDICOES[peca.condicao]) erros.push("A peça está sem condição.");
  else if (condicoes.length && !condicoes.some(item => item.id === CONDICOES[peca.condicao])) erros.push("A categoria não aceita a condição da peça.");
  if (!/teste/i.test(titulo)) erros.push("Nesta fase o título precisa conter a palavra teste.");
  if (!categoria.aceitaAnuncio) erros.push("A categoria não aceita anúncio.");
  if (categoria.maxTitulo && titulo.length > categoria.maxTitulo) erros.push(`O título passa de ${categoria.maxTitulo} caracteres.`);
  if (!tiposAnuncio.some(item => item.id === pedido.tipoAnuncio)) erros.push("Escolha um tipo de anúncio disponível.");
  obrigatorios.filter(item => !texto(pedido.atributos?.[item.id])).forEach(item => erros.push(`Preencha ${item.nome}.`));

  const garantia = montarGarantia(detalhes.garantia, pedido.garantia);
  if (garantia?.erro) erros.push(garantia.erro);
  if (Object.values(pedido.atributos || {}).some(valor => texto(valor).length > MAX_VALOR)) erros.push(`Há característica com mais de ${MAX_VALOR} caracteres.`);

  // O que a pessoa confirmou na tela precisa ser o que está gravado agora.
  const visto = pedido.conferido || {};
  if ((visto.fotos !== undefined && visto.fotos !== fotos.length) || Number(visto.preco) !== peca.preco || Number(visto.quantidade) !== peca.saldo || visto.condicao !== peca.condicao) {
    erros.push("Os dados da peça mudaram. Recarregue a tela e confira de novo.");
  }
  return erros;
}

function motivosDaRecusa(corpo) {
  const causas = (Array.isArray(corpo?.cause) ? corpo.cause : [])
    .filter(causa => causa?.type !== "warning")
    .map(causa => texto(causa?.message))
    .filter(Boolean);
  return causas.length ? causas.slice(0, 8) : [texto(corpo?.message) || "O Mercado Livre não informou o motivo."];
}

// Pede ao Mercado Livre que confira o anúncio sem criar nada (POST /items/validate).
async function validar(enviar, anuncio) {
  const resposta = await enviar("/items/validate", anuncio);
  if (resposta.status === 200 || resposta.status === 204) return { status: 200, corpo: { estado: "valido", erros: [], avisos: [] } };
  if (resposta.status !== 400) return falha(502, "O Mercado Livre não conferiu o anúncio. Nada foi publicado.");

  const causas = Array.isArray(resposta.corpo?.cause) ? resposta.corpo.cause : [];
  const avisos = causas.filter(causa => causa?.type === "warning").map(causa => texto(causa.message)).filter(Boolean).slice(0, 8);
  const soAvisos = causas.length > 0 && causas.every(causa => causa?.type === "warning");
  return { status: 200, corpo: { estado: soAvisos ? "valido" : "invalido", erros: soAvisos ? [] : motivosDaRecusa(resposta.corpo), avisos } };
}

export async function publicarAnuncio({ env, banco, buscar, pedido, usuarioId, agora = Date.now() }) {
  const pecaId = Number(pedido?.pecaId);
  const titulo = texto(pedido?.titulo);
  const categoriaId = texto(pedido?.categoriaId);
  const descricao = texto(pedido?.descricao);

  if (!Number.isInteger(pecaId) || pecaId <= 0 || titulo.length < 3 || titulo.length > 60 || !/^MLB\d+$/.test(categoriaId) || descricao.length > MAX_DESCRICAO) {
    return falha(400, "Pedido inválido.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de publicar.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });
  const enviar = (caminho, corpo) => chamar(buscar, caminho, {
    method: "POST",
    headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(corpo)
  }, TEMPO_ENVIO_MS);

  // O dono do token é conferido no próprio Mercado Livre antes de qualquer escrita.
  const dono = await ler("/users/me");
  const marcas = Array.isArray(dono.corpo?.tags) ? dono.corpo.tags : [];
  if (dono.status !== 200) return falha(502, "Não foi possível conferir a conta. Nada foi enviado.");
  if (String(dono.corpo?.id) !== CONTA_TESTE || !marcas.includes("test_user")) {
    return falha(409, "A conta conectada não é a de teste. Nada foi enviado.");
  }

  const peca = await banco.lerPecaParaAnuncio(pecaId);
  if (!peca) return falha(404, "Peça não encontrada.");

  const categoria = await detalharCategoria(ler, categoriaId, CONTA_TESTE);
  if (categoria.status !== 200) return categoria;

  const erros = conferirPedido({ env, peca, pedido, detalhes: categoria.corpo });
  if (erros.length) return falha(400, "Nada foi enviado.", erros);

  const anuncio = {
    ...(marcas.includes("user_product_seller") ? { family_name: titulo } : { title: titulo }),
    category_id: categoriaId,
    price: peca.preco,
    currency_id: "BRL",
    available_quantity: peca.saldo,
    buying_mode: "buy_it_now",
    listing_type_id: pedido.tipoAnuncio,
    pictures: fotosDaPeca(peca).map(source => ({ source })),
    attributes: montarAtributos(categoria.corpo, pedido, peca)
  };
  const garantia = montarGarantia(categoria.corpo.garantia, pedido.garantia);
  if (garantia) anuncio.sale_terms = garantia.termos;
  if (["sim", "nao"].includes(pedido.retirada)) anuncio.shipping = { mode: "me2", local_pick_up: pedido.retirada === "sim" };

  if (pedido.acao === "validar") return validar(enviar, anuncio);

  const registro = await banco.reservarAnuncio({
    peca_id: pecaId,
    estado: "enviando",
    ml_user_id: CONTA_TESTE,
    categoria_id: categoriaId,
    titulo,
    preco: peca.preco,
    quantidade: peca.saldo,
    condicao: peca.condicao,
    enviado: { anuncio, descricao },
    criado_por: usuarioId
  });
  if (!registro) return falha(409, "Há um envio desta peça em andamento ou sem confirmação. Nada foi enviado.");

  const resposta = await enviar("/items", anuncio);
  const itemId = texto(resposta.corpo?.id);
  const atualizadoEm = new Date(agora).toISOString();

  if ((resposta.status === 200 || resposta.status === 201) && /^MLB\d+$/.test(itemId)) {
    const link = texto(resposta.corpo.permalink) || null;
    // Grava o anúncio criado antes de tentar a descrição.
    await banco.atualizarAnuncio(registro, { estado: "publicado", item_id: itemId, link, resposta: { anuncio: resposta.corpo }, atualizado_em: atualizadoEm });

    let aviso = null;
    if (descricao) {
      const envio = await enviar(`/items/${itemId}/description`, { plain_text: descricao });
      if (envio.status !== 200 && envio.status !== 201) aviso = "O anúncio foi criado, mas a descrição não foi confirmada.";
      await banco.atualizarAnuncio(registro, { resposta: { anuncio: resposta.corpo, descricao: { status: envio.status, corpo: envio.corpo } } });
    }
    return { status: 200, corpo: { estado: "publicado", itemId, link, aviso } };
  }

  // 4xx é recusa clara: nada foi criado. Tempo esgotado, conflito, 5xx ou resposta sem código ficam em aberto.
  const recusado = resposta.status >= 400 && resposta.status < 500 && resposta.status !== 408 && resposta.status !== 409;
  const estado = recusado ? "recusado" : "sem_resposta";
  await banco.atualizarAnuncio(registro, { estado, resposta: { status: resposta.status, corpo: resposta.corpo }, atualizado_em: atualizadoEm });

  return { status: 200, corpo: { estado, erros: recusado ? motivosDaRecusa(resposta.corpo) : [] } };
}
