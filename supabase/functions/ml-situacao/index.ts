// Situação da conexão para a tela (renova a autorização quando está para vencer). Nunca devolve token.
import { consultarSituacao } from "../_shared/ml-regras.mjs";
import { banco, env, responderJson, servirUsuarioLogado } from "../_shared/servidor.ts";

servirUsuarioLogado(async pedido => responderJson(pedido, await consultarSituacao({ env, banco, buscar: fetch })));
