// Perguntas de compradores: listar e responder, sempre a pedido de uma pessoa logada.
import { tratarPerguntas } from "../_shared/ml-perguntas.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async pedido => {
  const corpo = await pedido.json().catch(() => null);
  const resultado = await tratarPerguntas({ env, banco, buscar: fetch, pedido: corpo });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
