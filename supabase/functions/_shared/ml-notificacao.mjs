// Avisos do Mercado Livre: gravar na chegada, processar depois e recuperar o que se perdeu.
// Pedido pago dá baixa no estoque; cancelado ou com devolução só avisa, e quem decide se as unidades
// voltam é uma pessoa (ml-pedidos.mjs). A escrita no anúncio só reduz a quantidade ou pausa, nunca aumenta
// nem reativa: enquanto essa decisão não vem (cancelamento ou devolução) e, depois de uma venda, nos outros
// anúncios da mesma peça.
// O endereço é público, então nada do aviso é aceito como verdade: o recurso é lido com a nossa autorização.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";
import { consultarAnuncio } from "./ml-anuncio.mjs";
import { linhaDeVenda } from "./ml-historico.mjs";

const TOPICOS = ["items", "items_prices", "orders_v2", "shipments", "post_purchase"];
const RECURSO = /^\/[A-Za-z0-9_\-/.]{1,120}$/;
// Situações do envio que só existem depois de a peça sair.
const SAIU = ["shipped", "delivered", "not_delivered"];
// Devolução que não vai mais acontecer. Qualquer outra situação continua esperando a decisão de uma pessoa.
const DESISTIDA = ["cancelled", "expired"];
const MAX_TENTATIVAS = 24;
const ESPERA_MS = 4 * 60 * 1000;
const PARADO_MS = 60 * 60 * 1000;
const POR_RODADA = 10;
const RELEITURAS = 5;
// O Mercado Livre às vezes recusa uma leitura por excesso (429): espera um pouco antes de deixar para a rotina.
const ESPERAS_429_MS = [1500, 4000];

const iso = momento => new Date(momento).toISOString();
const pausar = ms => new Promise(resolver => setTimeout(resolver, ms));

// null = aviso que não é nosso: é aceito (para o Mercado Livre não repetir) e descartado.
function lerAviso(env, corpo) {
  const topico = String(corpo?.topic ?? "");
  let recurso = String(corpo?.resource ?? "");
  // A documentação mostra o recurso de reclamação sem a barra inicial.
  if (recurso.startsWith("post-purchase/")) recurso = `/${recurso}`;
  if (!env.ML_CLIENT_ID || String(corpo?.application_id) !== env.ML_CLIENT_ID || String(corpo?.user_id) !== CONTA_TESTE) return null;
  if (!TOPICOS.includes(topico) || !RECURSO.test(recurso)) return null;
  const enviado = Date.parse(corpo.sent);
  const enviadoEm = Number.isFinite(enviado) ? iso(enviado) : null;
  return { chave: `${topico}|${recurso}|${enviadoEm || ""}`, topico, recurso, enviado_em: enviadoEm };
}

// Grava e devolve o aviso novo; null se repetido ou alheio. Falha ao gravar sobe: o Mercado Livre reenvia.
export async function receberAviso({ env, banco, corpo }) {
  const aviso = lerAviso(env, corpo);
  return aviso ? banco.guardarAviso(aviso) : null;
}

async function relerAnuncio(contexto, { peca_id: pecaId, item_id: itemId }, acao = null) {
  acao ??= await contexto.banco.temEstoqueADecidir?.(pecaId) ? "segurar" : "situacao";
  const resultado = await consultarAnuncio({ ...contexto, pedido: { pecaId, itemId, acao } });
  if (resultado.status !== 200) throw new Error(resultado.corpo?.erro || "Leitura do anúncio falhou.");
  if (resultado.corpo.historicoFalhou) throw new Error("O histórico não foi gravado.");
}

async function lerComToken({ env, banco, buscar, agora, esperar = pausar }) {
  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    throw new Error("Conta do Mercado Livre desconectada.");
  }
  return async (caminho, cabecalhos = {}) => {
    const ler = () => chamar(buscar, caminho, { method: "GET", headers: { Authorization: `Bearer ${conexao.access_token}`, ...cabecalhos } });
    let resposta = await ler();
    for (const ms of ESPERAS_429_MS) {
      if (resposta.status !== 429) break;
      await esperar(ms);
      resposta = await ler();
    }
    return resposta;
  };
}

