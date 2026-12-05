// Notas que o Mercado Livre dá a um anúncio: qualidade (o quanto está completo, com o que falta) e
// experiência de compra (problemas que os compradores tiveram). Só leitura: nada é gravado nem enviado.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const MAX_ITENS = 12;

const texto = valor => (typeof valor === "string" ? valor.replaceAll(/<[^>]*>/g, "").trim() : "");
const lista = valor => (Array.isArray(valor) ? valor : []);
const numero = valor => (typeof valor === "number" && Number.isFinite(valor) ? valor : null);
const semRepetir = itens => [...new Set(itens.filter(Boolean))].slice(0, MAX_ITENS);
const falha = (status, erro) => ({ status, corpo: { erro } });

const titulo = no => texto(no?.wordings?.title) || texto(no?.title?.text) || texto(no?.title) || texto(no?.key);

// Os objetivos pendentes mais detalhados: a regra, se houver; senão a variável ou o grupo.
function pendencias(nos) {
  return lista(nos).flatMap(no => {
    if (texto(no?.status).toUpperCase() !== "PENDING") return [];
    const dentro = pendencias(no.rules?.length ? no.rules : no.variables);
    return dentro.length ? dentro : [titulo(no)];
  });
}

export function lerQualidade(corpo) {
  const nota = numero(corpo?.score);
  if (nota === null) return null;
  return { nota: Math.round(nota), nivel: texto(corpo.level_wording) || texto(corpo.level), pendentes: semRepetir(pendencias(corpo.buckets)) };
}

export function lerExperiencia(corpo) {
  const nota = numero(corpo?.reputation?.value);
  if (nota === null) return null;
  const problemas = lista(corpo.metrics_details?.problems)
    .map(problema => titulo(problema.level_three) || titulo(problema.level_two) || titulo(problema));
  const textos = [...lista(corpo.subtitles)].sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0)).map(linha => texto(linha?.text));
  // -1 = o Mercado Livre ainda não tem dados.
  return { nota: nota < 0 ? null : Math.round(nota), nivel: texto(corpo.reputation.text), cor: texto(corpo.reputation.color).toLowerCase(), textos: semRepetir([...textos, ...problemas]) };
}

export async function consultarQualidade({ env, banco, buscar, pedido, agora = Date.now() }) {
  const pecaId = Number(pedido?.pecaId);
  if (!Number.isInteger(pecaId) || pecaId <= 0) return falha(400, "Pedido inválido.");
  const registro = await banco.lerAnuncioAtivo(pecaId, /^MLB\d+$/.test(String(pedido.itemId)) ? pedido.itemId : undefined);
  if (!registro || registro.estado !== "publicado" || !/^MLB\d+$/.test(String(registro.item_id))) {
    return falha(409, "Esta peça não tem anúncio publicado.");
  }
  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de consultar.");
  }
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: { Authorization: `Bearer ${conexao.access_token}` } });
  const item = await ler(`/items/${registro.item_id}`);
  if (item.status !== 200 || String(item.corpo?.seller_id) !== CONTA_TESTE) return falha(502, "Não foi possível ler o anúncio no Mercado Livre.");
  const produto = texto(item.corpo.user_product_id);

  // Anúncio de produto do vendedor pode responder só pelo endereço do produto.
  const consultar = async (caminhos, interpretar) => {
    let codigo = null;
    for (const caminho of caminhos.filter(Boolean)) {
      const resposta = await ler(caminho);
      const dados = resposta.status === 200 ? interpretar(resposta.corpo) : null;
      if (dados) return dados;
      codigo = resposta.status;
    }
    return { indisponivel: codigo };
  };

  const qualidade = await consultar([
    `/item/${registro.item_id}/performance`,
    produto && `/user-product/${produto}/performance`
  ], lerQualidade);
  const experiencia = await consultar([
    `/reputation/items/${registro.item_id}/purchase_experience/integrators?locale=pt_BR`,
    produto && `/reputation/user_products/${produto}/purchase_experience/integrators?locale=pt_BR`
  ], lerExperiencia);

  return { status: 200, corpo: { qualidade, experiencia } };
}
