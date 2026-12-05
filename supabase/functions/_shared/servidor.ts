// Ligação das regras com o Supabase: cliente com service_role, acesso às tabelas e respostas HTTP.
import { createClient } from "npm:@supabase/supabase-js@2";
import { ORIGENS_PERMITIDAS } from "./ml-regras.mjs";

export const env = {
  SUPABASE_URL: Deno.env.get("SUPABASE_URL") ?? "",
  ML_CLIENT_ID: (Deno.env.get("ML_CLIENT_ID") ?? "").trim(),
  ML_CLIENT_SECRET: (Deno.env.get("ML_CLIENT_SECRET") ?? "").trim()
};

const cliente = createClient(env.SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false, autoRefreshToken: false }
});

function conferir<T>(resultado: { data: T; error: unknown }): T {
  if (resultado.error) throw new Error("Falha ao acessar o banco.");
  return resultado.data;
}

export const banco = {
  async limparEstadosVencidos(agora: string) {
    conferir(await cliente.from("ml_oauth_estado").delete().lt("expira_em", agora));
  },
  async salvarEstado(registro: Record<string, unknown>) {
    conferir(await cliente.from("ml_oauth_estado").insert(registro));
  },
  // Apaga e devolve na mesma operação: cada state só vale uma vez.
  async consumirEstado(estado: string) {
    return conferir(await cliente.from("ml_oauth_estado").delete().eq("estado", estado).select().maybeSingle());
  },
  async lerConexao() {
    return conferir(await cliente.from("ml_conexao").select("*").eq("id", 1).maybeSingle());
  },
  async salvarConexao(registro: Record<string, unknown>) {
    conferir(await cliente.from("ml_conexao").upsert({ id: 1, ...registro }));
  },
  async reservarRenovacao(refreshAtual: string, agora: string, ate: string) {
    const linhas = conferir(await cliente.from("ml_conexao")
      .update({ renovando_ate: ate })
      .eq("id", 1)
      .eq("refresh_token", refreshAtual)
      .or(`renovando_ate.is.null,renovando_ate.lt."${agora}"`)
      .select("id"));
    return (linhas ?? []).length === 1;
  },
  // Dados do anúncio lidos no servidor: a tela não decide preço, estoque, foto nem condição.
  async lerPecaParaAnuncio(pecaId: number) {
    const peca = conferir(await cliente.from("pecas").select("id, sku, preco_sugerido, imagem_url, condicao, fotos_extras, embalagem_altura_cm, embalagem_largura_cm, embalagem_comprimento_cm, embalagem_peso_g").eq("id", pecaId).maybeSingle());
    if (!peca) return null;
    const entradas = conferir(await cliente.from("entradas_estoque").select("quantidade_total, quantidade_consumida").eq("peca_id", pecaId));
    const saldo = (entradas ?? []).reduce((total, entrada) => total + Number(entrada.quantidade_total) - Number(entrada.quantidade_consumida), 0);
    return { sku: peca.sku ?? "", preco: Number(peca.preco_sugerido ?? 0), imagemUrl: peca.imagem_url ?? "", condicao: peca.condicao ?? "", saldo,
      fotosExtras: peca.fotos_extras ?? [],
      embalagem: { altura: peca.embalagem_altura_cm, largura: peca.embalagem_largura_cm, comprimento: peca.embalagem_comprimento_cm, peso: peca.embalagem_peso_g } };
  },
  // Peças ligadas aos anúncios publicados, por código do anúncio.
  async lerPecasPorAnuncios(itemIds: string[]) {
    const anuncios = conferir(await cliente.from("ml_anuncios").select("peca_id, item_id").in("item_id", itemIds)) ?? [];
    const ids = anuncios.map(linha => linha.peca_id);
    if (!ids.length) return {};
    const pecas = conferir(await cliente.from("pecas").select("id, nome_peca, preco_sugerido, condicao, compatibilidade").in("id", ids)) ?? [];
    const entradas = conferir(await cliente.from("entradas_estoque").select("peca_id, quantidade_total, quantidade_consumida").in("peca_id", ids)) ?? [];
    return Object.fromEntries(anuncios.flatMap(anuncio => {
      const peca = pecas.find(linha => linha.id === anuncio.peca_id);
      if (!peca) return [];
      const saldo = entradas.filter(linha => linha.peca_id === peca.id)
        .reduce((total, linha) => total + Number(linha.quantidade_total) - Number(linha.quantidade_consumida), 0);
      return [[anuncio.item_id, { nome: peca.nome_peca, preco: Number(peca.preco_sugerido ?? 0), condicao: peca.condicao ?? "", compatibilidade: peca.compatibilidade ?? "", saldo }]];
    }));
  },
  async lerAnunciosDaPeca(pecaId: number) {
    return conferir(await cliente.from("ml_anuncios")
      .select("id, estado, item_id, enviado, resposta")
      .eq("peca_id", pecaId)
      .in("estado", ["enviando", "publicado", "sem_resposta"])
      .order("criado_em")) ?? [];
  },
  async lerAnuncioAtivo(pecaId: number, itemId?: string) {
    return oAnuncio(await this.lerAnunciosDaPeca(pecaId), itemId);
  },
  async lerAnuncioPorItem(itemId: string) {
    return conferir(await cliente.from("ml_anuncios")
      .select("id, peca_id, item_id")
      .eq("item_id", itemId)
      .eq("estado", "publicado")
      .maybeSingle());
  },
  // Anúncios publicados há mais tempo sem leitura.
  async anunciosParados(antesDe: string, limite: number) {
    return conferir(await cliente.from("ml_anuncios")
      .select("peca_id, item_id")
      .eq("estado", "publicado")
      .lt("atualizado_em", antesDe)
      .order("atualizado_em")
      .limit(limite)) ?? [];
  },
  // "sobrepor": o que o Pátio fez corrige a linha que um aviso tenha gravado antes como de fora.
  async registrarHistorico(linhas: Record<string, unknown>[], sobrepor = false) {
    conferir(await cliente.from("ml_anuncio_historico").upsert(linhas, { onConflict: "chave", ignoreDuplicates: !sobrepor }));
  },
  async registrarPedido(dados: Record<string, unknown>) {
    conferir(await cliente.rpc("ml_registrar_pedido", dados));
  },
  async registrarDevolucao(dados: Record<string, unknown>) {
    conferir(await cliente.rpc("ml_registrar_devolucao", dados));
  },
  async lerPedidoPorEnvio(envioId: string) {
    const linhas = conferir(await cliente.from("ml_pedidos").select("pedido_id").eq("envio_id", envioId).limit(1)) ?? [];
    return linhas[0]?.pedido_id ?? null;
  },
  // Devolução a caminho ou cancelamento ainda sem decisão: nos dois o anúncio é segurado.
  async temEstoqueADecidir(pecaId: number) {
    const linhas = conferir(await cliente.from("ml_pedidos").select("id").eq("peca_id", pecaId).in("situacao", ["cancelado", "aguardando_devolucao"]).limit(1)) ?? [];
    return linhas.length > 0;
  },
  // null = feito. As recusas da própria função (já resolvido, venda sumida) voltam como texto.
  async decidirPedido(dados: Record<string, unknown>) {
    const resultado = await cliente.rpc("ml_decidir_pedido", dados);
    const erro = resultado.error as { code?: string; message?: string } | null;
    if (erro?.code === "P0001") return erro.message ?? "Não foi possível resolver o pedido.";
    conferir(resultado);
    return null;
  },
  // Unidades vendidas no anúncio que o Pátio já tratou (a "sem_estoque" ainda não foi baixada).
  async unidadesComPedido(itemId: string) {
    const linhas = conferir(await cliente.from("ml_pedidos").select("quantidade").eq("item_id", itemId).neq("situacao", "sem_estoque")) ?? [];
    return linhas.reduce((total, linha) => total + Number(linha.quantidade), 0);
  },
  // null = aviso repetido.
  async guardarAviso(registro: Record<string, unknown>) {
    const resultado = await cliente.from("ml_notificacoes").insert(registro).select("*").single();
    if ((resultado.error as { code?: string } | null)?.code === "23505") return null;
    return conferir(resultado);
  },
  async marcarAviso(id: number, mudanca: Record<string, unknown>) {
    conferir(await cliente.from("ml_notificacoes").update(mudanca).eq("id", id));
  },
  async avisosPendentes(antesDe: string, maxTentativas: number, limite: number) {
    return conferir(await cliente.from("ml_notificacoes")
      .select("*")
      .is("processado_em", null)
      .lt("tentativas", maxTentativas)
      .or(`ultima_tentativa_em.is.null,ultima_tentativa_em.lt."${antesDe}"`)
      .order("recebido_em")
      .limit(limite)) ?? [];
  },
  async lerEnvioDeVeiculos(pecaId: number, itemId?: string) {
    return oAnuncio(conferir(await cliente.from("ml_anuncios")
      .select("id, estado, item_id, resposta, veiculos")
      .eq("peca_id", pecaId)
      .in("estado", ["enviando", "publicado", "sem_resposta"])) ?? [], itemId);
  },
  async lerVeiculosDaPeca(pecaId: number) {
    const peca = conferir(await cliente.from("pecas").select("ml_ficha").eq("id", pecaId).maybeSingle());
    return peca?.ml_ficha ?? null;
  },
  // Um envio por vez: só reserva se não há envio em andamento ou sem confirmação.
  async reservarEnvioDeVeiculos(id: number, registro: Record<string, unknown>) {
    const linhas = conferir(await cliente.from("ml_anuncios")
      .update({ veiculos: registro })
      .eq("id", id)
      .or("veiculos->>estado.is.null,veiculos->>estado.in.(criado,recusado)")
      .select("id"));
    return (linhas ?? []).length === 1;
  },
  // null = já existe um envio desta peça em andamento ou sem confirmação (índice único).
  async reservarAnuncio(registro: Record<string, unknown>) {
    const resultado = await cliente.from("ml_anuncios").insert(registro).select("id").single();
    if ((resultado.error as { code?: string } | null)?.code === "23505") return null;
    return conferir(resultado)!.id;
  },
  async atualizarAnuncio(id: number, mudanca: Record<string, unknown>) {
    conferir(await cliente.from("ml_anuncios").update(mudanca).eq("id", id));
  },
  // Só grava se o refresh token ainda for o mesmo: um login novo no meio do caminho tem prioridade.
  async atualizarConexao(mudanca: Record<string, unknown>, refreshAtual: string) {
    conferir(await cliente.from("ml_conexao").update(mudanca).eq("id", 1).eq("refresh_token", refreshAtual));
  }
};

