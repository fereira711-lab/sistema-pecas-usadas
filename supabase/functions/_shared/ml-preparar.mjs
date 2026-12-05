// Preparação do anúncio: categoria, campos exigidos por ela e listas de veículos. Só leitura no Mercado Livre
// (GET; a lista de veículos é um POST que também só lê).
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const CATEGORIA_VALIDA = /^MLB\d+$/;
// O painel do vendedor trava o título em 60 caracteres, mesmo quando a categoria informa mais (visto na Vitrine).
const MAX_TITULO_PAINEL = 60;
const TIPOS_ANUNCIO = { gold_pro: "Premium", gold_special: "Clássico", free: "Grátis" };
const DOMINIO_VEICULOS = "MLB-CARS_AND_VANS";
const ID_VEICULO = /^\d+$/;
// Anos lidos de uma vez para montar a tabela de versões (uma leitura por ano).
const MAX_ANOS = 15;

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

// Escondidos pelo Mercado Livre, mas que a pessoa precisa preencher: código universal e o motivo de não ter.
const ESCONDIDOS_VISIVEIS = new Set(["GTIN", "EMPTY_GTIN_REASON"]);
// Preenchidos pelo sistema (condição e código da peça) ou deixados para a etapa de embalagem.
const FORA_DA_FICHA = /^(ITEM_CONDITION|SELLER_SKU|TOTAL_WEIGHT|SELLER_PACKAGE_.*)$/;

function lerAtributo(item) {
  const atributo = {
    id: item.id,
    nome: texto(item.name) || item.id,
    tipo: texto(item.value_type),
    valores: valoresDe(item).slice(0, 300),
    // Marcas do Mercado Livre: pode ser exigido conforme o caso, exigido em peça nova, aceita vários valores.
    ...(item.tags?.conditional_required ? { condicional: true } : {}),
    ...(item.tags?.new_required ? { novo: true } : {}),
    ...(item.tags?.multivalued ? { multiplo: true } : {})
  };
  if (atributo.tipo !== "number_unit") return atributo;
  const unidades = (Array.isArray(item.allowed_units) ? item.allowed_units : []).map(unidade => texto(unidade?.name)).filter(Boolean);
  return { ...atributo, unidades, unidadePadrao: texto(item.default_unit) };
}

// Garantia aceita pela categoria. null = não foi possível ler: a tela não oferece o campo.
export function lerGarantia(lista) {
  if (!Array.isArray(lista)) return null;
  const tipos = valoresDe(lista.find(item => item?.id === "WARRANTY_TYPE"));
  const prazo = lista.find(item => item?.id === "WARRANTY_TIME");
  const unidades = (Array.isArray(prazo?.allowed_units) ? prazo.allowed_units : []).map(unidade => texto(unidade?.name)).filter(Boolean);
  return tipos.length ? { tipos, unidades } : null;
}

// Ficha da categoria: o que ela exige e o que aceita. A condição tem campo próprio e vem da peça.
export function lerAtributos(lista) {
  const atributos = lista.filter(item => texto(item?.id));
  const condicoes = valoresDe(atributos.find(item => item.id === "ITEM_CONDITION"));
  const editaveis = atributos.filter(item => !FORA_DA_FICHA.test(item.id) && !item.tags?.read_only);
  const obrigatorios = editaveis.filter(item => item.tags?.required === true).map(lerAtributo);
  const opcionais = editaveis
    .filter(item => item.tags?.required !== true && (!item.tags?.hidden || ESCONDIDOS_VISIVEIS.has(item.id)))
    .map(lerAtributo);
  // O motivo de não ter código acompanha o código quando ele pode ser exigido.
  if (opcionais.some(item => item.id === "GTIN" && item.condicional)) {
    opcionais.filter(item => item.id === "EMPTY_GTIN_REASON").forEach(item => { item.condicional = true; });
  }
  return { condicoes, obrigatorios, opcionais };
}

export async function detalharCategoria(ler, categoriaId, contaId) {
  const [categoria, atributos, tipos, termos] = await Promise.all([
    ler(`/categories/${categoriaId}`),
    ler(`/categories/${categoriaId}/attributes`),
    ler(`/users/${contaId}/available_listing_types?category_id=${categoriaId}`),
    ler(`/categories/${categoriaId}/sale_terms`)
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
        maxTitulo: Math.min(Number(ajustes.max_title_length) || MAX_TITULO_PAINEL, MAX_TITULO_PAINEL),
        maxFotos: Number(ajustes.max_pictures_per_item) || null
      },
      tiposAnuncio,
      garantia: termos.status === 200 ? lerGarantia(termos.corpo) : null,
      ...lerAtributos(atributos.corpo)
    }
  };
}

