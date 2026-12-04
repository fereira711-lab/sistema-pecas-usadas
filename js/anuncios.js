// Lista dos anúncios do Mercado Livre, com as ações de cada um.
(function () {
  const el = id => document.getElementById(id);
  let linhas = [];
  let grupo = "";

  const semAcento = valor => String(valor ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const contar = (total, um, varios) => `${total} ${total === 1 ? um : varios}`;

  function avisar(texto, tipo = "") {
    el("mensagemAnuncios").textContent = texto;
    el("mensagemAnuncios").className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  // Junta cada anúncio com a peça e o saldo dela.
  function montarLinhas(anuncios, pecas, entradas) {
    return anuncios.map(anuncio => {
      const peca = pecas.find(item => Number(item.id) === Number(anuncio.peca_id)) || { id: anuncio.peca_id };
      return {
        anuncio,
        nome: peca.nome || `Peça ${anuncio.peca_id}`,
        sku: peca.sku || "",
        saldo: window.supabaseService.calcularSaldoPeca(peca, entradas).quantidadeDisponivel
      };
    });
  }

  function desenharLinha({ anuncio, nome, sku, saldo }) {
    const { escapar, classificar, nomeDoTipo, botoes } = window.mlAnuncios;
    const situacao = classificar(anuncio, saldo);
    const id = Number(anuncio.peca_id);
    const quantidade = anuncio.situacao?.quantidade;
    return `<tr>
      <td data-label="Peça"><div class="item-cell__text"><a class="item-cell__name" href="detalhes-produto.html?pecaId=${id}">${escapar(nome)}</a><span class="item-cell__meta mono">${escapar(sku)}</span></div></td>
      <td data-label="Anúncio" class="mono">${escapar(anuncio.item_id || "—")}</td>
      <td data-label="Tipo">${escapar(nomeDoTipo(anuncio.tipo))}</td>
      <td class="num" data-label="No anúncio">${Number.isInteger(quantidade) ? quantidade : "—"}</td>
      <td class="num" data-label="Estoque">${saldo}</td>
      <td data-label="Situação"><span class="pill pill--${situacao.pilula}">${escapar(situacao.texto)}</span></td>
      <td class="cell-acoes"><span class="row-actions">${botoes(anuncio, id, saldo)}</span></td>
    </tr>`;
  }

  function desenhar() {
    const palavras = semAcento(el("buscaAnuncios").value).split(/\s+/).filter(Boolean);
    const achadas = linhas.filter(linha => {
      const texto = semAcento(`${linha.nome} ${linha.sku} ${linha.anuncio.item_id || ""}`);
      return palavras.every(palavra => texto.includes(palavra));
    });
    const grupoDe = linha => window.mlAnuncios.classificar(linha.anuncio, linha.saldo).grupo;
    const totalDe = (lista, chave) => lista.filter(linha => !chave || grupoDe(linha) === chave).length;

    el("filtroAnuncios").querySelectorAll("[data-contagem]").forEach(contador => {
      contador.textContent = totalDe(achadas, contador.dataset.contagem);
    });
    const pausados = totalDe(linhas, "pausados");
    const duvidas = totalDe(linhas, "conferir");
    el("resumoAnuncios").textContent = [
      contar(linhas.length, "anúncio", "anúncios"),
      pausados ? contar(pausados, "pausado", "pausados") : "",
      duvidas ? `${duvidas} para conferir` : ""
    ].filter(Boolean).join(" · ");

    const mostradas = achadas.filter(linha => !grupo || grupoDe(linha) === grupo);
    const vazio = linhas.length ? "Nenhum anúncio encontrado para esta busca ou filtro." : "Nenhum anúncio publicado ainda.";
    el("tabelaAnuncios").innerHTML = mostradas.length
      ? mostradas.map(desenharLinha).join("")
      : `<tr class="data-table__empty"><td colspan="7">${vazio}</td></tr>`;
  }

  async function carregar() {
    try {
      const [anuncios, pecas, entradas] = await Promise.all([
        window.supabaseService.listarAnuncios(),
        window.supabaseService.listarPecas(),
        window.supabaseService.listarEntradasEstoque()
      ]);
      linhas = montarLinhas(anuncios || [], pecas || [], entradas || []);
      desenhar();
    } catch (erro) {
      console.error("Erro ao carregar os anúncios:", erro);
      el("resumoAnuncios").textContent = "";
      avisar("Não foi possível carregar os anúncios.");
    }
  }

  el("buscaAnuncios").addEventListener("input", desenhar);
  el("filtroAnuncios").addEventListener("click", evento => {
    const botao = evento.target.closest("[data-grupo]");
    if (!botao) return;
    grupo = botao.dataset.grupo;
    el("filtroAnuncios").querySelectorAll("[data-grupo]").forEach(item => item.setAttribute("aria-pressed", String(item === botao)));
    desenhar();
  });
  window.mlAnuncios.ligar(el("tabelaAnuncios"), {
    avisar,
    concluir(pecaId, resposta) {
      linhas.filter(linha => Number(linha.anuncio.peca_id) === pecaId)
        .forEach(linha => { linha.anuncio.situacao = resposta.situacao; });
      desenhar();
    }
  });
  document.addEventListener("auth:sessao-ok", carregar);
})();
