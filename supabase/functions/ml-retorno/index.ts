// Volta do Mercado Livre. Pública (o navegador chega sem login do Supabase): a proteção é o state de uso único.
import { tratarRetorno } from "../_shared/ml-regras.mjs";
import { banco, env } from "../_shared/servidor.ts";

Deno.serve(async pedido => {
  if (pedido.method !== "GET") return new Response("Método não permitido.", { status: 405 });

  try {
    const resultado = await tratarRetorno({ env, banco, buscar: fetch, parametros: new URL(pedido.url).searchParams });
    if (resultado.destino) {
      return new Response(null, { status: 302, headers: { Location: resultado.destino, "Cache-Control": "no-store" } });
    }
    return new Response(resultado.texto, { status: resultado.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  } catch {
    return new Response("Não foi possível concluir a conexão. Volte ao Pátio Peças e tente de novo.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
});
