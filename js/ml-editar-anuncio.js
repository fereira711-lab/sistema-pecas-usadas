// Aba Editar do anúncio: título, fotos, características, venda e envio. Cada parte guarda a leitura
// que preencheu seus campos, envia só o que mudou e pede confirmação. Quem confere e envia é o servidor.
(function () {
  const el = id => document.getElementById(id);
  const PARTES = ["titulo", "fotos", "caracteristicas", "venda"];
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
  }

  const tituloNovo = () => {
    const novo = el("tituloEdicao").value.trim();
    return lidas.titulo && !el("tituloEdicao").disabled && novo && novo !== lidas.titulo.titulo ? novo : null;
  };

  /* ---------- Fotos ---------- */
  function desenharFotos() {
    fotos = fotos.filter(Boolean);
    const item = (foto, indice) => `<div class="field">
        <span class="thumb"><img src="${escapar(foto.url || foto.source)}" alt="Foto ${indice + 1}"></span>
        <span class="field__hint">${indice ? `Foto ${indice + 1}` : "Capa"}${foto.source ? " · nova" : ""}</span>
        ${indice ? `<button type="button" class="btn btn--secondary btn--compact" data-capa="${indice}">Usar como capa</button>` : ""}
        <button type="button" class="btn btn--secondary btn--compact" data-tirar="${indice}">Tirar</button>
      </div>`;
    el("fotosDoAnuncio").innerHTML = fotos.map(item).join("");
    const peca = contexto.obterPeca();
    const soltas = fotosDaPeca(peca).filter(url => !fotos.some(foto => foto.source === url));
    el("blocoFotosDaPeca").hidden = !soltas.length;
    el("fotosDaPeca").innerHTML = soltas.map(url => `<div class="field">
        <span class="thumb"><img src="${escapar(url)}" alt="Foto da peça"></span>
        <button type="button" class="btn btn--secondary btn--compact" data-incluir="${escapar(url)}">Incluir no anúncio</button>
      </div>`).join("");
    el("botaoSalvarFotos").disabled = !fotosNovas();
  }

  function fotosNovas() {
    if (!lidas.fotos || !fotos.length) return null;
    const atuais = lidas.fotos.fotos;
    const iguais = fotos.length === atuais.length && fotos.every((foto, indice) => foto.id === atuais[indice].id);
    return iguais ? null : fotos.map(foto => (foto.id ? { id: foto.id } : { source: foto.source }));
  }

  function mexerNasFotos(evento) {
    const botao = evento.target.closest("[data-capa], [data-tirar], [data-incluir]");
    if (!botao) return;
    const { capa, tirar, incluir } = botao.dataset;
    if (incluir) fotos = [...fotos, { source: incluir }];
    else if (tirar !== undefined) fotos = fotos.filter((_, indice) => indice !== Number(tirar));
    else fotos = [fotos[Number(capa)], ...fotos.filter((_, indice) => indice !== Number(capa))];
    if (!fotos.length) contexto.avisar("O anúncio precisa de ao menos uma foto.");
    desenharFotos();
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
    el("botaoNovaFoto").disabled = true;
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
      el("botaoNovaFoto").disabled = false;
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
    } else campo.value = texto;
    // O que a tela consegue mostrar é a base da comparação: nada é enviado sem a pessoa mexer.
    campo.dataset.base = valorNaTela(campo);
  }

  function preencherCaracteristicas(campos) {
    const exigidos = detalhes.obrigatorios.filter(item => !/^SELLER_PACKAGE_/.test(item.id));
    const extras = detalhes.opcionais.filter(item => !/^SELLER_PACKAGE_/.test(item.id));
    const { montarCampo } = window.mlCamposCategoria;
    el("categoriaEdicao").textContent = `Categoria: ${detalhes.categoria.caminho.join(" › ")} (o Mercado Livre não deixa trocar)`;
    el("obrigatoriosEdicao").innerHTML = exigidos.map((item, indice) => montarCampo(item, `edicao${indice}`, true)).join("");
    el("opcionaisEdicao").innerHTML = extras.map((item, indice) => montarCampo(item, `edicao${exigidos.length + indice}`, false)).join("");
    el("blocoOpcionaisEdicao").hidden = !extras.length;
    el("resumoOpcionaisEdicao").textContent = `Mais características (${extras.length}, opcionais)`;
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
    el("retiradaEdicao").value = campos.retirada;
    const peca = contexto.obterPeca();
    camposMedida().forEach(campo => {
      const valor = peca.embalagem?.[campo.dataset.medida];
      campo.value = valor ? valor / fator(campo) : "";
    });
    el("enviarEmbalagem").checked = false;
    el("botaoSalvarVenda").dataset.garantia = JSON.stringify(garantiaNaTela());
  }

  function vendaNova() {
    if (!lidas.venda) return null;
    const venda = {};
    if (el("tipoEdicao").value && el("tipoEdicao").value !== lidas.venda.tipo) venda.tipo = el("tipoEdicao").value;
    if (el("garantiaEdicao").value && JSON.stringify(garantiaNaTela()) !== el("botaoSalvarVenda").dataset.garantia) venda.garantia = garantiaNaTela();
    if (el("retiradaEdicao").value && el("retiradaEdicao").value !== lidas.venda.retirada) venda.retirada = el("retiradaEdicao").value;
    if (el("enviarEmbalagem").checked) venda.embalagem = true;
    return Object.keys(venda).length ? venda : null;
  }

  /* ---------- Comum ---------- */
  function conferir() {
    el("botaoSalvarTitulo").disabled = !tituloNovo();
    el("botaoSalvarFotos").disabled = !fotosNovas();
    el("botaoSalvarCaracteristicas").disabled = !caracteristicasNovas();
    el("botaoSalvarVenda").disabled = !vendaNova();
  }

  const pendente = {
    titulo: () => tituloNovo() !== null,
    fotos: () => fotosNovas() !== null,
    caracteristicas: () => caracteristicasNovas() !== null,
    venda: () => vendaNova() !== null
  };

  function preencherParte(parte, campos) {
    if (parte === "titulo") preencherTitulo(campos);
    if (parte === "caracteristicas") preencherCaracteristicas(campos);
    if (parte === "venda") preencherVenda(campos);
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
    escolhidas.filter(parte => parte === "titulo" || parte === "fotos").forEach(parte => preencherParte(parte, campos));
    conferir();
    // A categoria só é consultada quando a aba Editar está aberta.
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

  function salvarTitulo() {
    const titulo = tituloNovo();
    if (!titulo || !confirmar([`Título: "${lidas.titulo.titulo}" → "${titulo}"`])) return null;
    return ocupar(el("botaoSalvarTitulo"), () => contexto.salvar("titulo", { titulo }, { titulo: lidas.titulo.titulo }));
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

  function salvarVenda() {
    const venda = vendaNova();
    if (!venda) return null;
    if (venda.embalagem && camposMedida().some(campo => !campo.value || !campo.checkValidity())) {
      contexto.avisar("Complete as medidas (cm inteiros, até 200) e o peso (até 70 kg) da embalagem.");
      return null;
    }
    const linhas = [
      venda.tipo ? `Tipo: ${window.mlAnuncios.nomeDoTipo(lidas.venda.tipo)} → ${el("tipoEdicao").selectedOptions[0].textContent} (a troca é limitada pelo Mercado Livre)` : "",
      venda.garantia ? `Garantia: ${el("garantiaEdicao").selectedOptions[0].textContent}${el("campoPrazoEdicao").hidden ? "" : `, ${venda.garantia.prazo} ${venda.garantia.unidade}`}` : "",
      venda.retirada ? `Retirar pessoalmente: ${el("retiradaEdicao").selectedOptions[0].textContent}` : "",
      venda.embalagem ? `Embalagem: ${camposMedida().map(campo => campo.value).join(" × ").replace(/ × ([^×]*)$/, " cm · $1 kg")}` : ""
    ].filter(Boolean);
    if (!confirmar(linhas)) return null;
    return ocupar(el("botaoSalvarVenda"), async () => {
      const peca = contexto.obterPeca();
      if (venda.embalagem) {
        try {
          await window.supabaseService.definirEmbalagemPeca(peca.id, embalagemNaTela());
          peca.embalagem = embalagemNaTela();
        } catch (erro) {
          console.error("Erro ao salvar a embalagem:", erro);
          contexto.avisar("Não foi possível salvar a embalagem na peça. Nada foi enviado.");
          return;
        }
      }
      const lida = lidas.venda;
      await contexto.salvar("venda", { venda }, { tipo: lida.tipo, garantia: lida.garantia.texto, retirada: lida.retirada });
    });
  }

  function iniciar(dados) {
    contexto = dados;
    el("fotosDoAnuncio").addEventListener("click", mexerNasFotos);
    el("fotosDaPeca").addEventListener("click", mexerNasFotos);
    el("botaoNovaFoto").addEventListener("click", () => el("arquivoNovaFoto").click());
    el("arquivoNovaFoto").addEventListener("change", enviarArquivos);
    el("abaEditar").addEventListener("input", conferir);
    el("abaEditar").addEventListener("change", evento => {
      const marca = evento.target.dataset?.nsa;
      if (marca) entradas().filter(campo => campo.dataset.atributo === marca).forEach(campo => { campo.disabled = evento.target.checked; });
      if (evento.target.id === "garantiaEdicao") mostrarPrazo();
      conferir();
    });
    el("botaoSalvarTitulo").addEventListener("click", salvarTitulo);
    el("botaoSalvarFotos").addEventListener("click", salvarFotos);
    el("botaoSalvarCaracteristicas").addEventListener("click", salvarCaracteristicas);
    el("botaoSalvarVenda").addEventListener("click", salvarVenda);
  }

  // Ao abrir a aba, completa as partes que dependem da categoria.
  const abrir = () => (ultima ? preencher(ultima) : null);

  window.mlEditarAnuncio = { iniciar, preencher, abrir, TODAS };
})();