// O envio do pedido: situação e quando a peça saiu (null = ainda não saiu).
async function lerEnvio(ler, pedido, agora) {
  const envioId = String(pedido.shipping?.id ?? "");
  if (!/^\d+$/.test(envioId)) return {};
  const resposta = await ler(`/shipments/${envioId}`);
  if (resposta.status !== 200 || !resposta.corpo) {
    // No cancelamento é o envio que diz se a peça já saiu: tenta de novo. A baixa da venda paga não espera.
    if (pedido.status === "cancelled" && resposta.status !== 404) throw new Error(`Leitura do envio falhou (${resposta.status}).`);
    return { p_envio_id: envioId };
  }
  const envio = resposta.corpo;
  const situacao = String(envio.status || "");
  const saiuEm = envio.status_history?.date_shipped || (SAIU.includes(situacao) ? envio.last_updated || iso(agora) : null);
  return { p_envio_id: envioId, p_envio_situacao: situacao || null, p_enviado_em: saiuEm };
}

// Lê o pedido e registra venda, cancelamento e envio. Com "devolucao", marca a espera antes de reler o anúncio.
async function tratarPedido(contexto, ler, numero, devolucao = null) {
  const { banco, agora } = contexto;
  const resposta = await ler(`/orders/${numero}`);
  if (resposta.status !== 200 || !resposta.corpo) throw new Error(`Leitura do pedido falhou (${resposta.status}).`);
  const pedido = resposta.corpo;
  if (String(pedido.seller?.id) !== CONTA_TESTE) return;

  const vendidos = [];
  for (const linha of pedido.order_items || []) {
    const registro = await banco.lerAnuncioPorItem(String(linha.item?.id || ""));
    if (!registro) continue;
    await banco.registrarHistorico([await linhaDeVenda({ registro, pedido, item: linha, agora })]);
    vendidos.push(registro);
  }
  if (!vendidos.length) return;
  await acompanharEstoque(banco, pedido, vendidos, await lerEnvio(ler, pedido, agora));
  if (devolucao) await banco.registrarDevolucao({ p_pedido_id: String(pedido.id), ...devolucao, p_pedido_cancelado: pedido.status === "cancelled" });
  // Primeiro os outros anúncios da peça, para não venderem o que acabou de sair.
  const itens = new Set(vendidos.map(registro => registro.item_id));
  for (const pecaId of new Set(vendidos.map(registro => registro.peca_id))) {
    for (const outro of (await banco.lerAnunciosDaPeca?.(pecaId)) || []) {
      if (outro.estado === "publicado" && !itens.has(outro.item_id)) {
        await relerAnuncio(contexto, { peca_id: pecaId, item_id: outro.item_id }, "segurar");
      }
    }
  }
  // A venda muda quantidade e situação do anúncio.
  for (const registro of new Map(vendidos.map(linha => [linha.item_id, linha])).values()) await relerAnuncio(contexto, registro);
}

// Reclamação: só interessa a que tem devolução da peça. Formato conforme a documentação, ainda sem caso real.
async function tratarReclamacao(contexto, ler, numero) {
  const reclamacao = await ler(`/post-purchase/v1/claims/${numero}`);
  if (reclamacao.status !== 200 || !reclamacao.corpo) throw new Error(`Leitura da reclamação falhou (${reclamacao.status}).`);
  const devolucao = await ler(`/post-purchase/v2/claims/${numero}/returns`);
  // 404 = reclamação sem devolução.
  if (devolucao.status === 404) return;
  if (devolucao.status !== 200 || !devolucao.corpo) throw new Error(`Leitura da devolução falhou (${devolucao.status}).`);
  const situacao = String(devolucao.corpo.status || "");
  if (!situacao) return;
  const { resource, resource_id: id } = reclamacao.corpo;
  const pedido = resource === "order" ? String(id ?? "")
    : resource === "shipment" ? await contexto.banco.lerPedidoPorEnvio(String(id ?? "")) : null;
  if (!/^\d+$/.test(String(pedido ?? ""))) return;
  await tratarPedido(contexto, ler, pedido, { p_reclamacao_id: numero, p_devolucao_situacao: situacao, p_aberta: !DESISTIDA.includes(situacao) });
}

