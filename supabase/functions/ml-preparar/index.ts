// Preparação do anúncio (só leitura no Mercado Livre). Nada é publicado aqui.
import { prepararAnuncio } from "../_shared/ml-preparar.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async pedido => {
  const corpo = await pedido.json().catch(() => null);
  const resultado = await prepararAnuncio({ env, banco, buscar: fetch, pedido: corpo });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
