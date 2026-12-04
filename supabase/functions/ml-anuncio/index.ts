// Anúncio publicado: ler a situação ou enviar a descrição que faltou.
import { consultarAnuncio } from "../_shared/ml-anuncio.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async pedido => {
  const corpo = await pedido.json().catch(() => null);
  const resultado = await consultarAnuncio({ env, banco, buscar: fetch, pedido: corpo });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
