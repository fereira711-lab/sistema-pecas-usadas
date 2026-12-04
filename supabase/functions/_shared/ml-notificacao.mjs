// Avisos do Mercado Livre: gravar na chegada, processar depois e recuperar o que se perdeu.
// Nada aqui altera o anúncio. Pedido pago dá baixa no estoque; pedido cancelado só avisa, e quem
// decide se as unidades voltam é uma pessoa (ml-pedidos.mjs).
// O endereço é público, então nada do aviso é aceito como verdade: o recurso é lido com a nossa autorização.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";
import { consultarAnuncio } from "./ml-anuncio.mjs";
import { linhaDeVenda } from "./ml-historico.mjs";

const TOPICOS = ["items", "items_prices", "orders_v2"];
const RECURSO = /^\/[A-Za-z0-9_\-/.]{1,120}$/;
const MAX_TENTATIVAS = 24;
const ESPERA_MS = 4 * 60 * 1000;
const PARADO_MS = 60 * 60 * 1000;
const POR_RODADA = 10;
const RELEITURAS = 5;

const iso = momento => new Date(momento).toISOString();

// null = aviso que não é nosso: é aceito (para o Mercado Livre não repetir) e descartado.
function lerAviso(env, corpo) {
  const topico = String(corpo?.topic ?? "");
  const recurso = String(corpo?.resource ?? "");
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

async function relerAnuncio(contexto, pecaId) {
  const resultado = await consultarAnuncio({ ...contexto, pedido: { pecaId, acao: "situacao" } });
  if (resultado.status !== 200) throw new Error(resultado.corpo?.erro || "Leitura do anúncio falhou.");
  if (resultado.corpo.historicoFalhou) throw new Error("O histórico não foi gravado.");
}

async function lerComToken({ env, banco, buscar, agora }) {
  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    throw new Error("Conta do Mercado Livre desconectada.");
  }
  return caminho => chamar(buscar, caminho, { method: "GET", headers: { Authorization: `Bearer ${conexao.access_token}` } });
}

async function tratar(contexto, aviso) {
  const { banco, agora } = contexto;
  if (aviso.topico !== "orders_v2") {
    const itemId = aviso.recurso.match(/MLB\d+/)?.[0];
    const registro = itemId ? await banco.lerAnuncioPorItem(itemId) : null;
    if (registro) await relerAnuncio(contexto, registro.peca_id);
    return;
  }

  const numero = aviso.recurso.match(/^\/orders\/(\d+)$/)?.[1];
  if (!numero) return;
  const ler = await lerComToken(contexto);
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
  await acompanharEstoque(banco, pedido, vendidos);
  // A venda muda quantidade e situação do anúncio.
  for (const registro of vendidos) await relerAnuncio(contexto, registro.peca_id);
}

// Um registro por anúncio no pedido; o banco garante que a baixa acontece uma vez só.
async function acompanharEstoque(banco, pedido, vendidos) {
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
      p_data_venda: String(pedido.date_closed || pedido.date_created || "").slice(0, 10) || null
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
      await relerAnuncio(contexto, registro.peca_id);
      feito.relidos += 1;
    } catch {
      feito.falhas += 1;
    }
  }
  return feito;
}
