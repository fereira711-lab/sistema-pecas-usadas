// Depois que o estoque de uma peça diminui (venda, edição ou exclusão de entrada), o anúncio acompanha:
// quem lê o saldo e decide é a função ml-anuncio (pausa com estoque zerado, reduz a quantidade quando
// anuncia mais que o estoque). Falha nunca fica calada. O aviso aparece em #avisoAnuncio.
(function () {
  const escapar = valor => String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  async function sincronizar(pecaId) {
    const caixa = document.getElementById("avisoAnuncio");
    if (!caixa) return;
    const link = `<a href="anuncio.html?pecaId=${encodeURIComponent(pecaId)}">Abrir anúncio</a>`;
    const repetir = `<button type="button" class="btn btn--primary btn--compact" data-sincronizar="${Number(pecaId)}">Tentar de novo</button> `;
    const mostrar = (situacao, texto, acoes) => {
      caixa.innerHTML = `<p><span class="pill pill--${situacao}">Mercado Livre</span> ${escapar(texto)}</p><p>${acoes}</p>`;
      caixa.hidden = false;
    };

    try {
      const anuncio = await window.supabaseService.buscarAnuncioDaPeca(pecaId);
      if (!anuncio) { caixa.hidden = true; return; }
      if (anuncio.estado !== "publicado") {
        mostrar("warning", "Esta peça tem um envio sem confirmação. Confira no Mercado Livre.", link);
        return;
      }
      mostrar("neutral", "Ajustando o anúncio…", "");
      const resposta = await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId, acao: "sincronizar" });
      if (resposta.ok === false) mostrar("warning", resposta.aviso, repetir + link);
      else if (resposta.mudou) mostrar("success", resposta.aviso, link);
      else caixa.hidden = true;
    } catch (erro) {
      console.error("Erro ao ajustar o anúncio da peça:", erro);
      mostrar("warning", `O anúncio pode estar com o estoque antigo. ${erro.message || "Não foi possível ajustar."}`, repetir + link);
    }
  }

  // Depois de uma entrada nova: mostra o anúncio da peça com os botões de atualizar e reativar. Nada muda sozinho.
  async function atalhos(pecaId) {
    const caixa = document.getElementById("avisoAnuncio");
    if (!caixa) return;
    try {
      const anuncio = await window.supabaseService.buscarAnuncioDaPeca(pecaId);
      if (!anuncio) { caixa.hidden = true; return; }
      const entradas = await window.supabaseService.listarEntradasEstoque();
      desenharAtalhos(caixa, pecaId, anuncio, window.supabaseService.calcularSaldoPeca({ id: pecaId }, entradas || []).quantidadeDisponivel);
    } catch (erro) {
      console.error("Erro ao ler o anúncio da peça:", erro);
      caixa.hidden = true;
    }
  }

  let atual = null;

  function desenharAtalhos(caixa, pecaId, anuncio, saldo) {
    const situacao = window.mlAnuncios.classificar(anuncio, saldo);
    caixa.innerHTML = `<p><span class="pill pill--${situacao.pilula}">Mercado Livre: ${escapar(situacao.texto)}</span> ${window.mlAnuncios.marcas(anuncio)}</p><p class="acoes-anuncio">${window.mlAnuncios.botoes(anuncio, pecaId, saldo, { pausar: false, abrir: "Abrir anúncio" })}</p><p role="status" data-recado></p>`;
    caixa.hidden = false;
    atual = { caixa, anuncio, saldo };
  }

  const recado = texto => {
    const alvo = atual?.caixa.querySelector?.("[data-recado]");
    if (alvo) alvo.textContent = texto;
  };

  window.mlAnuncios?.ligar(document.getElementById("avisoAnuncio"), {
    avisar: recado,
    concluir(pecaId, resposta) {
      atual.anuncio.situacao = resposta.situacao;
      desenharAtalhos(atual.caixa, pecaId, atual.anuncio, atual.saldo);
    }
  });

  document.getElementById("avisoAnuncio")?.addEventListener("click", evento => {
    const botao = evento.target.closest("[data-sincronizar]");
    if (!botao) return;
    botao.disabled = true;
    sincronizar(Number(botao.dataset.sincronizar));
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