// Valores oficiais de uma característica do veículo, filtrados pelo que já foi escolhido. null = não foi lido.
async function valoresDoVeiculo(enviar, atributo, escolhidos) {
  const conhecidos = Object.entries(escolhidos).filter(([, valor]) => valor).map(([id, valor]) => ({ id, value_id: valor }));
  const resposta = await enviar(`/catalog_domains/${DOMINIO_VEICULOS}/attributes/${atributo}/top_values`,
    conhecidos.length ? { known_attributes: conhecidos } : null);
  if (resposta.status !== 200 || !Array.isArray(resposta.corpo)) return { status: resposta.status, valores: null };
  const valores = resposta.corpo
    .map(item => ({ id: String(item?.id ?? "").trim(), nome: texto(item?.name) }))
    .filter(item => ID_VEICULO.test(item.id) && item.nome);
  return { status: 200, valores };
}

const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });

// Cascata como no painel do Mercado Livre: marcas, modelos, anos e motores, e a tabela de versões por ano.
async function listarVeiculos(enviar, { marca, modelo, motor, anos }) {
  if (!anos.length) {
    const [atributo, escolhidos] = !marca ? ["BRAND", {}] : !modelo ? ["MODEL", { BRAND: marca }] : ["VEHICLE_YEAR", { BRAND: marca, MODEL: modelo }];
    const lista = await valoresDoVeiculo(enviar, atributo, escolhidos);
    if (!lista.valores) return falhaDoMercadoLivre(lista.status);
    if (!marca) return { status: 200, corpo: { marcas: lista.valores.sort(porNome) } };
    if (!modelo) return { status: 200, corpo: { modelos: lista.valores.sort(porNome) } };
    const motores = await valoresDoVeiculo(enviar, "ENGINE", escolhidos);
    return { status: 200, corpo: { anos: lista.valores.sort((a, b) => porNome(b, a)), motores: motores.valores?.sort(porNome) ?? null } };
  }

  const versoes = [];
  // Uma leitura por vez, para não estourar o limite de chamadas do aplicativo.
  for (const ano of anos) {
    const lista = await valoresDoVeiculo(enviar, "SHORT_VERSION", { BRAND: marca, MODEL: modelo, VEHICLE_YEAR: ano, ENGINE: motor });
    if (lista.status === 401) return falhaDoMercadoLivre(401);
    versoes.push({ ano, versoes: lista.valores?.sort(porNome) ?? null });
  }
  return { status: 200, corpo: { porAno: versoes } };
}

// null = pedido inválido.
function lerEscolhaDeVeiculo(pedido) {
  const escolha = { marca: texto(pedido.marca), modelo: texto(pedido.modelo), motor: texto(pedido.motor), anos: pedido.anos ?? [] };
  const ids = [escolha.marca, escolha.modelo, escolha.motor].filter(Boolean);
  if (!Array.isArray(escolha.anos) || escolha.anos.length > MAX_ANOS) return null;
  if (![...ids, ...escolha.anos].every(id => typeof id === "string" && ID_VEICULO.test(id))) return null;
  if ((escolha.modelo && !escolha.marca) || (escolha.anos.length && !escolha.modelo)) return null;
  return escolha;
}

export async function prepararAnuncio({ env, banco, buscar, pedido, agora = Date.now() }) {
  const titulo = texto(pedido?.titulo);
  const categoriaId = texto(pedido?.categoriaId);

  const veiculo = pedido?.acao === "veiculos" ? lerEscolhaDeVeiculo(pedido) : null;

  if (pedido?.acao === "categorias") {
    if (titulo.length < 3 || titulo.length > 120) return falha(400, "Informe um título de 3 a 120 caracteres.");
  } else if (pedido?.acao === "veiculos") {
    if (!veiculo) return falha(400, "Pedido inválido.");
  } else if (pedido?.acao !== "categoria" || !CATEGORIA_VALIDA.test(categoriaId)) {
    return falha(400, "Pedido inválido.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de preparar o anúncio.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });
  if (veiculo) {
    // POST de leitura: o único caminho usado é o de valores das características de veículo.
    const consultar = (caminho, corpo) => chamar(buscar, caminho, {
      method: "POST",
      headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
      ...(corpo ? { body: JSON.stringify(corpo) } : {})
    });
    return listarVeiculos(consultar, veiculo);
  }
  return pedido.acao === "categorias" ? sugerirCategorias(ler, titulo) : detalharCategoria(ler, categoriaId, CONTA_TESTE);
}
