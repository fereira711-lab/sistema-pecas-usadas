// Preparação do anúncio: sugestão de categoria e campos exigidos por ela. Só leitura (GET) no Mercado Livre.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const CATEGORIA_VALIDA = /^MLB\d+$/;
// O painel do vendedor trava o título em 60 caracteres, mesmo quando a categoria informa mais (visto na Vitrine).
const MAX_TITULO_PAINEL = 60;
const TIPOS_ANUNCIO = { gold_pro: "Premium", gold_special: "Clássico", free: "Grátis" };

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro) {
  return { status, corpo: { erro } };
}

function falhaDoMercadoLivre(status) {
  if (status === 401) return falha(409, "O Mercado Livre recusou a autorização. Conecte a conta de novo.");
  return falha(502, "O Mercado Livre não respondeu. Nada foi conferido; tente de novo.");
}

async function sugerirCategorias(ler, titulo) {
  const resposta = await ler(`/sites/MLB/domain_discovery/search?${new URLSearchParams({ q: titulo, limit: "5" })}`);
  if (resposta.status !== 200 || !Array.isArray(resposta.corpo)) return falhaDoMercadoLivre(resposta.status);

  const vistas = new Set();
  const categorias = [];
  for (const item of resposta.corpo) {
    const id = texto(item?.category_id);
    const nome = texto(item?.category_name);
    if (!CATEGORIA_VALIDA.test(id) || !nome || vistas.has(id)) continue;
    vistas.add(id);
    categorias.push({ id, nome, dominio: texto(item.domain_name) });
  }
  return { status: 200, corpo: { categorias } };
}

function valoresDe(atributo) {
  return (Array.isArray(atributo?.values) ? atributo.values : [])
    .map(valor => ({ id: texto(valor?.id), nome: texto(valor?.name) }))
    .filter(valor => valor.id && valor.nome);
}

// Campos que a categoria exige. A condição tem campo próprio e vem da peça.
export function lerAtributos(lista) {
  const atributos = lista.filter(item => texto(item?.id));
  const condicoes = valoresDe(atributos.find(item => item.id === "ITEM_CONDITION"));
  const obrigatorios = atributos
    .filter(item => item.id !== "ITEM_CONDITION" && item.tags?.required === true && !item.tags?.read_only)
    .map(item => ({
      id: item.id,
      nome: texto(item.name) || item.id,
      tipo: texto(item.value_type),
      valores: valoresDe(item).slice(0, 300)
    }));
  return { condicoes, obrigatorios };
}

export async function detalharCategoria(ler, categoriaId, contaId) {
  const [categoria, atributos, tipos] = await Promise.all([
    ler(`/categories/${categoriaId}`),
    ler(`/categories/${categoriaId}/attributes`),
    ler(`/users/${contaId}/available_listing_types?category_id=${categoriaId}`)
  ]);
  if (categoria.status !== 200 || !categoria.corpo) return falhaDoMercadoLivre(categoria.status);
  if (atributos.status !== 200 || !Array.isArray(atributos.corpo)) return falhaDoMercadoLivre(atributos.status);

  if (tipos.status !== 200 || !Array.isArray(tipos.corpo?.available)) return falhaDoMercadoLivre(tipos.status);

  const tiposAnuncio = tipos.corpo.available
    .map(item => texto(item?.id))
    .filter(id => TIPOS_ANUNCIO[id])
    .map(id => ({ id, nome: TIPOS_ANUNCIO[id] }));
  const ajustes = categoria.corpo.settings || {};
  const caminho = (categoria.corpo.path_from_root || []).map(no => texto(no?.name)).filter(Boolean);
  const folha = Array.isArray(categoria.corpo.children_categories) && categoria.corpo.children_categories.length === 0;

  return {
    status: 200,
    corpo: {
      categoria: {
        id: categoriaId,
        caminho,
        aceitaAnuncio: folha && ajustes.listing_allowed === true && ajustes.status === "enabled",
        maxTitulo: Math.min(Number(ajustes.max_title_length) || MAX_TITULO_PAINEL, MAX_TITULO_PAINEL)
      },
      tiposAnuncio,
      ...lerAtributos(atributos.corpo)
    }
  };
}

export async function prepararAnuncio({ env, banco, buscar, pedido, agora = Date.now() }) {
  const titulo = texto(pedido?.titulo);
  const categoriaId = texto(pedido?.categoriaId);

  if (pedido?.acao === "categorias") {
    if (titulo.length < 3 || titulo.length > 120) return falha(400, "Informe um título de 3 a 120 caracteres.");
  } else if (pedido?.acao !== "categoria" || !CATEGORIA_VALIDA.test(categoriaId)) {
    return falha(400, "Pedido inválido.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de preparar o anúncio.");
  }

  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: { Authorization: `Bearer ${conexao.access_token}` } });
  return pedido.acao === "categorias" ? sugerirCategorias(ler, titulo) : detalharCategoria(ler, categoriaId, CONTA_TESTE);
}
