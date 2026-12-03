// Publica o anúncio de uma peça na conta de teste. Uma tentativa por pedido.
import { publicarAnuncio } from "../_shared/ml-publicar.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async (pedido, usuarioId) => {
  const corpo = await pedido.json().catch(() => null);
  const resultado = await publicarAnuncio({ env, banco, buscar: fetch, pedido: corpo, usuarioId });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
