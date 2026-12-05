// Campos de uma categoria do Mercado Livre, usados pela Postagem e pela edição do anúncio.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  // Atributo do tipo "list" ou sim/não só aceita os valores do Mercado Livre; os demais aceitam texto, com sugestões.
  function montarEntrada(item, id, obrigatorio) {
    const base = `id="${id}" data-atributo="${escapar(item.id)}"`;
    const opcoes = item.valores.map(valor => escapar(valor.nome));

    // Vários valores de uma lista: caixas de marcar; o texto enviado fica no campo escondido.
    if (item.multiplo && item.tipo === "list" && opcoes.length) {
      return `<input ${base} type="hidden">
          <details class="varios"><summary class="select">${NENHUM}</summary>
            <div class="varios__lista">${opcoes.map(nome => caixaDeMarcar(item.id, nome)).join("")}</div>
          </details>`;
    }

    if (["list", "boolean"].includes(item.tipo) && opcoes.length) {
      const vazia = !obrigatorio || opcoes.length > 1 ? `<option value="">${obrigatorio ? "Escolha" : "Não informar"}</option>` : "";
      return `<select ${base} class="select">${vazia}${opcoes.map(nome => `<option value="${nome}">${nome}</option>`).join("")}</select>`;
    }

    if (item.tipo === "number_unit" && item.unidades?.length) {
      const unidades = item.unidades.map(nome => `<option value="${escapar(nome)}"${nome === item.unidadePadrao ? " selected" : ""}>${escapar(nome)}</option>`).join("");
      return `<input ${base} class="input" type="number" min="0" step="any">
          <select class="select" data-unidade="${escapar(item.id)}" aria-label="Unidade de ${escapar(item.nome)}">${unidades}</select>`;
    }

    if (!opcoes.length) return `<input ${base} class="input" type="text" maxlength="255" autocomplete="off">`;
    return `<input ${base} class="input" type="text" maxlength="255" autocomplete="off" list="lista-${id}">
          <datalist id="lista-${id}">${opcoes.map(nome => `<option value="${nome}"></option>`).join("")}</datalist>`;
  }

  const NENHUM = "Nenhum escolhido";
  // O nome já vem escapado.
  const caixaDeMarcar = (atributo, nome) => `<label><input type="checkbox" data-marca="${escapar(atributo)}" value="${nome}"> ${nome}</label>`;

  // Campo que o Mercado Livre não marca como obrigatório, mas pode cobrar.
  const pedido = item => Boolean(item.condicional || item.novo);

  function ajuda(item) {
    const textos = [];
    if (item.id === "EMPTY_GTIN_REASON") textos.push("Sem código de barras, escolha o motivo.");
    else if (item.condicional) textos.push("O Mercado Livre pode exigir.");
    else if (item.novo) textos.push("Pedido para peça nova.");
    if (item.multiplo && !["list", "boolean", "number_unit"].includes(item.tipo)) textos.push("Vários valores: separe por vírgula.");
    return textos.map(texto => `<span class="field__hint">${texto}</span>`).join("");
  }

  const marcas = campo => [...campo.closest(".field").querySelectorAll("[data-marca]")];

  function resumir(campo) {
    campo.value = marcas(campo).filter(item => item.checked).map(item => item.value).join(", ");
    campo.closest(".field").querySelector("summary").textContent = campo.value || NENHUM;
  }

  // Escreve o valor num campo, inclusive no de vários valores.
  function escrever(campo, valor) {
    if (campo.type !== "hidden") {
      campo.value = valor;
      return;
    }
    const achar = nome => marcas(campo).find(item => item.value.toLowerCase() === nome.toLowerCase());
    const partes = !valor ? [] : achar(valor) ? [valor] : valor.split(/,\s*/).filter(Boolean);
    partes.filter(nome => !achar(nome)).forEach(nome => campo.closest(".field").querySelector(".varios__lista")
      .insertAdjacentHTML("beforeend", caixaDeMarcar(campo.dataset.atributo, escapar(nome))));
    const escolhidas = partes.map(achar);
    marcas(campo).forEach(item => {
      item.checked = escolhidas.includes(item);
      item.disabled = campo.disabled;
    });
    resumir(campo);
  }

  // Roda antes das telas (captura), para elas já lerem o campo atualizado.
  function acompanhar(evento) {
    const alvo = evento.target;
    if (alvo.dataset?.marca) resumir(alvo.closest(".field").querySelector("[data-atributo]"));
    if (alvo.dataset?.nsa) alvo.closest(".field").querySelectorAll("[data-marca]").forEach(item => { item.disabled = alvo.checked; });
  }

  if (typeof document !== "undefined") {
    document.addEventListener("input", acompanhar, true);
    document.addEventListener("change", acompanhar, true);
  }

  // "Não se aplica" também conta como respondido.
  function resumoDosOpcionais(caixa) {
    const campos = [...caixa.querySelectorAll("[data-atributo]")];
    const preenchidas = campos.filter(campo => campo.value.trim() || campo.closest(".field").querySelector("[data-nsa]")?.checked).length;
    return `Mais características · ${preenchidas} de ${campos.length} preenchidas (opcionais)`;
  }

  function montarCampo(item, id, obrigatorio) {
    const dispensa = obrigatorio ? "" : `<label class="field__hint"><input type="checkbox" data-nsa="${escapar(item.id)}"> Não se aplica</label>`;
    return `
        <div class="field">
          <label class="field__label" for="${id}">${escapar(item.nome)}</label>
          ${montarEntrada(item, id, obrigatorio)}
          ${ajuda(item)}
          ${dispensa}
        </div>`;
  }

  window.mlCamposCategoria = { montarCampo, escrever, pedido, resumoDosOpcionais };
})();
