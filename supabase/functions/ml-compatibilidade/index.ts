// Veículos compatíveis de um anúncio publicado: conferir ou enviar, sempre a pedido de uma pessoa logada.
import { tratarCompatibilidade } from "../_shared/ml-compatibilidade.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async pedido => {
  const corpo = await pedido.json().catch(() => null);
  const resultado = await tratarCompatibilidade({ env, banco, buscar: fetch, pedido: corpo });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
