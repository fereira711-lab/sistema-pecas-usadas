// A decisão de uma pessoa sobre um pedido avisado: as unidades voltam ao estoque ("devolver"),
// continuam baixadas ("manter") ou o aviso de venda sem estoque é dispensado ("dispensar").
// Depois de devolver ou manter, o mesmo clique deixa o anúncio igual ao estoque.
import { consultarAnuncio } from "./ml-anuncio.mjs";

export const DECISOES = ["devolver", "manter", "dispensar"];
const FEITO = { devolver: "Unidades devolvidas ao estoque.", manter: "Estoque mantido.", dispensar: "Aviso dispensado." };

export async function decidirPedido(contexto) {
  const { banco, pedido, usuarioId = null } = contexto;
  const pecaId = Number(pedido?.pecaId);
  const id = Number(pedido?.pedido);
  const decisao = pedido?.acao;
  if (![pecaId, id].every(numero => Number.isInteger(numero) && numero > 0) || !DECISOES.includes(decisao)) {
    return { status: 400, corpo: { erro: "Pedido inválido." } };
  }

  const recusa = await banco.decidirPedido({ p_id: id, p_peca_id: pecaId, p_decisao: decisao, p_usuario: usuarioId });
  if (recusa) return { status: 409, corpo: { erro: recusa } };
  if (decisao === "dispensar") return { status: 200, corpo: { aviso: FEITO[decisao], ok: true } };

  // A decisão já está gravada: falha no anúncio não a desfaz, só é avisada.
  const resultado = await consultarAnuncio({ ...contexto, pedido: { pecaId, acao: "igualar" } }).catch(() => null);
  if (resultado?.status !== 200) {
    const motivo = resultado?.corpo?.erro || "Não foi possível acessar o Mercado Livre.";
    return { status: 200, corpo: { aviso: `${FEITO[decisao]} O anúncio não foi ajustado: ${motivo}`, ok: false } };
  }
  return { status: 200, corpo: { ...resultado.corpo, aviso: `${FEITO[decisao]} ${resultado.corpo.aviso || ""}`.trim() } };
}