// O anúncio pedido. Sem código, só quando não há dúvida: um publicado, ou um único envio.
function oAnuncio<T extends { estado: string; item_id: string | null }>(linhas: T[], itemId?: string): T | null {
  if (itemId) return linhas.find(linha => linha.item_id === itemId) ?? null;
  const publicados = linhas.filter(linha => linha.estado === "publicado");
  const candidatos = publicados.length ? publicados : linhas;
  return candidatos.length === 1 ? candidatos[0] : null;
}

export function cabecalhosCors(pedido: Request): Record<string, string> {
  const origem = pedido.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENS_PERMITIDAS.includes(origem) ? origem : ORIGENS_PERMITIDAS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

export function responderJson(pedido: Request, corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cabecalhosCors(pedido), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

// Chamada feita pela tela: exige um usuário logado de verdade (a chave pública sozinha não serve).
export function servirUsuarioLogado(tratar: (pedido: Request, usuarioId: string) => Promise<Response>) {
  Deno.serve(async pedido => {
    if (pedido.method === "OPTIONS") return new Response(null, { status: 204, headers: cabecalhosCors(pedido) });
    if (pedido.method !== "POST") return responderJson(pedido, { erro: "Método não permitido." }, 405);

    try {
      const token = (pedido.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data, error } = await cliente.auth.getUser(token);
      if (error || !data.user) return responderJson(pedido, { erro: "Entre no sistema de novo." }, 401);
      return await tratar(pedido, data.user.id);
    } catch {
      return responderJson(pedido, { erro: "Não foi possível concluir agora." }, 500);
    }
  });
}
