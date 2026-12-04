// Campos de uma categoria do Mercado Livre, usados pela Postagem e pela edição do anúncio.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  // Atributo do tipo "list" ou sim/não só aceita os valores do Mercado Livre; os demais aceitam texto, com sugestões.
  function montarEntrada(item, id, obrigatorio) {
    const base = `id="${id}" data-atributo="${escapar(item.id)}"`;
    const opcoes = item.valores.map(valor => escapar(valor.nome));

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

  function montarCampo(item, id, obrigatorio) {
    const dispensa = obrigatorio ? "" : `<label class="field__hint"><input type="checkbox" data-nsa="${escapar(item.id)}"> Não se aplica</label>`;
    return `
        <div class="field">
          <label class="field__label" for="${id}">${escapar(item.nome)}</label>
          ${montarEntrada(item, id, obrigatorio)}
          ${dispensa}
        </div>`;
  }

  window.mlCamposCategoria = { montarCampo };
})();
