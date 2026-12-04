// Perguntas de compradores: listar as novas ou as respondidas e enviar a resposta escrita pela pessoa.
// Sem IA. A listagem só lê. A resposta sai por clique, uma tentativa, sem repetir.
// Nada sobre o comprador vai para a tela.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const TEMPO_ENVIO_MS = 30 * 1000;
const LIMITE = 20;
const MAX_RESPOSTA = 2000;
const ANUNCIO_VALIDO = /^MLB\d+$/;
// Novas: as que esperam há mais tempo primeiro. Respondidas: as perguntas mais recentes primeiro.
const LISTAS = {
  novas: { status: "UNANSWERED", ordem: "ASC" },
  respondidas: { status: "ANSWERED", ordem: "DESC" }
};

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro) {
  return { status, corpo: { erro } };
}

function lerPergunta(entrada, status) {
  const id = Number(entrada?.id);
  const itemId = texto(entrada?.item_id);
  if (String(entrada?.seller_id) !== CONTA_TESTE || entrada?.status !== status) return null;
  if (!Number.isSafeInteger(id) || id <= 0 || !ANUNCIO_VALIDO.test(itemId) || !texto(entrada.text)) return null;
  const pergunta = { id, itemId, texto: texto(entrada.text), perguntadaEm: texto(entrada.date_created) };
  if (status !== "ANSWERED") return pergunta;
  return { ...pergunta, resposta: texto(entrada.answer?.text), respondidaEm: texto(entrada.answer?.date_created) };
}

async function listar({ banco, ler, pedido }) {
  const situacao = pedido.situacao ?? "novas";
  if (!Object.hasOwn(LISTAS, situacao)) return falha(400, "Pedido inválido.");
  const { status, ordem } = LISTAS[situacao];
  const consulta = new URLSearchParams({
    seller_id: CONTA_TESTE, api_version: "4", status,
    sort_fields: "date_created", sort_types: ordem, limit: String(LIMITE)
  });
  const resposta = await ler(`/questions/search?${consulta}`);
  if (resposta.status !== 200 || !Array.isArray(resposta.corpo?.questions)) return falha(502, "Não foi possível ler as perguntas no Mercado Livre.");

  const perguntas = resposta.corpo.questions.map(entrada => lerPergunta(entrada, status)).filter(Boolean);
  const anuncios = [...new Set(perguntas.map(item => item.itemId))];
  const pecas = anuncios.length ? await banco.lerPecasPorAnuncios(anuncios) : {};
  const titulos = {};
  await Promise.all(anuncios.map(async id => {
    const item = await ler(`/items/${id}`);
    titulos[id] = item.status === 200 ? texto(item.corpo?.title) : "";
  }));

  return {
    status: 200,
    corpo: {
      total: Number(resposta.corpo.total) || perguntas.length,
      // Perguntas que vieram na leitura mas não puderam ser entendidas: a tela avisa, não esconde.
      ignoradas: resposta.corpo.questions.length - perguntas.length,
      perguntas: perguntas.map(item => ({ ...item, titulo: titulos[item.itemId], peca: pecas[item.itemId] || null }))
    }
  };
}

async function responder({ ler, enviar, pedido }) {
  const id = Number(pedido?.perguntaId);
  const resposta = texto(pedido?.texto);
  if (!Number.isSafeInteger(id) || id <= 0 || !resposta || resposta.length > MAX_RESPOSTA) {
    return falha(400, `Escreva uma resposta de até ${MAX_RESPOSTA} caracteres.`);
  }

  // O dono do token e a situação da pergunta são conferidos no Mercado Livre antes de escrever.
  const dono = await ler("/users/me");
  if (dono.status !== 200 || String(dono.corpo?.id) !== CONTA_TESTE || !dono.corpo.tags?.includes("test_user")) {
    return falha(409, "Não foi possível confirmar a conta de teste. Nada foi enviado.");
  }
  const pergunta = await ler(`/questions/${id}?api_version=4`);
  if (pergunta.status !== 200 || !pergunta.corpo) return falha(502, "Não foi possível conferir a pergunta. Nada foi enviado.");
  if (String(pergunta.corpo.seller_id) !== CONTA_TESTE) return falha(409, "A pergunta não é da conta de teste. Nada foi enviado.");
  if (pergunta.corpo.status !== "UNANSWERED") return falha(409, "Esta pergunta não está mais aguardando resposta. Nada foi enviado.");

  const envio = await enviar("/answers", { question_id: id, text: resposta });
  if (envio.status === 200 || envio.status === 201) return { status: 200, corpo: { estado: "enviada" } };

  const recusada = envio.status >= 400 && envio.status < 500 && envio.status !== 408 && envio.status !== 409;
  const motivo = recusada ? texto(envio.corpo?.message) : "";
  return { status: 200, corpo: { estado: recusada ? "recusada" : "sem_resposta", motivo } };
}

export async function tratarPerguntas({ env, banco, buscar, pedido, agora = Date.now() }) {
  if (!["listar", "responder"].includes(pedido?.acao)) return falha(400, "Pedido inválido.");

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de ver as perguntas.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });
  const enviar = (caminho, corpo) => chamar(buscar, caminho, {
    method: "POST",
    headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(corpo)
  }, TEMPO_ENVIO_MS);

  return pedido.acao === "listar" ? listar({ banco, ler, pedido }) : responder({ ler, enviar, pedido });
}
