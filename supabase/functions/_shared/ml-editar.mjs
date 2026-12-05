// Edição das outras partes de um anúncio publicado: título, fotos, características, venda e envio.
// Aqui só se confere o pedido e se montam as escritas; quem envia e relê é ml-anuncio.mjs.
// Só entra o que a pessoa mudou, e só se o anúncio continua como estava na leitura que ela viu.
// Condição, embalagem e fotos novas vêm da peça no banco, não da tela.
import { CONTA_TESTE } from "./ml-regras.mjs";
import { detalharCategoria } from "./ml-preparar.mjs";
import { CONDICOES, NAO_SE_APLICA, atributo, fotosDaPeca, montarEmbalagem, montarGarantia } from "./ml-publicar.mjs";

const MAX_TITULO = 60;
const MAX_FOTOS = 30;
const MAX_VALOR = 255;
const EMBALAGEM = /^SELLER_PACKAGE_/;
const SECOES = ["titulo", "fotos", "caracteristicas", "venda"];

const texto = valor => (typeof valor === "string" ? valor.trim() : "");
const lista = valor => (Array.isArray(valor) ? valor : []);
const igual = (a, b) => texto(a).toLowerCase().replaceAll(/\s+/g, " ") === texto(b).toLowerCase().replaceAll(/\s+/g, " ");
const erro = (mensagem, status = 409) => ({ status, erro: mensagem });
const MUDOU = parte => erro(`${parte} no Mercado Livre mudou. Atualize antes de salvar. Nada foi enviado.`);

// Valor de uma característica como a tela trabalha: "-1" = não se aplica; "" = sem valor.
function valorDoAtributo(item) {
  if (!item) return "";
  if (String(item.value_id ?? "") === "-1") return "-1";
  const varios = lista(item.values).map(valor => texto(valor?.name)).filter(Boolean);
  return varios.length > 1 ? varios.join(", ") : texto(item.value_name);
}

// Vários valores vão num texto separado por vírgula; a ordem de volta não importa.
const conjunto = valor => texto(valor).toLowerCase().split(",").map(parte => parte.trim()).filter(Boolean).sort().join("|");

const atributoDoItem = (item, id) => lista(item.attributes).find(linha => linha?.id === id);

function lerGarantiaDoItem(item) {
  const termo = id => lista(item.sale_terms).find(linha => linha?.id === id);
  const [numero = "", ...unidade] = texto(termo("WARRANTY_TIME")?.value_name).split(" ");
  const tipoNome = texto(termo("WARRANTY_TYPE")?.value_name);
  const prazo = texto(termo("WARRANTY_TIME")?.value_name);
  return {
    tipo: String(termo("WARRANTY_TYPE")?.value_id ?? ""),
    prazo: numero,
    unidade: unidade.join(" "),
    texto: [tipoNome, prazo].filter(Boolean).join(", ")
  };
}

// O que a tela de edição precisa saber do anúncio como está agora.
export function lerCampos(item) {
  return {
    // Em anúncio de produto do vendedor o que se edita é o nome da família; o título nasce dele.
    titulo: texto(item.family_name) || texto(item.title),
    vendidos: Number.isInteger(item.sold_quantity) ? item.sold_quantity : null,
    categoriaId: texto(item.category_id),
    tipo: texto(item.listing_type_id),
    fotos: lista(item.pictures).map(foto => ({ id: texto(foto?.id), url: texto(foto?.secure_url) || texto(foto?.url).replace(/^http:/, "https:") })),
    atributos: Object.fromEntries(lista(item.attributes).filter(linha => texto(linha?.id)).map(linha => [linha.id, valorDoAtributo(linha)])),
    condicaoId: String(atributoDoItem(item, "ITEM_CONDITION")?.value_id ?? ""),
    garantia: lerGarantiaDoItem(item),
    retirada: typeof item.shipping?.local_pick_up === "boolean" ? (item.shipping.local_pick_up ? "sim" : "nao") : ""
  };
}

// Os mesmos dados no retrato que o histórico compara. O que não veio na leitura fica de fora.
export function retratoDosCampos(item) {
  const campos = lerCampos(item);
  const condicao = texto(atributoDoItem(item, "ITEM_CONDITION")?.value_name);
  const caracteristicas = lista(item.attributes).filter(linha => texto(linha?.id))
    .map(linha => [linha.id, texto(linha.name) || linha.id, valorDoAtributo(linha) === "-1" ? "Não se aplica" : valorDoAtributo(linha)])
    .sort((a, b) => a[0].localeCompare(b[0]));
  return {
    ...(campos.tipo ? { tipo: campos.tipo } : {}),
    ...(Array.isArray(item.sale_terms) ? { garantia: campos.garantia.texto || "Não informada" } : {}),
    ...(campos.retirada ? { retirada: campos.retirada } : {}),
    ...(condicao ? { condicao } : {}),
    ...(Array.isArray(item.attributes) ? { caracteristicas } : {})
  };
}

