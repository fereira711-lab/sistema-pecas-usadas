// Histórico de um anúncio: o que mudou entre duas leituras. Sem dependências.

async function resumo(partes) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(partes.join("\u0000")));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

const situacaoEmTexto = leitura => [leitura.status, ...(leitura.detalhes || [])].filter(Boolean).join(":");

// Cada campo só é comparado quando as duas leituras sabem o valor: dúvida nunca vira mudança.
const CAMPOS = [
  ["status", leitura => (leitura.status ? situacaoEmTexto(leitura) : null)],
  ["preco", leitura => leitura.preco ?? null],
  ["quantidade", leitura => leitura.quantidade ?? null],
  ["titulo", leitura => leitura.titulo || null],
  ["fotos", leitura => (leitura.fotosIds ? leitura.fotosIds.length : null), leitura => leitura.fotosIds?.join(",")],
  ["descricao", leitura => (["sim", "nao"].includes(leitura.descricao) ? leitura.textoDescricao ?? null : null)],
  ["automacao", leitura => (["sim", "nao"].includes(leitura.automacao?.tem) ? [leitura.automacao.tem, leitura.automacao.status].filter(Boolean).join(":") : null)],
  ["tipo", leitura => leitura.tipo || null],
  ["garantia", leitura => leitura.garantia || null],
  ["retirada", leitura => leitura.retirada || null],
  ["condicao", leitura => leitura.condicao || null]
];

// Cada característica é [id, nome, valor]. A linha do histórico leva só as que mudaram.
function compararCaracteristicas(antes, depois) {
  if (!Array.isArray(antes.caracteristicas) || !Array.isArray(depois.caracteristicas)) return [];
  const [a, d] = [antes, depois].map(leitura => new Map(leitura.caracteristicas.map(([id, nome, valor]) => [id, { nome, valor }])));
  const mudadas = [...new Set([...a.keys(), ...d.keys()])].sort()
    // A condição tem linha própria.
    .filter(id => id !== "ITEM_CONDITION" && (a.get(id)?.valor || "") !== (d.get(id)?.valor || ""));
  if (!mudadas.length) return [];
  const escrever = lado => mudadas.map(id => `${(d.get(id) || a.get(id)).nome}: ${lado.get(id)?.valor || "(vazio)"}`).join("; ");
  const [textoAntes, textoDepois] = [escrever(a), escrever(d)];
  return [{ campo: "caracteristicas", antes: textoAntes, depois: textoDepois, assinatura: [textoAntes, textoDepois] }];
}

export function compararLeituras(antes, depois) {
  const campos = CAMPOS.flatMap(([campo, valor, assinatura = valor]) => {
    const [a, d] = [valor(antes), valor(depois)];
    if (a === null || d === null || assinatura(antes) === assinatura(depois)) return [];
    return [{ campo, antes: String(a), depois: String(d), assinatura: [String(assinatura(antes)), String(assinatura(depois))] }];
  });
  return [...campos, ...compararCaracteristicas(antes, depois)];
}

// "base" é a leitura que estava gravada: ela entra na chave, para o mesmo fato visto duas vezes
// (aviso e tela ao mesmo tempo) virar uma linha só.
export async function linhasDeMudanca({ registro, pecaId, antes, depois, base, origem, usuarioId = null, agora }) {
  const lidaEm = new Date(agora).toISOString();
  // A hora do Mercado Livre só vale se for posterior à leitura anterior; senão, é a hora em que se percebeu.
  const doMl = origem === "mercado_livre" && Date.parse(depois.alteradaEm) > Date.parse(base?.lidaEm);
  return Promise.all(compararLeituras(antes, depois).map(async mudanca => ({
    anuncio_id: registro.id,
    peca_id: pecaId,
    item_id: registro.item_id,
    evento: "mudanca",
    origem,
    campo: mudanca.campo,
    antes: mudanca.antes,
    depois: mudanca.depois,
    ocorrido_em: doMl ? depois.alteradaEm : lidaEm,
    hora_do_ml: doMl,
    usuario_id: usuarioId,
    // Mudança feita aqui não precisa de aviso.
    ...(origem === "patio" ? { visto_em: lidaEm } : {}),
    chave: await resumo([registro.item_id, mudanca.campo, ...mudanca.assinatura, base?.lidaEm || "primeira"])
  })));
}

export async function linhaDeTentativa({ registro, pecaId, acao, aviso, usuarioId = null, agora }) {
  const quando = new Date(agora).toISOString();
  return {
    anuncio_id: registro.id, peca_id: pecaId, item_id: registro.item_id, evento: "tentativa", origem: "patio",
    campo: acao, depois: aviso, ocorrido_em: quando, usuario_id: usuarioId, visto_em: quando,
    chave: await resumo([registro.item_id, "tentativa", acao, quando])
  };
}

// Venda ou cancelamento de um pedido, um registro por situação. Nada sobre o comprador.
export async function linhaDeVenda({ registro, pedido, item, agora }) {
  const situacao = String(pedido.status || "");
  const hora = situacao === "cancelled" ? pedido.last_updated || pedido.date_closed : pedido.date_closed || pedido.date_created;
  const quantidade = Number(item.quantity) || null;
  const unitario = Number(item.unit_price);
  return {
    anuncio_id: registro.id, peca_id: registro.peca_id, item_id: registro.item_id, evento: "venda", origem: "mercado_livre",
    campo: "pedido", depois: situacao, pedido_id: String(pedido.id), quantidade,
    valor: quantidade && unitario > 0 ? Math.round(unitario * quantidade * 100) / 100 : null,
    ocorrido_em: hora || new Date(agora).toISOString(), hora_do_ml: Boolean(hora),
    chave: await resumo([registro.item_id, "venda", String(pedido.id), situacao])
  };
}