async function tratar(contexto, aviso) {
  const { banco } = contexto;
  if (["items", "items_prices"].includes(aviso.topico)) {
    const itemId = aviso.recurso.match(/MLB\d+/)?.[0];
    const registro = itemId ? await banco.lerAnuncioPorItem(itemId) : null;
    if (registro) await relerAnuncio(contexto, registro);
    return;
  }

  const formatos = { orders_v2: /^\/orders\/(\d+)$/, shipments: /^\/shipments\/(\d+)$/, post_purchase: /\/claims\/(\d+)/ };
  const numero = aviso.recurso.match(formatos[aviso.topico])?.[1];
  if (!numero) return;
  if (aviso.topico === "shipments") {
    // Só interessa o envio de um pedido que o Pátio já acompanha.
    const pedido = await banco.lerPedidoPorEnvio(numero);
    if (pedido) await tratarPedido(contexto, await lerComToken(contexto), pedido);
    return;
  }
  const ler = await lerComToken(contexto);
  if (aviso.topico === "orders_v2") await tratarPedido(contexto, ler, numero);
  else await tratarReclamacao(contexto, ler, numero);
}

// Um registro por anúncio no pedido; o banco garante que a baixa acontece uma vez só.
async function acompanharEstoque(banco, pedido, vendidos, envio) {
  if (!["paid", "cancelled"].includes(pedido.status)) return;
  for (const registro of new Map(vendidos.map(linha => [linha.item_id, linha])).values()) {
    const linhas = pedido.order_items.filter(linha => String(linha.item?.id) === registro.item_id);
    const quantidade = linhas.reduce((total, linha) => total + (Number(linha.quantity) || 0), 0);
    const valor = linhas.reduce((total, linha) => total + (Number(linha.quantity) || 0) * (Number(linha.unit_price) || 0), 0);
    if (quantidade <= 0) continue;
    await banco.registrarPedido({
      p_pedido_id: String(pedido.id), p_item_id: registro.item_id, p_anuncio_id: registro.id, p_peca_id: registro.peca_id,
      p_quantidade: quantidade, p_valor_unitario: Math.round(valor / quantidade * 100) / 100, p_status: pedido.status,
      p_criado_no_ml: pedido.date_created || null,
      p_data_venda: String(pedido.date_closed || pedido.date_created || "").slice(0, 10) || null,
      ...envio
    });
  }
}

export async function processarAviso(contexto, aviso) {
  const agora = contexto.agora ?? Date.now();
  const tentativas = (aviso.tentativas || 0) + 1;
  await contexto.banco.marcarAviso(aviso.id, { tentativas, ultima_tentativa_em: iso(agora) });
  try {
    await tratar({ ...contexto, agora }, aviso);
    await contexto.banco.marcarAviso(aviso.id, { processado_em: iso(agora), erro: null });
    return true;
  } catch (erro) {
    await contexto.banco.marcarAviso(aviso.id, { erro: String(erro?.message || erro).slice(0, 300) });
    return false;
  }
}

// Avisos que o Mercado Livre não conseguiu entregar. Formato conforme a documentação, ainda sem caso real.
async function recuperarPerdidos(contexto) {
  const ler = await lerComToken(contexto);
  for (const topico of TOPICOS) {
    const consulta = new URLSearchParams({ app_id: contexto.env.ML_CLIENT_ID, topic: topico, ...(topico === "items" ? { site_id: "MLB" } : {}) });
    const resposta = await ler(`/missed_feeds?${consulta}`);
    for (const corpo of resposta.corpo?.messages || []) await receberAviso({ ...contexto, corpo });
  }
}

export async function rodarRotina({ env, banco, buscar, agora = Date.now() }) {
  const contexto = { env, banco, buscar, agora };
  const feito = { processados: 0, falhas: 0, relidos: 0 };
  // Uma etapa que falha não impede as outras.
  await recuperarPerdidos(contexto).catch(() => {});

  for (const aviso of await banco.avisosPendentes(iso(agora - ESPERA_MS), MAX_TENTATIVAS, POR_RODADA)) {
    feito[await processarAviso(contexto, aviso) ? "processados" : "falhas"] += 1;
  }
  // Garantia caso um aviso nunca chegue: relê o anúncio que está há uma hora sem leitura.
  for (const registro of await banco.anunciosParados(iso(agora - PARADO_MS), RELEITURAS)) {
    try {
      await relerAnuncio(contexto, registro);
      feito.relidos += 1;
    } catch {
      feito.falhas += 1;
    }
  }
  return feito;
}
