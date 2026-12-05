// Anúncio já publicado: ler a situação, enviar a descrição que faltou, pausar, reativar, acompanhar o estoque
// e editar o anúncio (preço, descrição e, por ml-editar.mjs, título, fotos, características, venda e envio).
// Tudo parte de uma ação de uma pessoa: um clique, uma venda ou uma entrada de estoque ("sincronizar").
// A leitura não altera nada; cada escrita é uma tentativa, sem repetir. A descrição só sai quando o
// Mercado Livre confirma que o anúncio está sem ela. "sincronizar" deixa a quantidade igual ao estoque,
// pausa com estoque zerado e reativa só o que parou por falta de estoque. Se o anúncio já teve venda no
// Mercado Livre sem baixa no Pátio, aumentar exige o clique em "igualar". "segurar" (estoque a
// decidir) só reduz a quantidade ou pausa. "editar" só muda o que
// a pessoa alterou, e recusa se o anúncio mudou no Mercado Livre depois da leitura que ela viu.
// Uma peça pode ter vários anúncios: "itemId" escolhe um; sem ele, as ações de estoque valem para todos.
// Nunca encerra nem apaga.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";
import { linhaDeTentativa, linhasDeMudanca } from "./ml-historico.mjs";
import { lerCampos, lerSecoes, montarPassos, retratoDosCampos } from "./ml-editar.mjs";

const TEMPO_ENVIO_MS = 30 * 1000;
const MAX_DESCRICAO = 5000;
const ACOES = ["situacao", "descricao", "pausar", "reativar", "sincronizar", "igualar", "segurar", "editar"];
const DE_ESTOQUE = ["sincronizar", "igualar", "segurar"];
// De qual situação cada ação parte e aonde chega.
const MUDANCAS = {
  pausar: { de: "active", para: "paused", feito: "Anúncio pausado.", jaEsta: "O anúncio já está pausado.", outra: "Só um anúncio ativo pode ser pausado." },
  reativar: { de: "paused", para: "active", feito: "Anúncio reativado.", jaEsta: "O anúncio já está ativo.", outra: "Só um anúncio pausado pode ser reativado." }
};

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro) {
  return { status, corpo: { erro } };
}

function motivo(corpo) {
  const causa = (Array.isArray(corpo?.cause) ? corpo.cause : []).map(item => texto(item?.message)).find(Boolean);
  return causa || texto(corpo?.message) || "motivo não informado";
}

function textoDaDescricao(resposta) {
  return (texto(resposta.corpo?.plain_text) || texto(resposta.corpo?.text)).replaceAll("\r\n", "\n");
}

// O que a pessoa quer mudar, já conferido. "erro" explica por que nada pode ser enviado.
function lerEdicao(pedido) {
  const preco = pedido.preco === undefined || pedido.preco === null ? null : Math.round(Number(pedido.preco) * 100) / 100;
  const novoTexto = typeof pedido.descricao === "string" ? texto(pedido.descricao).replaceAll("\r\n", "\n") : null;
  if (preco !== null && !(Number.isFinite(preco) && preco > 0)) return { erro: "Informe um preço maior que zero." };
  if (novoTexto === "") return { erro: "A descrição não pode ficar vazia." };
  if (novoTexto && novoTexto.length > MAX_DESCRICAO) return { erro: `A descrição passa de ${MAX_DESCRICAO} caracteres.` };
  if (novoTexto && /<\/?[a-z][^>]*>/i.test(novoTexto)) return { erro: "A descrição deve ser só texto, sem HTML." };
  const secoes = lerSecoes(pedido);
  if (secoes?.erro) return secoes;
  if (preco === null && novoTexto === null && !secoes) return { erro: "Nada foi alterado." };
  return { preco, descricao: novoTexto, secoes };
}

// Automação de preço do Mercado Livre. 404 = não há; resposta que não permite afirmar = "indefinida".
function lerAutomacao(resposta) {
  if (resposta.status === 404) return { tem: "nao" };
  const corpo = resposta.status === 200 ? resposta.corpo : null;
  const regra = corpo?.item_rule?.rule_id ?? corpo?.rule_id;
  if (!corpo || !(corpo.status || regra || corpo.min_price)) return { tem: "indefinida" };
  const numero = valor => (typeof valor === "number" ? valor : null);
  return { tem: "sim", status: texto(corpo.status), minimo: numero(corpo.min_price), maximo: numero(corpo.max_price) };
}

