// Anúncio publicado: situação, descrição, pausar, reativar, acompanhar o estoque e editar preço e descrição.
import { consultarAnuncio } from "../_shared/ml-anuncio.mjs";
import { DECISOES, decidirPedido } from "../_shared/ml-pedidos.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async (pedido, usuarioId) => {
  const corpo = await pedido.json().catch(() => null);
  const tratar = DECISOES.includes(corpo?.acao) ? decidirPedido : consultarAnuncio;
  const resultado = await tratar({ env, banco, buscar: fetch, pedido: corpo, usuarioId });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
