// Depois que o estoque de uma peça muda (venda, entrada nova, edição ou exclusão de entrada), o anúncio
// acompanha: quem lê o saldo e decide é a função ml-anuncio (quantidade igual ao estoque, pausa com
// estoque zerado). Falha nunca fica calada. O aviso aparece em #avisoAnuncio.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  async function sincronizar(pecaId, acao = "sincronizar") {
    const caixa = document.getElementById("avisoAnuncio");
    if (!caixa) return;
    const link = `<a href="anuncio.html?pecaId=${encodeURIComponent(pecaId)}">Abrir anúncio</a>`;
    const repetir = `<button type="button" class="btn btn--primary btn--compact" data-sincronizar="${Number(pecaId)}">Tentar de novo</button> `;
    const igualar = `<button type="button" class="btn btn--primary btn--compact" data-igualar="${Number(pecaId)}">Igualar ao estoque</button> `;
    const mostrar = (situacao, texto, acoes) => {
      caixa.innerHTML = `<p><span class="pill pill--${situacao}">Mercado Livre</span> ${escapar(texto)}</p><p>${acoes}</p>`;
      caixa.hidden = false;
    };

    try {
      const anuncios = await window.supabaseService.listarAnunciosDaPeca(pecaId);
      if (!anuncios.length) { caixa.hidden = true; return; }
      if (!anuncios.some(anuncio => anuncio.estado === "publicado")) {
        mostrar("warning", "Esta peça tem um envio sem confirmação. Confira no Mercado Livre.", link);
        return;
      }
      mostrar("neutral", anuncios.length > 1 ? "Ajustando os anúncios…" : "Ajustando o anúncio…", "");
      const resposta = acao === "igualar"
        ? await window.mlAnuncios.executar(pecaId, acao)
        : await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId, acao });
      // Sem resposta: a pessoa desistiu na confirmação.
      if (!resposta) mostrar("warning", "A quantidade do anúncio não foi alterada.", igualar + link);
      else if (resposta.confirmarAumento) mostrar("warning", resposta.aviso, igualar + link);
      else if (resposta.ok === false) mostrar("warning", resposta.aviso, repetir + link);
      else if (resposta.mudou) mostrar("success", resposta.aviso, link);
      else caixa.hidden = true;
    } catch (erro) {
      console.error("Erro ao ajustar o anúncio da peça:", erro);
      mostrar("warning", `O anúncio pode estar com o estoque antigo. ${erro.message || "Não foi possível ajustar."}`, repetir + link);
    }
  }

  // Depois de uma entrada nova: ajusta o anúncio ao estoque e mostra a situação com os botões.
  async function atalhos(pecaId) {
    const caixa = document.getElementById("avisoAnuncio");
    if (!caixa) return;
    let anuncios, saldo;
    try {
      anuncios = await window.supabaseService.listarAnunciosDaPeca(pecaId);
      if (!anuncios.length) { caixa.hidden = true; return; }
      const entradas = await window.supabaseService.listarEntradasEstoque();
      saldo = window.supabaseService.calcularSaldoPeca({ id: pecaId }, entradas || []).quantidadeDisponivel;
    } catch (erro) {
      console.error("Erro ao ler o anúncio da peça:", erro);
      caixa.hidden = true;
      return;
    }
    if (!anuncios.some(anuncio => anuncio.estado === "publicado")) { desenharAtalhos(caixa, pecaId, anuncios, saldo); return; }

    desenharAtalhos(caixa, pecaId, anuncios, saldo, anuncios.length > 1 ? "Ajustando os anúncios…" : "Ajustando o anúncio…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId, acao: "sincronizar" });
      window.mlAnuncios.aplicar(anuncios.map(anuncio => Object.assign(anuncio, { peca_id: pecaId })), pecaId, resposta);
      desenharAtalhos(caixa, pecaId, anuncios, saldo, resposta.aviso || "");
    } catch (erro) {
      console.error("Erro ao ajustar o anúncio da peça:", erro);
      desenharAtalhos(caixa, pecaId, anuncios, saldo, `O anúncio pode estar com o estoque antigo. ${erro.message || "Não foi possível ajustar."}`);
    }
  }

  let atual = null;

  function desenharAtalhos(caixa, pecaId, anuncios, saldo, texto = "") {
    const { classificar, marcas, botoes, resumo, endereco } = window.mlAnuncios;
    const [anuncio] = anuncios;
    const varios = anuncios.length > 1;
    const situacao = classificar(anuncio, saldo);
    const criar = anuncios.every(item => item.estado === "publicado")
      ? `<a class="btn btn--quiet btn--compact" href="anunciar.html?pecaId=${Number(pecaId)}&outro=1">Criar outro anúncio</a>` : "";
    const cabeca = varios
      ? `<span class="pill pill--neutral">Mercado Livre: ${escapar(resumo(anuncios, saldo))}</span>`
      : `<span class="pill pill--${situacao.pilula}">Mercado Livre: ${escapar(situacao.texto)}</span> ${marcas(anuncio)}`;
    const acoes = varios
      ? `<a class="btn btn--secondary btn--compact" href="${endereco(pecaId)}">Ver anúncios (${anuncios.length})</a>`
      : botoes(anuncio, pecaId, saldo, { pausar: false, abrir: "Abrir anúncio" });
    caixa.innerHTML = `<p>${cabeca}</p><p class="acoes-anuncio">${acoes}${criar}</p><p role="status" data-recado>${escapar(texto)}</p>`;
    caixa.hidden = false;
    atual = { caixa, anuncios, saldo };
  }

  const recado = texto => {
    const alvo = atual?.caixa.querySelector?.("[data-recado]");
    if (alvo) alvo.textContent = texto;
  };

  window.mlAnuncios?.ligar(document.getElementById("avisoAnuncio"), {
    avisar: recado,
    concluir(pecaId, resposta) {
      atual.anuncios[0].situacao = resposta.situacao;
      desenharAtalhos(atual.caixa, pecaId, atual.anuncios, atual.saldo);
    }
  });

  document.getElementById("avisoAnuncio")?.addEventListener("click", evento => {
    const botao = evento.target.closest("[data-sincronizar], [data-igualar]");
    if (!botao) return;
    botao.disabled = true;
    if (botao.dataset.igualar) sincronizar(Number(botao.dataset.igualar), "igualar");
    else sincronizar(Number(botao.dataset.sincronizar));
  });

  window.mlSincronizar = {
    sincronizar,
    atalhos,
    esconder() {
      const caixa = document.getElementById("avisoAnuncio");
      if (caixa) caixa.hidden = true;
    }
  };
})();