// "sim", "nao" ou "indefinida" (resposta que não permite afirmar nada).
function temDescricao(resposta) {
  if (resposta.status === 404) return "nao";
  if (resposta.status !== 200 || !resposta.corpo) return "indefinida";
  return textoDaDescricao(resposta) ? "sim" : "nao";
}

export const codigoDoAnuncio = valor => (/^MLB\d+$/.test(texto(valor)) ? texto(valor) : undefined);

export async function consultarAnuncio(contexto) {
  const { banco, pedido } = contexto;
  const pecaId = Number(pedido?.pecaId);
  if (DE_ESTOQUE.includes(pedido?.acao) && !codigoDoAnuncio(pedido.itemId) && Number.isInteger(pecaId) && pecaId > 0) {
    const publicados = ((await banco.lerAnunciosDaPeca?.(pecaId)) || []).filter(linha => linha.estado === "publicado" && linha.item_id);
    if (publicados.length > 1) return emTodos(contexto, publicados);
  }
  return consultarUm(contexto);
}

// Um anúncio de cada vez; a falha de um não impede os outros.
async function emTodos(contexto, publicados) {
  const porAnuncio = [];
  let primeiraFalha = null;
  for (const { item_id: itemId } of publicados) {
    const resultado = await consultarUm({ ...contexto, pedido: { ...contexto.pedido, itemId } })
      .catch(() => falha(502, "Não foi possível ler o anúncio no Mercado Livre."));
    if (resultado.status === 200) porAnuncio.push({ itemId, ...resultado.corpo });
    else {
      primeiraFalha ??= resultado;
      porAnuncio.push({ itemId, ok: false, mudou: false, aviso: resultado.corpo.erro });
    }
  }
  if (porAnuncio.every(linha => !linha.situacao)) return primeiraFalha;
  return {
    status: 200,
    corpo: {
      porAnuncio: porAnuncio.map(({ itemId, situacao, ok, aviso }) => ({ itemId, situacao, ok, aviso })),
      aviso: porAnuncio.filter(linha => linha.aviso).map(linha => `${linha.itemId}: ${linha.aviso}`).join(" ") || null,
      ok: porAnuncio.every(linha => linha.ok !== false),
      mudou: porAnuncio.some(linha => linha.mudou),
      confirmarAumento: porAnuncio.some(linha => linha.confirmarAumento),
      historicoFalhou: porAnuncio.some(linha => linha.historicoFalhou)
    }
  };
}

