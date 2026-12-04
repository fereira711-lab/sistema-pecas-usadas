// Avisos do Mercado Livre. Pública (o Mercado Livre chega sem login): grava o aviso, responde na hora e
// processa em seguida. "?rotina=1" é chamado pelo banco a cada 5 minutos.
import { processarAviso, receberAviso, rodarRotina } from "../_shared/ml-notificacao.mjs";
import { banco, env } from "../_shared/servidor.ts";

declare const EdgeRuntime: { waitUntil(tarefa: Promise<unknown>): void };

Deno.serve(async pedido => {
  if (pedido.method !== "POST") return new Response("Método não permitido.", { status: 405 });
  const contexto = { env, banco, buscar: fetch };

  try {
    if (new URL(pedido.url).searchParams.get("rotina")) {
      EdgeRuntime.waitUntil(rodarRotina(contexto).catch(() => console.error("A rotina falhou.")));
      return new Response("ok");
    }
    const corpo = await pedido.json().catch(() => null);
    const aviso = await receberAviso({ ...contexto, corpo });
    if (aviso) EdgeRuntime.waitUntil(processarAviso(contexto, aviso).catch(() => console.error("Aviso ficou pendente.")));
    return new Response("ok");
  } catch {
    return new Response("Tente de novo.", { status: 500 });
  }
});
