// Veículos no anúncio já publicado: conferir o que está lá e enviar os da ficha. Quem decide é a função ml-compatibilidade.
(function () {
  const el = id => document.getElementById(id);
  const botaoConferir = el("botaoConferirVeiculos");
  const botaoEnviar = el("botaoEnviarVeiculos");
  const saida = el("resultadoEnvioVeiculos");
  let pecaId = () => null;
  let salvarFicha = async () => false;
  let pendentes = 0;

  function escaparHtml(valor) {
    return String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function noAnuncio(anuncio) {
    if (!anuncio) return "";
    const total = anuncio.total === null ? "Não foi possível ler os veículos do anúncio." : `No anúncio: ${anuncio.total} compatibilidades.`;
    return [
      total,
      anuncio.incompleto ? "O Mercado Livre ainda marca o anúncio como incompleto (a marca pode demorar a sair)." : "",
      anuncio.sugestoes ? "Há sugestões de veículos no painel do Mercado Livre." : ""
    ].filter(Boolean).map(linha => `<p>${linha}</p>`).join("");
  }

  function mostrarResposta(resposta) {
    const travado = resposta.envio === "enviando" || resposta.envio === "sem_resposta";
    pendentes = travado ? 0 : resposta.pendentes;
    botaoEnviar.disabled = !pendentes;
    const aviso = {
      criado: resposta.criados === undefined ? "" : `<p><span class="pill pill--success">Enviado</span>${Number.isInteger(resposta.criados) ? ` O Mercado Livre criou ${resposta.criados} compatibilidades.` : ""}</p>`,
      recusado: resposta.erros?.length ? `<p><span class="pill pill--warning">Recusado</span> ${resposta.enviadosAgora ? `${resposta.enviadosAgora} itens foram aceitos antes da recusa.` : "Nada foi criado."}</p><ul>${resposta.erros.map(erro => `<li>${escaparHtml(erro)}</li>`).join("")}</ul>` : "",
      enviando: `<p><span class="pill pill--warning">Sem confirmação</span> Confira no Mercado Livre. O Pátio não envia de novo.</p>`,
      sem_resposta: `<p><span class="pill pill--warning">Sem confirmação</span> Confira no Mercado Livre. O Pátio não envia de novo.</p>`
    }[resposta.envio] || "";
    saida.innerHTML = aviso + `<p>${resposta.enviados} da lista já enviados · ${resposta.pendentes} por enviar.</p>` + noAnuncio(resposta.anuncio);
  }

  async function pedir(acao, extra) {
    botaoConferir.disabled = true;
    botaoEnviar.disabled = true;
    saida.textContent = acao === "enviar" ? "Enviando ao Mercado Livre…" : "Conferindo…";
    try {
      mostrarResposta(await window.supabaseService.chamarFuncao("ml-compatibilidade", { pecaId: pecaId(), acao, ...extra }));
    } catch (erro) {
      console.error("Erro nos veículos do anúncio:", erro);
      pendentes = 0;
      saida.textContent = `${erro.message || "Não foi possível concluir."} Clique em Conferir no anúncio antes de tentar de novo.`;
    } finally {
      botaoConferir.disabled = false;
    }
  }

  async function conferir() {
    // O servidor lê a lista gravada: salva antes.
    if (!await salvarFicha()) {
      saida.textContent = "Não foi possível salvar a lista. Nada foi conferido.";
      return;
    }
    await pedir("conferir");
  }

  async function enviar() {
    const pergunta = `Enviar ${pendentes} ${pendentes === 1 ? "item" : "itens"} da lista ao anúncio?\n\nCada item pode virar várias compatibilidades. O Pátio ainda não remove o que foi enviado: a remoção é no painel do Mercado Livre.`;
    if (!pendentes || !window.confirm(pergunta)) return;
    await pedir("enviar", { conferido: pendentes });
  }

  botaoConferir.addEventListener("click", conferir);
  botaoEnviar.addEventListener("click", enviar);

  window.mlEnvioVeiculos = {
    iniciar(lerPecaId, salvar) {
      pecaId = lerPecaId;
      salvarFicha = salvar;
    },
    mostrar(publicado) { el("envioVeiculos").hidden = !publicado; },
    // A lista mudou: só volta a enviar depois de conferir.
    invalidar() {
      pendentes = 0;
      botaoEnviar.disabled = true;
      saida.textContent = "";
    }
  };
})();