// As partes pedidas, já com o formato conferido. null = o pedido não mexe nelas.
export function lerSecoes(pedido) {
  const secoes = {};
  if (typeof pedido.titulo === "string") {
    const titulo = texto(pedido.titulo);
    if (titulo.length < 3 || titulo.length > MAX_TITULO) return { erro: `O título precisa ter de 3 a ${MAX_TITULO} caracteres.` };
    if (!/teste/i.test(titulo)) return { erro: "Nesta fase o título precisa conter a palavra teste." };
    secoes.titulo = titulo;
  }
  if (pedido.fotos !== undefined) {
    const fotos = lista(pedido.fotos).map(foto => (texto(foto?.id) ? { id: texto(foto.id) } : { source: texto(foto?.source) }));
    if (!fotos.length) return { erro: "O anúncio precisa de ao menos uma foto." };
    if (fotos.length > MAX_FOTOS || fotos.some(foto => !foto.id && !foto.source)) return { erro: "Lista de fotos inválida." };
    if (new Set(fotos.map(foto => foto.id || foto.source)).size !== fotos.length) return { erro: "Há foto repetida." };
    secoes.fotos = fotos;
  }
  if (pedido.caracteristicas) {
    const atributos = pedido.caracteristicas.atributos || {};
    if (Object.values(atributos).some(valor => typeof valor !== "string" || valor.length > MAX_VALOR)) return { erro: `Há característica inválida ou com mais de ${MAX_VALOR} caracteres.` };
    secoes.caracteristicas = { atributos, condicao: pedido.caracteristicas.condicao === true };
  }
  if (pedido.venda) {
    const { tipo, garantia, retirada, embalagem } = pedido.venda;
    if (retirada !== undefined && !["sim", "nao"].includes(retirada)) return { erro: "Informe se oferece retirada." };
    secoes.venda = { tipo: texto(tipo), garantia: texto(garantia?.tipo) ? garantia : null, retirada, embalagem: embalagem === true };
  }
  return SECOES.some(secao => secoes[secao] !== undefined) ? secoes : null;
}

