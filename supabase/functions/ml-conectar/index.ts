// Começa a conexão: devolve o endereço de autorização do Mercado Livre.
import { iniciarConexao } from "../_shared/ml-regras.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async (pedido, usuarioId) => {
  const resultado = await iniciarConexao({ env, banco, usuarioId, origem: pedido.headers.get("origin") ?? "" });
  return responderJson(pedido, resultado.corpo, resultado.status);
});
