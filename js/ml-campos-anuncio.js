// Que dados do anúncio aparecem no resumo e na lista. SKU, título e estoque aparecem sempre,
// primeiro; o resto a pessoa escolhe, e a escolha fica guardada neste computador.
(function () {
  const CHAVE = "ml:camposAnuncio";
  const CAMPOS = [
    { id: "foto", nome: "Foto", padrao: true },
    { id: "preco", nome: "Preço", padrao: true, numero: true },
    { id: "situacao", nome: "Situação", padrao: true },
    { id: "tipo", nome: "Clássico ou Premium", coluna: "Tipo", padrao: true },
    { id: "noanuncio", nome: "Quantidade no anúncio", coluna: "No anúncio", padrao: true, numero: true },
    { id: "condicao", nome: "Condição", padrao: true },
    { id: "categoria", nome: "Categoria", padrao: false },
    { id: "garantia", nome: "Garantia", padrao: false },
    { id: "vendas", nome: "Vendas no Mercado Livre", coluna: "Vendas", padrao: false, numero: true },
    { id: "leitura", nome: "Data da última leitura", coluna: "Lido em", padrao: false }
  ];
  const CONDICOES = { novo: "Novo", usado: "Usado", recondicionado: "Recondicionado" };

  // guardado = { campo: true|false }; campo que não está lá segue o padrão.
  function escolhidos(guardado) {
    let marcas = {};
    try {
      marcas = JSON.parse(guardado || "{}") || {};
    } catch {
      marcas = {};
    }
    return CAMPOS.filter(campo => (typeof marcas[campo.id] === "boolean" ? marcas[campo.id] : campo.padrao)).map(campo => campo.id);
  }

  function ler() {
    try {
      return escolhidos(window.localStorage.getItem(CHAVE));
    } catch {
      return escolhidos(null);
    }
  }

  function gravar(lista) {
    try {
      window.localStorage.setItem(CHAVE, JSON.stringify(Object.fromEntries(CAMPOS.map(campo => [campo.id, lista.includes(campo.id)]))));
    } catch {
      // Sem armazenamento a escolha vale só até sair da tela.
    }
  }

  // Os termos de venda como foram publicados. O prazo só não vem quando o tipo é "sem garantia".
  function garantia(termos) {
    if (!Array.isArray(termos)) return "Não informada";
    const termo = id => termos.find(item => item?.id === id);
    if (termo("WARRANTY_TIME")?.value_name) return termo("WARRANTY_TIME").value_name;
    return termo("WARRANTY_TYPE") ? "Sem garantia" : "Não informada";
  }

  const titulo = (anuncio, peca) => anuncio?.situacao?.titulo || peca?.mlFicha?.titulo || peca?.nome || `Peça ${anuncio?.peca_id}`;
  const categoria = peca => String(peca?.mlFicha?.categoria?.nome || "").replace(/\s*\([^)]*\)$/, "") || "—";

  // Texto de cada campo, sem marcação. Situação e foto são desenhadas pela tela.
  function texto(id, anuncio, peca) {
    const lido = anuncio?.situacao || {};
    const inteiro = valor => (Number.isInteger(valor) ? String(valor) : "—");
    if (id === "preco") return typeof lido.preco === "number" ? window.moedaUtils.formatarMoedaBR(lido.preco) : "—";
    if (id === "tipo") return window.mlAnuncios.nomeDoTipo(lido.tipo || anuncio?.tipo);
    // Pausado não vende, mesmo que o Mercado Livre guarde a quantidade antiga.
    if (id === "noanuncio") return lido.status === "paused" && lido.quantidade > 0 ? "0 à venda (pausado)" : inteiro(lido.quantidade);
    if (id === "condicao") return lido.condicao || CONDICOES[peca?.condicao] || "—";
    if (id === "categoria") return categoria(peca);
    if (id === "garantia") return lido.garantia || garantia(anuncio?.termos);
    if (id === "vendas") return inteiro(lido.vendidos);
    if (id === "leitura") return lido.lidaEm ? new Date(lido.lidaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
    return "";
  }

  function foto(peca) {
    const endereco = String(peca?.imagemUrl || "");
    return /^https:\/\//.test(endereco)
      ? `<img src="${window.mlAnuncios.escapar(endereco)}" alt="" loading="lazy">`
      : '<i class="ri-image-line" aria-hidden="true"></i>';
  }

  // Botão e caixas de escolha. "aoMudar" redesenha a tela.
  function ligarEscolha(botao, caixa, aoMudar) {
    const marcados = ler();
    const opcao = (nome, atributos) => `<label><input type="checkbox" ${atributos}> ${nome}</label>`;
    caixa.innerHTML = `<p class="escolha-campos">
        ${["SKU", "Título", "Estoque"].map(nome => opcao(nome, "checked disabled")).join("")}
        ${CAMPOS.map(campo => opcao(campo.nome, `data-campo="${campo.id}"${marcados.includes(campo.id) ? " checked" : ""}`)).join("")}
      </p>
      <p class="card__subtitle">SKU, título e estoque aparecem sempre, primeiro. A escolha vale para este computador.</p>`;
    caixa.addEventListener("change", () => {
      gravar(Array.from(caixa.querySelectorAll("[data-campo]:checked"), marca => marca.dataset.campo));
      aoMudar();
    });
    botao.addEventListener("click", () => {
      caixa.hidden = !caixa.hidden;
      botao.setAttribute("aria-expanded", String(!caixa.hidden));
    });
  }

  window.mlCamposAnuncio = { CAMPOS, escolhidos, ler, gravar, texto, titulo, garantia, foto, ligarEscolha };
})();