// Confere tudo antes da primeira escrita e devolve os passos, na ordem. { erro } = nada deve sair.
export async function montarPassos({ secoes, item, conferido = {}, caminho, ler, banco, pecaId, env }) {
  const campos = lerCampos(item);
  const passos = [];
  const passo = (corpo, conferiu, feito, metodo = "PUT", destino = caminho) => passos.push({ corpo, conferiu, feito, metodo, destino });
  const semVendas = campos.vendidos === 0;
  let peca = null;
  const lerPeca = async () => (peca ??= await banco.lerPecaParaAnuncio(pecaId));
  let categoria = null;
  const lerCategoria = async () => {
    categoria ??= await detalharCategoria(ler, campos.categoriaId, CONTA_TESTE);
    return categoria.status === 200 ? categoria.corpo : null;
  };
  const SEM_CATEGORIA = erro("Não foi possível ler a categoria no Mercado Livre. Nada foi enviado.", 502);

  if (secoes.titulo && secoes.titulo !== campos.titulo) {
    if (texto(conferido.titulo) !== campos.titulo) return MUDOU("O título");
    if (!semVendas) return erro("O Mercado Livre trava o título depois da primeira venda. Nada foi enviado.");
    const familia = Boolean(texto(item.family_name));
    passo(familia ? { family_name: secoes.titulo } : { title: secoes.titulo },
      lido => igual(familia ? lido.family_name : lido.title, secoes.titulo), "Título alterado.", "PUT", familia ? `${caminho}/family_name` : caminho);
  }

  if (secoes.fotos) {
    const atuais = campos.fotos.map(foto => foto.id);
    const iguais = secoes.fotos.length === atuais.length && secoes.fotos.every((foto, indice) => foto.id === atuais[indice]);
    if (!iguais) {
      if (lista(conferido.fotos).join(",") !== atuais.join(",")) return MUDOU("As fotos");
      if (secoes.fotos.some(foto => foto.id && !atuais.includes(foto.id))) return erro("Há foto que não é deste anúncio. Nada foi enviado.");
      const novas = secoes.fotos.filter(foto => foto.source);
      if (novas.length) {
        const daPeca = fotosDaPeca((await lerPeca()) || {});
        const doSistema = foto => foto.startsWith(`${env.SUPABASE_URL}/storage/v1/object/public/`);
        if (!novas.every(foto => daPeca.includes(foto.source) && doSistema(foto.source))) return erro("Foto nova precisa estar salva na peça. Nada foi enviado.");
      }
      const ajustes = await ler(`/categories/${campos.categoriaId}`);
      const maximo = Number(ajustes.corpo?.settings?.max_pictures_per_item) || null;
      if (maximo && secoes.fotos.length > maximo) return erro(`Esta categoria aceita no máximo ${maximo} fotos. Nada foi enviado.`);
      passo({ pictures: secoes.fotos }, lido => {
        const depois = lista(lido.pictures);
        return depois.length === secoes.fotos.length && secoes.fotos.every((foto, indice) => !foto.id || depois[indice]?.id === foto.id);
      }, "Fotos atualizadas.");
    }
  }

  if (secoes.caracteristicas) {
    const detalhes = await lerCategoria();
    if (!detalhes) return SEM_CATEGORIA;
    const exigidos = new Set(detalhes.obrigatorios.map(campo => campo.id));
    const conhecidos = [...detalhes.obrigatorios, ...detalhes.opcionais].filter(campo => !EMBALAGEM.test(campo.id));
    const envio = [];
    for (const campo of conhecidos) {
      const novo = secoes.caracteristicas.atributos[campo.id];
      if (novo === undefined) continue;
      const atual = campos.atributos[campo.id] ?? "";
      const valor = texto(novo);
      if (valor === atual) continue;
      if (texto(conferido.atributos?.[campo.id]) !== atual) return MUDOU(`${campo.nome}`);
      if (exigidos.has(campo.id) && (!valor || valor === "-1")) return erro(`Preencha ${campo.nome}. Nada foi enviado.`, 400);
      if (valor === "-1") envio.push({ id: campo.id, ...NAO_SE_APLICA });
      else if (valor) envio.push(atributo(campo, valor));
      else envio.push({ id: campo.id, value_id: null, value_name: null });
    }
    if (secoes.caracteristicas.condicao) {
      const nova = CONDICOES[(await lerPeca())?.condicao];
      if (!nova) return erro("A peça está sem condição. Nada foi enviado.");
      if (nova !== campos.condicaoId) {
        if (String(conferido.condicaoId ?? "") !== campos.condicaoId) return MUDOU("A condição");
        if (!semVendas) return erro("O Mercado Livre trava a condição depois da primeira venda. Nada foi enviado.");
        if (detalhes.condicoes.length && !detalhes.condicoes.some(opcao => opcao.id === nova)) return erro("A categoria não aceita a condição da peça. Nada foi enviado.");
        envio.push({ id: "ITEM_CONDITION", value_id: nova });
      }
    }
    if (envio.length) {
      passo({ attributes: envio }, lido => envio.every(pedido => {
        const depois = atributoDoItem(lido, pedido.id);
        if (pedido.value_id) return String(depois?.value_id ?? "") === pedido.value_id;
        if (pedido.value_name && conhecidos.some(campo => campo.id === pedido.id && campo.multiplo)) return conjunto(valorDoAtributo(depois)) === conjunto(pedido.value_name);
        if (pedido.value_name) return igual(depois?.value_name, pedido.value_name);
        return !valorDoAtributo(depois);
      }), "Características alteradas.");
    }
  }

  if (secoes.venda) {
    const { tipo, garantia, retirada, embalagem } = secoes.venda;
    if (garantia) {
      const detalhes = await lerCategoria();
      if (!detalhes) return SEM_CATEGORIA;
      const montada = montarGarantia(detalhes.garantia, garantia);
      if (montada?.erro) return erro(`${montada.erro} Nada foi enviado.`, 400);
      const [tipoNovo, prazoNovo] = [montada.termos[0].value_id, montada.termos[1]?.value_name || ""];
      const confere = lido => {
        const depois = lerGarantiaDoItem(lido);
        return depois.tipo === tipoNovo && igual([depois.prazo, depois.unidade].filter(Boolean).join(" "), prazoNovo);
      };
      if (!confere(item)) {
        if (texto(conferido.garantia) !== campos.garantia.texto) return MUDOU("A garantia");
        passo({ sale_terms: montada.termos }, confere, "Garantia alterada.");
      }
    }
    if (retirada && retirada !== campos.retirada) {
      if (texto(conferido.retirada) !== campos.retirada) return MUDOU("A retirada");
      passo({ shipping: { local_pick_up: retirada === "sim" } }, lido => lido.shipping?.local_pick_up === (retirada === "sim"), "Retirada alterada.");
    }
    if (embalagem) {
      const medidas = montarEmbalagem((await lerPeca())?.embalagem);
      if (!medidas?.length) return erro("Complete as medidas e o peso da embalagem. Nada foi enviado.");
      const confere = lido => medidas.every(medida => igual(atributoDoItem(lido, medida.id)?.value_name, medida.value_name));
      if (!confere(item)) passo({ attributes: medidas }, confere, "Embalagem alterada.");
    }
    // O tipo vai por último: o Mercado Livre só deixa trocar uma vez.
    if (tipo && tipo !== campos.tipo) {
      if (texto(conferido.tipo) !== campos.tipo) return MUDOU("O tipo de anúncio");
      const detalhes = await lerCategoria();
      if (!detalhes) return SEM_CATEGORIA;
      if (!detalhes.tiposAnuncio.some(opcao => opcao.id === tipo)) return erro("Tipo de anúncio não disponível para esta categoria. Nada foi enviado.");
      passo({ id: tipo }, lido => lido.listing_type_id === tipo, "Tipo de anúncio alterado.", "POST", `${caminho}/listing_type`);
    }
  }

  return { passos };
}
