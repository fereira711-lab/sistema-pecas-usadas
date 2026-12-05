// Edição do anúncio: título, fotos, características, venda e envio. Cada parte guarda a leitura
// que preencheu seus campos, envia só o que mudou e pede confirmação. Quem confere e envia é o servidor.
(function () {
  const el = id => document.getElementById(id);
  const PARTES = ["titulo", "fotos", "caracteristicas", "venda", "envio"];
  const TODAS = ["preco", ...PARTES];
  const CONDICOES = { novo: "2230284", usado: "2230581", recondicionado: "2230582" };
  let contexto = null;
  // A leitura que preencheu cada parte; null = ainda não preenchida.
  const lidas = {};
  // Fotos na ordem em que vão: { id, url } do anúncio ou { source } da peça.
  let fotos = [];
  const categorias = new Map();
  let detalhes = null;
  let ultima = null;
  // Posição da foto sendo arrastada; null = nenhuma.
  let arrastando = null;
  let salvandoFotos = false;

  const escapar = valor => window.mlAnuncios.escapar(valor);
  const fator = campo => (campo.dataset.medida === "peso" ? 1000 : 1);
  const camposMedida = () => [...el("embalagemEdicao").querySelectorAll("[data-medida]")];
  const fotosDaPeca = peca => [peca.imagemUrl, ...(peca.fotosExtras || [])].filter(Boolean);
  const confirmar = linhas => window.confirm(["Salvar no Mercado Livre?", ...linhas].join("\n"));

  /* ---------- Título ---------- */
  function preencherTitulo(campos) {
    el("tituloEdicao").value = campos.titulo;
    const travado = campos.vendidos !== 0;
    el("tituloEdicao").disabled = travado;
    el("avisoTitulo").textContent = travado
      ? "O Mercado Livre trava o título depois da primeira venda."
      : "Nesta fase o título precisa conter a palavra teste.";
    contarTitulo();
  }

  function contarTitulo() {
    el("contagemTitulo").textContent = `${el("tituloEdicao").value.length}/60`;
  }

  const tituloNovo = () => {
    const novo = el("tituloEdicao").value.trim();
    return lidas.titulo && !el("tituloEdicao").disabled && novo && novo !== lidas.titulo.titulo ? novo : null;
  };

  /* ---------- Fotos ---------- */
  function desenharFotos(foco) {
    fotos = fotos.filter(Boolean);
    const item = (foto, indice) => `<li class="foto${indice === arrastando ? " foto--arrastando" : ""}" tabindex="0" data-indice="${indice}" aria-label="Foto ${indice + 1}. Setas mudam a ordem.">
        <img src="${escapar(foto.url || foto.source)}" alt="" draggable="false">
        <span class="foto__ordem${indice ? "" : " foto__ordem--capa"}">${indice ? indice + 1 : "Capa"}${foto.source ? " · nova" : ""}</span>
        <button type="button" class="foto__tirar" data-tirar="${indice}" aria-label="Tirar foto ${indice + 1}">×</button>
      </li>`;
    const nova = `<li><button type="button" class="foto foto--nova" data-nova${salvandoFotos ? " disabled" : ""}><strong>+</strong><span>Adicionar</span></button></li>`;
    el("fotosDoAnuncio").innerHTML = fotos.map(item).join("") + (lidas.fotos ? nova : "");
    const peca = contexto.obterPeca();
    const soltas = fotosDaPeca(peca).filter(url => !fotos.some(foto => foto.source === url));
    el("blocoFotosDaPeca").hidden = !soltas.length;
    el("resumoFotosDaPeca").textContent = `Fotos da peça fora do anúncio (${soltas.length})`;
    el("fotosDaPeca").innerHTML = soltas.map(url => `<li><button type="button" class="foto" data-incluir="${escapar(url)}" aria-label="Incluir no anúncio" title="Incluir no anúncio"><img src="${escapar(url)}" alt=""></button></li>`).join("");
    el("botaoSalvarFotos").disabled = !fotosNovas();
    if (foco !== undefined) el("fotosDoAnuncio").children[foco]?.focus();
  }

  function fotosNovas() {
    if (!lidas.fotos || !fotos.length) return null;
    const atuais = lidas.fotos.fotos;
    const iguais = fotos.length === atuais.length && fotos.every((foto, indice) => foto.id === atuais[indice].id);
    return iguais ? null : fotos.map(foto => (foto.id ? { id: foto.id } : { source: foto.source }));
  }

  function mexerNasFotos(evento) {
    if (evento.target.closest("[data-nova]")) {
      el("arquivoNovaFoto").click();
      return;
    }
    const botao = evento.target.closest("[data-tirar], [data-incluir]");
    if (!botao) return;
    const { tirar, incluir } = botao.dataset;
    if (incluir) fotos = [...fotos, { source: incluir }];
    else fotos = fotos.filter((_, indice) => indice !== Number(tirar));
    if (!fotos.length) contexto.avisar("O anúncio precisa de ao menos uma foto.");
    desenharFotos();
    conferir();
  }

  function mover(de, para) {
    if (para < 0 || para >= fotos.length || de === para) return false;
    fotos.splice(para, 0, ...fotos.splice(de, 1));
    return true;
  }

  // Arrastar com mouse ou dedo; no teclado, as setas.
  function ligarArraste() {
    const caixa = el("fotosDoAnuncio");
    caixa.addEventListener("pointerdown", evento => {
      const foto = evento.target.closest("[data-indice]");
      if (!foto || evento.button > 0 || evento.target.closest("[data-tirar]")) return;
      evento.preventDefault();
      arrastando = Number(foto.dataset.indice);
      foto.classList.add("foto--arrastando");
    });
    document.addEventListener("pointermove", evento => {
      if (arrastando === null) return;
      const alvo = document.elementFromPoint(evento.clientX, evento.clientY)?.closest("#fotosDoAnuncio [data-indice]");
      if (!alvo) return;
      const para = Number(alvo.dataset.indice);
      if (!mover(arrastando, para)) return;
      arrastando = para;
      desenharFotos();
    });
    const soltar = () => {
      if (arrastando === null) return;
      arrastando = null;
      desenharFotos();
    };
    document.addEventListener("pointerup", soltar);
    document.addEventListener("pointercancel", soltar);
    caixa.addEventListener("keydown", evento => {
      const foto = evento.target.closest("[data-indice]");
      const passo = { ArrowLeft: -1, ArrowRight: 1 }[evento.key];
      if (!foto || !passo) return;
      evento.preventDefault();
      const de = Number(foto.dataset.indice);
      if (mover(de, de + passo)) desenharFotos(de + passo);
    });
  }

  // Foto nova é salva primeiro na peça; ao anúncio ela só vai no botão de enviar.
  async function enviarArquivos() {
    const arquivos = [...el("arquivoNovaFoto").files];
    if (!arquivos.length) return;
    if (arquivos.some(arquivo => !arquivo.type.startsWith("image/"))) {
      contexto.avisar("Selecione apenas imagens.");
      return;
    }
    const peca = contexto.obterPeca();
    salvandoFotos = true;
    desenharFotos();
    try {
      for (const [indice, arquivo] of arquivos.entries()) {
        contexto.avisar(`Salvando foto ${indice + 1} de ${arquivos.length} na peça…`);
        const url = await window.supabaseService.uploadImagemPeca(arquivo, peca);
        const todas = [...fotosDaPeca(peca), url];
        await window.supabaseService.definirFotosPeca(peca.id, todas);
        [peca.imagemUrl, peca.fotosExtras] = [todas[0], todas.slice(1)];
        fotos = [...fotos, { source: url }];
      }
      contexto.avisar("Fotos salvas na peça. Falta enviar ao anúncio.", "success");
    } catch (erro) {
      console.error("Erro ao salvar a foto:", erro);
      contexto.avisar("Não foi possível salvar todas as fotos.");
    } finally {
      salvandoFotos = false;
      el("arquivoNovaFoto").value = "";
      desenharFotos();
    }
  }

  /* ---------- Características ---------- */
  const entradas = () => [...el("obrigatoriosEdicao").querySelectorAll("[data-atributo]"), ...el("opcionaisEdicao").querySelectorAll("[data-atributo]")];
  const unidadeDe = id => el("abaEditar").querySelector(`[data-unidade="${CSS.escape(id)}"]`);
  const dispensaDe = id => el("abaEditar").querySelector(`[data-nsa="${CSS.escape(id)}"]`);

  function valorNaTela(campo) {
    const id = campo.dataset.atributo;
    if (dispensaDe(id)?.checked) return "-1";
    const valor = campo.value.trim();
    return valor && unidadeDe(id) ? `${valor} ${unidadeDe(id).value}` : valor;
  }

  function escreverValor(campo, valor) {
    const id = campo.dataset.atributo;
    const dispensa = dispensaDe(id);
    if (dispensa) dispensa.checked = valor === "-1";
    campo.disabled = valor === "-1";
    let texto = valor === "-1" ? "" : valor;
    const unidade = unidadeDe(id);
    if (unidade && texto) {
      const [numero, ...resto] = texto.split(" ");
      texto = numero;
      if ([...unidade.options].some(opcao => opcao.value === resto.join(" "))) unidade.value = resto.join(" ");
    }
    if (campo.tagName === "SELECT" && texto) {
      const opcao = [...campo.options].find(item => item.value.toLowerCase() === texto.toLowerCase());
      if (!opcao) campo.add(new Option(texto, texto));
      campo.value = opcao ? opcao.value : texto;
    } else window.mlCamposCategoria.escrever(campo, texto);
    // O que a tela consegue mostrar é a base da comparação: nada é enviado sem a pessoa mexer.
    campo.dataset.base = valorNaTela(campo);
  }

  function preencherCaracteristicas(campos) {
    const exigidos = detalhes.obrigatorios.filter(item => !/^SELLER_PACKAGE_/.test(item.id));
    const extras = detalhes.opcionais.filter(item => !/^SELLER_PACKAGE_/.test(item.id));
    const { montarCampo, pedido } = window.mlCamposCategoria;
    // À vista: os obrigatórios e os que o Mercado Livre pode cobrar. O resto fica recolhido.
    const pedidos = extras.filter(pedido);
    const demais = extras.filter(item => !pedido(item));
    el("categoriaEdicao").textContent = `Categoria: ${detalhes.categoria.caminho.join(" › ")} (o Mercado Livre não deixa trocar)`;
    el("obrigatoriosEdicao").innerHTML = exigidos.map((item, indice) => montarCampo(item, `edicao${indice}`, true)).join("")
      + pedidos.map((item, indice) => montarCampo(item, `edicaoPedido${indice}`, false)).join("");
    el("opcionaisEdicao").innerHTML = demais.map((item, indice) => montarCampo(item, `edicaoOutro${indice}`, false)).join("");
    el("blocoOpcionaisEdicao").hidden = !demais.length;
    entradas().forEach(campo => escreverValor(campo, campos.atributos[campo.dataset.atributo] ?? ""));

    const peca = contexto.obterPeca();
    const noAnuncio = Object.keys(CONDICOES).find(chave => CONDICOES[chave] === campos.condicaoId) || "";
    el("condicaoEdicao").value = noAnuncio || peca.condicao || "";
    el("condicaoEdicao").disabled = campos.vendidos !== 0;
    el("avisoCondicao").textContent = campos.vendidos !== 0
      ? "O Mercado Livre trava a condição depois da primeira venda."
      : noAnuncio && peca.condicao && noAnuncio !== peca.condicao
        ? "A condição do anúncio é diferente da gravada na peça. Informe o estado real."
        : "Fica gravada na peça. Informe o estado real dela.";
  }

  function caracteristicasNovas() {
    if (!lidas.caracteristicas) return null;
    const atributos = Object.fromEntries(entradas().map(campo => [campo.dataset.atributo, valorNaTela(campo), campo.dataset.base])
      .filter(([, valor, base]) => valor !== base));
    const condicao = el("condicaoEdicao").value;
    const mudaCondicao = !el("condicaoEdicao").disabled && Boolean(condicao) && CONDICOES[condicao] !== lidas.caracteristicas.condicaoId;
    return Object.keys(atributos).length || mudaCondicao ? { atributos, condicao: mudaCondicao } : null;
  }

  /* ---------- Venda e envio ---------- */
  const tipoDeGarantia = () => detalhes?.garantia?.tipos.find(item => item.id === el("garantiaEdicao").value);

  function mostrarPrazo() {
    const tipo = tipoDeGarantia();
    el("campoPrazoEdicao").hidden = !tipo || window.mlAnuncioRegras.semGarantia(tipo.nome);
  }

  const garantiaNaTela = () => ({ tipo: el("garantiaEdicao").value, prazo: el("prazoEdicao").value, unidade: el("unidadeEdicao").value });
  const embalagemNaTela = () => Object.fromEntries(camposMedida().map(campo => [campo.dataset.medida, campo.value === "" ? null : Math.round(Number(campo.value) * fator(campo))]));

  function preencherVenda(campos) {
    const opcao = item => `<option value="${escapar(item.id)}">${escapar(item.nome)}</option>`;
    const tipos = [...detalhes.tiposAnuncio];
    if (campos.tipo && !tipos.some(item => item.id === campos.tipo)) tipos.unshift({ id: campos.tipo, nome: window.mlAnuncios.nomeDoTipo(campos.tipo) });
    el("tipoEdicao").innerHTML = tipos.map(opcao).join("");
    el("tipoEdicao").value = campos.tipo;
    el("garantiaEdicao").innerHTML = `<option value="">Não informar</option>${(detalhes.garantia?.tipos || []).map(opcao).join("")}`;
    el("garantiaEdicao").value = campos.garantia.tipo;
    el("unidadeEdicao").innerHTML = (detalhes.garantia?.unidades || []).map(nome => `<option value="${escapar(nome)}">${escapar(nome)}</option>`).join("");
    el("prazoEdicao").value = campos.garantia.prazo;
    if (campos.garantia.unidade) el("unidadeEdicao").value = campos.garantia.unidade;
    mostrarPrazo();
    el("garantiaEdicao").dataset.base = JSON.stringify(garantiaNaTela());
  }

  function preencherEnvio(campos) {
    el("retiradaEdicao").value = campos.retirada;
    const peca = contexto.obterPeca();
    camposMedida().forEach(campo => {
      const valor = peca.embalagem?.[campo.dataset.medida];
      campo.value = valor ? valor / fator(campo) : "";
    });
    el("enviarEmbalagem").checked = false;
  }

  function vendaNova() {
    if (!lidas.venda) return null;
    const venda = {};
    if (el("tipoEdicao").value && el("tipoEdicao").value !== lidas.venda.tipo) venda.tipo = el("tipoEdicao").value;
    if (el("garantiaEdicao").value && JSON.stringify(garantiaNaTela()) !== el("garantiaEdicao").dataset.base) venda.garantia = garantiaNaTela();
    return Object.keys(venda).length ? venda : null;
  }

  function envioNovo() {
    if (!lidas.envio) return null;
    const envio = {};
    if (el("retiradaEdicao").value && el("retiradaEdicao").value !== lidas.envio.retirada) envio.retirada = el("retiradaEdicao").value;
    if (el("enviarEmbalagem").checked) envio.embalagem = true;
    return Object.keys(envio).length ? envio : null;
  }

  // Título, tipo e garantia vão junto com preço e descrição, num só botão (anuncio.js).
  function cartaoDeVenda() {
    const titulo = tituloNovo();
    const venda = vendaNova();
    if (!titulo && !venda) return null;
    return {
      mudancas: { ...(titulo ? { titulo } : {}), ...(venda ? { venda } : {}) },
      conferido: { ...(titulo ? { titulo: lidas.titulo.titulo } : {}), ...(venda ? { tipo: lidas.venda.tipo, garantia: lidas.venda.garantia.texto } : {}) },
      linhas: [
        titulo ? `Título: "${lidas.titulo.titulo}" → "${titulo}"` : "",
        venda?.tipo ? `Tipo: ${window.mlAnuncios.nomeDoTipo(lidas.venda.tipo)} → ${el("tipoEdicao").selectedOptions[0].textContent} (a troca é limitada pelo Mercado Livre)` : "",
        venda?.garantia ? `Garantia: ${el("garantiaEdicao").selectedOptions[0].textContent}${el("campoPrazoEdicao").hidden ? "" : `, ${venda.garantia.prazo} ${venda.garantia.unidade}`}` : ""
      ].filter(Boolean)
    };
  }

  /* ---------- Comum ---------- */
  function conferir() {
    contarTitulo();
    contarOpcionais();
    el("botaoSalvarFotos").disabled = !fotosNovas();
    el("botaoSalvarCaracteristicas").disabled = !caracteristicasNovas();
    el("botaoSalvarVenda").disabled = !envioNovo();
    contexto.conferirCartao();
  }

  function contarOpcionais() {
    el("resumoOpcionaisEdicao").textContent = window.mlCamposCategoria.resumoDosOpcionais(el("opcionaisEdicao"));
  }

  const pendente = {
    titulo: () => tituloNovo() !== null,
    fotos: () => fotosNovas() !== null,
    caracteristicas: () => caracteristicasNovas() !== null,
    venda: () => vendaNova() !== null,
    envio: () => envioNovo() !== null
  };

  function preencherParte(parte, campos) {
    if (parte === "titulo") preencherTitulo(campos);
    if (parte === "caracteristicas") preencherCaracteristicas(campos);
    if (parte === "venda") preencherVenda(campos);
    if (parte === "envio") preencherEnvio(campos);
    lidas[parte] = campos;
    if (parte === "fotos") {
      fotos = campos.fotos.map(foto => ({ ...foto }));
      desenharFotos();
    }
  }

  async function lerCategoria(id) {
    if (!categorias.has(id)) categorias.set(id, window.supabaseService.chamarFuncao("ml-preparar", { acao: "categoria", categoriaId: id }));
    try {
      return await categorias.get(id);
    } catch (erro) {
      categorias.delete(id);
      throw erro;
    }
  }

  // "forcar" lista as partes que voltam a mostrar o Mercado Livre; as outras mantêm o que não foi enviado.
  async function preencher(resposta, forcar = []) {
    const campos = resposta.campos;
    if (!campos) return;
    ultima = resposta;
    const escolhidas = PARTES.filter(parte => forcar.includes(parte) || !lidas[parte] || !pendente[parte]());
    const semCategoria = ["titulo", "fotos", "envio"];
    escolhidas.filter(parte => semCategoria.includes(parte)).forEach(parte => preencherParte(parte, campos));
    conferir();
    // A categoria só é consultada quando a aba Anúncio está aberta.
    if (el("abaEditar").hidden || !campos.categoriaId) return;
    try {
      detalhes = await lerCategoria(campos.categoriaId);
      escolhidas.filter(parte => parte === "caracteristicas" || parte === "venda").forEach(parte => preencherParte(parte, campos));
    } catch (erro) {
      console.error("Erro ao consultar a categoria:", erro);
      el("categoriaEdicao").textContent = "Não foi possível consultar a categoria. Use Ler de novo.";
    }
    conferir();
  }

  async function ocupar(botao, trabalho) {
    botao.disabled = true;
    try {
      await trabalho();
    } finally {
      conferir();
    }
  }

  function salvarFotos() {
    const lista = fotosNovas();
    const antes = lidas.fotos?.fotos || [];
    if (!lista || !confirmar([`Fotos: ${antes.length} → ${lista.length}`, "As fotos do anúncio passam a ser as da tela, nesta ordem."])) return null;
    return ocupar(el("botaoSalvarFotos"), () => contexto.salvar("fotos", { fotos: lista }, { fotos: antes.map(foto => foto.id) }));
  }

  function salvarCaracteristicas() {
    const novas = caracteristicasNovas();
    if (!novas) return null;
    const nomes = Object.keys(novas.atributos).map(id => el("abaEditar").querySelector(`[data-atributo="${CSS.escape(id)}"]`)?.closest(".field")?.querySelector(".field__label")?.textContent || id);
    const condicao = novas.condicao ? el("condicaoEdicao").selectedOptions[0].textContent : "";
    if (!confirmar([nomes.length ? `Características: ${nomes.join(", ")}` : "", condicao ? `Condição: ${condicao}` : ""].filter(Boolean))) return null;
    return ocupar(el("botaoSalvarCaracteristicas"), async () => {
      const peca = contexto.obterPeca();
      if (novas.condicao) {
        try {
          await window.supabaseService.definirCondicaoPeca(peca.id, el("condicaoEdicao").value);
          peca.condicao = el("condicaoEdicao").value;
        } catch (erro) {
          console.error("Erro ao salvar a condição:", erro);
          contexto.avisar("Não foi possível salvar a condição na peça. Nada foi enviado.");
          return;
        }
      }
      const lida = lidas.caracteristicas;
      await contexto.salvar("caracteristicas", { caracteristicas: novas }, { atributos: lida.atributos, condicaoId: lida.condicaoId });
    });
  }

  function salvarEnvio() {
    const envio = envioNovo();
    if (!envio) return null;
    if (envio.embalagem && camposMedida().some(campo => !campo.value || !campo.checkValidity())) {
      contexto.avisar("Complete as medidas (cm inteiros, até 200) e o peso (até 70 kg) da embalagem.");
      return null;
    }
    const linhas = [
      envio.retirada ? `Retirar pessoalmente: ${el("retiradaEdicao").selectedOptions[0].textContent}` : "",
      envio.embalagem ? `Embalagem: ${camposMedida().map(campo => campo.value).join(" × ").replace(/ × ([^×]*)$/, " cm · $1 kg")}` : ""
    ].filter(Boolean);
    if (!confirmar(linhas)) return null;
    return ocupar(el("botaoSalvarVenda"), async () => {
      const peca = contexto.obterPeca();
      if (envio.embalagem) {
        try {
          await window.supabaseService.definirEmbalagemPeca(peca.id, embalagemNaTela());
          peca.embalagem = embalagemNaTela();
        } catch (erro) {
          console.error("Erro ao salvar a embalagem:", erro);
          contexto.avisar("Não foi possível salvar a embalagem na peça. Nada foi enviado.");
          return;
        }
      }
      await contexto.salvar("envio", { venda: envio }, { retirada: lidas.envio.retirada });
    });
  }

  function iniciar(dados) {
    contexto = dados;
    el("fotosDoAnuncio").addEventListener("click", mexerNasFotos);
    el("fotosDaPeca").addEventListener("click", mexerNasFotos);
    ligarArraste();
    el("arquivoNovaFoto").addEventListener("change", enviarArquivos);
    el("abaEditar").addEventListener("input", conferir);
    el("abaEditar").addEventListener("change", evento => {
      const marca = evento.target.dataset?.nsa;
      if (marca) entradas().filter(campo => campo.dataset.atributo === marca).forEach(campo => { campo.disabled = evento.target.checked; });
      if (evento.target.id === "garantiaEdicao") mostrarPrazo();
      conferir();
    });
    el("botaoSalvarFotos").addEventListener("click", salvarFotos);
    el("botaoSalvarCaracteristicas").addEventListener("click", salvarCaracteristicas);
    el("botaoSalvarVenda").addEventListener("click", salvarEnvio);
  }

  // Ao abrir a aba, completa as partes que dependem da categoria.
  const abrir = () => (ultima ? preencher(ultima) : null);

  window.mlEditarAnuncio = { iniciar, preencher, abrir, cartaoDeVenda, TODAS };
})();