async function consultarUm({ env, banco, buscar, pedido, usuarioId = null, agora = Date.now() }) {
  const pecaId = Number(pedido?.pecaId);
  const acao = pedido?.acao;
  if (!Number.isInteger(pecaId) || pecaId <= 0 || !ACOES.includes(acao)) return falha(400, "Pedido inválido.");
  const edicao = acao === "editar" ? lerEdicao(pedido) : null;
  if (edicao?.erro) return falha(400, edicao.erro);

  const registro = await banco.lerAnuncioAtivo(pecaId, codigoDoAnuncio(pedido.itemId));
  if (!registro || registro.estado !== "publicado" || !/^MLB\d+$/.test(texto(registro.item_id))) {
    return falha(409, "Esta peça não tem anúncio publicado.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de consultar.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });
  const caminho = `/items/${registro.item_id}`;

  let item = await ler(caminho);
  if (item.status !== 200 || !item.corpo) return falha(502, "Não foi possível ler o anúncio no Mercado Livre.");
  if (String(item.corpo.seller_id) !== CONTA_TESTE) return falha(409, "O anúncio não é da conta de teste.");

  const lida = await ler(`${caminho}/description`);
  let descricao = temDescricao(lida);
  let textoAtual = descricao === "sim" ? textoDaDescricao(lida) : "";
  // A leitura da automação nunca impede as outras ações.
  const automacao = lerAutomacao(await ler(`/pricing-automation/items/${registro.item_id}/automation`));
  let aviso = null;
  let ok = true;
  let mudou = false;

  // O retrato do anúncio como está agora: é o que fica gravado e o que o histórico compara.
  const retratar = () => ({
    status: texto(item.corpo.status),
    detalhes: Array.isArray(item.corpo.sub_status) ? item.corpo.sub_status.map(texto).filter(Boolean) : [],
    fotos: Array.isArray(item.corpo.pictures) ? item.corpo.pictures.length : 0,
    ...(Array.isArray(item.corpo.pictures) ? { fotosIds: item.corpo.pictures.map(foto => texto(foto?.id)) } : {}),
    titulo: texto(item.corpo.title),
    quantidade: Number.isInteger(item.corpo.available_quantity) ? item.corpo.available_quantity : null,
    preco: typeof item.corpo.price === "number" ? item.corpo.price : null,
    vendidos: Number.isInteger(item.corpo.sold_quantity) ? item.corpo.sold_quantity : null,
    descricao,
    ...(descricao === "indefinida" ? {} : { textoDescricao: textoAtual }),
    automacao,
    ...retratoDosCampos(item.corpo),
    alteradaEm: texto(item.corpo.last_updated),
    lidaEm: new Date(agora).toISOString()
  });

  // Mudança feita fora do Pátio é gravada logo na leitura, mesmo que o pedido seja recusado depois.
  const base = registro.resposta?.situacao;
  const inicial = retratar();
  let historicoFalhou = false;
  const anotar = async (montar, sobrepor = false) => {
    try {
      const linhas = await montar();
      if (linhas.length) await banco.registrarHistorico(linhas, sobrepor);
    } catch {
      historicoFalhou = true;
    }
  };
  if (base) await anotar(() => linhasDeMudanca({ registro, pecaId, antes: base, depois: inicial, base, origem: "mercado_livre", agora }));
  let escreveu = false;
  let respondeu = false; // A última escrita teve resposta clara (aceita ou recusada).

  // O dono do token é conferido no próprio Mercado Livre antes de qualquer escrita.
  const contaConfere = async () => {
    const dono = await ler("/users/me");
    return dono.status === 200 && String(dono.corpo?.id) === CONTA_TESTE && Boolean(dono.corpo.tags?.includes("test_user"));
  };
  const escrever = (metodo, destino, corpo) => {
    escreveu = true;
    return chamar(buscar, destino, {
      method: metodo,
      headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(corpo)
    }, TEMPO_ENVIO_MS);
  };

  // Uma escrita no anúncio. A situação vem da releitura, não da resposta do envio.
  const alterar = async (corpo, conferiu, feito, metodo = "PUT", destino = caminho) => {
    const envio = await escrever(metodo, destino, corpo);
    const relido = await ler(caminho);
    const lido = relido.status === 200 && Boolean(relido.corpo);
    item = lido ? relido : { status: relido.status, corpo: {} };
    ok = lido && conferiu(relido.corpo);
    respondeu = lido && envio.status >= 200 && envio.status < 500 && envio.status !== 408 && envio.status !== 409 && envio.status !== 429;
    mudou = mudou || ok;
    if (ok) aviso = feito;
    else if (lido && envio.status >= 400 && envio.status < 500 && envio.status !== 408 && envio.status !== 409) {
      aviso = `O Mercado Livre recusou: ${motivo(envio.corpo)}`;
    } else aviso = "A mudança não foi confirmada. Atualize a situação antes de tentar de novo.";
    return ok;
  };
  const SEM_CONTA = "Não foi possível confirmar a conta de teste. Nada foi enviado.";
  const lerSaldo = async () => (await banco.lerPecaParaAnuncio(pecaId))?.saldo ?? 0;
  const mudarSituacao = para => alterar({ status: MUDANCAS[para].para }, corpo => corpo.status === MUDANCAS[para].para, MUDANCAS[para].feito);
  const mudarQuantidade = quantidade => alterar({ available_quantity: quantidade }, corpo => corpo.available_quantity === quantidade,
    `Quantidade do anúncio ajustada para ${quantidade}.`);

  const mudanca = MUDANCAS[acao];
  if (mudanca) {
    const atual = texto(item.corpo.status);
    if (atual === mudanca.para) {
      aviso = mudanca.jaEsta;
    } else if (atual !== mudanca.de) {
      return falha(409, `${mudanca.outra} Nada foi enviado.`);
    } else {
      const saldo = acao === "reativar" ? await lerSaldo() : null;
      if (acao === "reativar" && saldo < 1) return falha(409, "A peça está sem estoque. Nada foi enviado.");
      if (!await contaConfere()) return falha(409, SEM_CONTA);
      const anunciada = item.corpo.available_quantity;
      // Reativar anuncia o que há no estoque: ajusta a quantidade antes.
      const ajustar = acao === "reativar" && anunciada !== saldo;
      if (!ajustar || await mudarQuantidade(saldo)) {
        // Repor a quantidade de um anúncio sem estoque pode reativá-lo sozinho.
        if (texto(item.corpo.status) === mudanca.para) aviso = mudanca.feito;
        else await mudarSituacao(acao);
      }
    }
  }

  // Anúncio que o próprio Pátio pausou por estoque zerado: só esse (ou o sem estoque no Mercado Livre)
  // volta a vender sozinho. Pausa feita à mão ou por outro motivo continua.
  const marcado = registro.resposta?.pausadoSemEstoque === true;
  let pausouSemEstoque = false;
  let confirmarAumento = false;
  const parouPorEstoque = corpo => {
    const detalhes = (Array.isArray(corpo.sub_status) ? corpo.sub_status : []).map(texto).filter(Boolean);
    const soEstoque = detalhes.every(detalhe => detalhe === "out_of_stock" || (marcado && detalhe === "paused_by_seller"));
    return soEstoque && (marcado || detalhes.includes("out_of_stock"));
  };

  // Estoque zerado: tenta deixar o anúncio com quantidade 0 (o Mercado Livre o pausa por falta de estoque).
  // Quando ele não aceita (depende do produto e do tipo de anúncio), vale só a pausa. Pausa feita à mão não é tocada.
  const podeZerar = () => {
    const atual = texto(item.corpo.status);
    return atual === "active" || (atual === "paused" && item.corpo.available_quantity > 0 && parouPorEstoque(item.corpo));
  };
  const zerar = async () => {
    const estavaAtivo = texto(item.corpo.status) === "active";
    if (await alterar({ available_quantity: 0 }, corpo => corpo.available_quantity === 0 && corpo.status === "paused",
      "Anúncio pausado sem estoque (quantidade 0).")) return estavaAtivo;
    // Sem resposta clara, nada mais é enviado agora.
    if (!respondeu) return false;
    if (texto(item.corpo.status) === "active") return mudarSituacao("pausar");
    if (texto(item.corpo.status) === "paused") {
      // Já não vende: a quantidade antiga fica guardada no Mercado Livre.
      ok = true;
      aviso = estavaAtivo ? MUDANCAS.pausar.feito : "";
      mudou = mudou || estavaAtivo;
      return estavaAtivo;
    }
    return false;
  };

  if (acao === "sincronizar" || acao === "igualar") {
    const atual = texto(item.corpo.status);
    const anunciada = item.corpo.available_quantity;
    const saldo = await lerSaldo();
    const conferirNoSite = motivoDaDuvida => { ok = false; aviso = `${motivoDaDuvida} Confira o anúncio no Mercado Livre.`; };

    if (atual === "closed") {
      // Encerrado não vende: nada a fazer.
      if (acao === "igualar") aviso = "O anúncio está encerrado. Nada foi enviado.";
    } else if (saldo <= 0) {
      if (podeZerar()) {
        if (!await contaConfere()) return falha(409, SEM_CONTA);
        pausouSemEstoque = await zerar();
      } else if (atual !== "paused") conferirNoSite("Estoque zerado e o anúncio não está ativo nem pausado.");
    } else if (!Number.isInteger(anunciada)) {
      conferirNoSite("Não foi possível ler a quantidade anunciada.");
    } else if (!["active", "paused"].includes(atual)) {
      if (anunciada !== saldo) conferirNoSite("A quantidade do anúncio é diferente do estoque.");
    } else if (acao === "sincronizar" && anunciada < saldo && item.corpo.sold_quantity > 0
      && item.corpo.sold_quantity > await banco.unidadesComPedido(registro.item_id)) {
      // Venda sem baixa no Pátio: subir sozinho poderia reoferecer o que já saiu.
      ok = false;
      confirmarAumento = true;
      aviso = `A quantidade não foi aumentada (anúncio ${anunciada}, estoque ${saldo}): há venda no Mercado Livre sem baixa no Pátio. Confira o estoque e use Igualar ao estoque.`;
    } else {
      const religar = atual === "paused" && parouPorEstoque(item.corpo);
      const ajustar = anunciada !== saldo;
      if ((ajustar || religar) && !await contaConfere()) return falha(409, SEM_CONTA);
      if ((!ajustar || await mudarQuantidade(saldo)) && religar) {
        const antes = ajustar ? aviso : "";
        // Repor a quantidade de um anúncio sem estoque pode reativá-lo sozinho.
        if (texto(item.corpo.status) === "active") aviso = MUDANCAS.reativar.feito;
        else await mudarSituacao("reativar");
        aviso = `${antes} ${aviso}`.trim();
      }
      if (acao === "igualar" && !ajustar && !religar) aviso = "O anúncio já está igual ao estoque. Nada foi enviado.";
    }
  }

  // Cancelamento sem decisão ou devolução a caminho: o Mercado Livre pode voltar a oferecer a unidade que ainda não voltou ao estoque.
  if (acao === "segurar" && texto(item.corpo.status) !== "closed") {
    const atual = texto(item.corpo.status);
    const anunciada = item.corpo.available_quantity;
    const saldo = await lerSaldo();
    const reduzir = saldo > 0 && ["active", "paused"].includes(atual) && Number.isInteger(anunciada) && anunciada > saldo;
    const pausar = saldo <= 0 && podeZerar();
    if (reduzir || pausar) {
      if (!await contaConfere()) return falha(409, SEM_CONTA);
      if (pausar) pausouSemEstoque = await zerar();
      else await mudarQuantidade(saldo);
    }
  }

  if (acao === "descricao") {
    const textoGravado = texto(registro.enviado?.descricao);
    if (!textoGravado) return falha(409, "Não há descrição gravada para este anúncio.");
    if (descricao === "indefinida") return falha(502, "Não foi possível conferir a descrição atual. Nada foi enviado.");

    if (descricao === "sim") {
      aviso = "O anúncio já tem descrição. Nada foi enviado.";
    } else {
      if (!await contaConfere()) return falha(409, "Não foi possível confirmar a conta de teste. Nada foi enviado.");
      const envio = await escrever("POST", `${caminho}/description`, { plain_text: textoGravado });
      const aceito = envio.status === 200 || envio.status === 201;
      descricao = aceito ? "sim" : "indefinida";
      if (aceito) textoAtual = textoGravado;
      ok = aceito;
      aviso = aceito ? "Descrição enviada." : "A descrição não foi confirmada. Atualize a situação antes de tentar de novo.";
    }
  }

  // O que a edição confirmou, para gravar junto da leitura.
  const confirmado = {};
  if (edicao) {
    const mudaPreco = edicao.preco !== null && edicao.preco !== item.corpo.price;
    const mudaTexto = edicao.descricao !== null && edicao.descricao !== textoAtual;
    if (!["active", "paused"].includes(texto(item.corpo.status))) return falha(409, "Só anúncio ativo ou pausado pode ser editado. Nada foi enviado.");
    if (mudaPreco && automacao.tem === "sim") {
      return falha(409, "Este anúncio tem automação de preço no Mercado Livre. Desative a automação lá para mudar o preço. Nada foi enviado.");
    }
    if (mudaPreco && Number(pedido.conferido?.preco) !== item.corpo.price) {
      return falha(409, "O preço no Mercado Livre mudou. Atualize antes de salvar. Nada foi enviado.");
    }
    if (mudaTexto && descricao === "indefinida") return falha(502, "Não foi possível conferir a descrição atual. Nada foi enviado.");
    if (mudaTexto && texto(pedido.conferido?.descricao).replaceAll("\r\n", "\n") !== textoAtual) {
      return falha(409, "A descrição no Mercado Livre mudou. Atualize antes de salvar. Nada foi enviado.");
    }
    let passos = [];
    if (edicao.secoes) {
      const montados = await montarPassos({ secoes: edicao.secoes, item: item.corpo, conferido: pedido.conferido, caminho, ler, banco, pecaId, env });
      if (montados.erro) return falha(montados.status, montados.erro);
      passos = montados.passos;
    }
    if (!mudaPreco && !mudaTexto && !passos.length) {
      aviso = "O anúncio já está assim. Nada foi enviado.";
    } else {
      if (!await contaConfere()) return falha(409, SEM_CONTA);
      const feitos = [];
      if (mudaPreco && await alterar({ price: edicao.preco }, corpo => corpo.price === edicao.preco, "Preço alterado.")) {
        confirmado.preco = edicao.preco;
        feitos.push(aviso);
      }
      // Um passo de cada vez: o primeiro que falhar para os seguintes.
      for (const passo of passos) {
        if (!ok) break;
        if (await alterar(passo.corpo, passo.conferiu, passo.feito, passo.metodo, passo.destino)) confirmado.anuncio = true;
        feitos.push(aviso);
      }
      aviso = feitos.join(" ") || aviso;
      // A descrição só sai se o preço não falhou: um problema de cada vez.
      if (mudaTexto && ok) {
        const existe = descricao === "sim";
        const envio = await escrever(existe ? "PUT" : "POST", `${caminho}/description${existe ? "?api_version=2" : ""}`, { plain_text: edicao.descricao });
        const relida = await ler(`${caminho}/description`);
        ok = temDescricao(relida) === "sim" && textoDaDescricao(relida) === edicao.descricao;
        descricao = temDescricao(relida);
        textoAtual = descricao === "sim" ? textoDaDescricao(relida) : "";
        if (ok) {
          mudou = true;
          confirmado.descricao = edicao.descricao;
          feitos.push("Descrição alterada.");
        } else if (envio.status >= 400 && envio.status < 500 && envio.status !== 408 && envio.status !== 409) {
          feitos.push(`O Mercado Livre recusou a descrição: ${motivo(envio.corpo)}`);
        } else feitos.push("A descrição não foi confirmada. Atualize antes de tentar de novo.");
        aviso = feitos.join(" ");
      } else if (mudaTexto) aviso = `${aviso} A descrição não foi enviada.`;
    }
  }

  const situacao = retratar();
  if (escreveu) {
    await anotar(() => linhasDeMudanca({ registro, pecaId, antes: inicial, depois: situacao, base, origem: "patio", usuarioId, agora }), true);
    if (!ok) await anotar(async () => [await linhaDeTentativa({ registro, pecaId, acao, aviso, usuarioId, agora })]);
  }

  const gravar = { atualizado_em: situacao.lidaEm };
  const pausadoSemEstoque = situacao.status === "paused" && (pausouSemEstoque || (marcado && acao !== "pausar"));
  if (!historicoFalhou || !base) gravar.resposta = { ...registro.resposta, situacao, pausadoSemEstoque };
  else if (pausadoSemEstoque !== marcado) gravar.resposta = { ...registro.resposta, pausadoSemEstoque };
  if (confirmado.preco !== undefined) gravar.preco = confirmado.preco;
  // O que mudou por passo vem da releitura, para a lista mostrar o tipo e a garantia atuais.
  const relido = confirmado.anuncio && item.status === 200;
  if (relido && situacao.titulo) gravar.titulo = situacao.titulo;
  if (confirmado.preco !== undefined || confirmado.descricao !== undefined || relido) {
    const anuncio = {
      ...(confirmado.preco !== undefined ? { price: confirmado.preco } : {}),
      ...(relido && item.corpo.listing_type_id ? { listing_type_id: item.corpo.listing_type_id } : {}),
      ...(relido && Array.isArray(item.corpo.sale_terms) ? { sale_terms: item.corpo.sale_terms } : {})
    };
    gravar.enviado = {
      ...registro.enviado,
      ...(confirmado.descricao !== undefined ? { descricao: confirmado.descricao } : {}),
      ...(Object.keys(anuncio).length ? { anuncio: { ...registro.enviado?.anuncio, ...anuncio } } : {})
    };
  }
  await banco.atualizarAnuncio(registro.id, gravar);

  const campos = item.status === 200 ? lerCampos(item.corpo) : null;
  return { status: 200, corpo: { situacao, aviso, ok, mudou, textoDescricao: textoAtual, campos, precoAlterado: confirmado.preco ?? null, confirmarAumento, historicoFalhou } };
}
