// Veículos no anúncio já publicado: conferir o que está lá e enviar os da ficha. Quem decide é a função ml-compatibilidade.
(function () {
  const el = id => document.getElementById(id);
  const botaoConferir = el("botaoConferirVeiculos");
  const botaoEnviar = el("botaoEnviarVeiculos");
  const saida = el("resultadoEnvioVeiculos");
  let pecaId = () => null;
  let salvarFicha = async () => false;
  let pendentes = 0;
  // Posições escolhidas ([[{ id, nome }]]) e as áreas que o Mercado Livre aceita para a peça (só depois de conferir).
  const MAX_AREAS = 4;
  const MAX_POSICOES = 4;
  let posicoes = [];
  let opcoes = null;
  let marcadas = [];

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

  const nomeDaPosicao = posicao => posicao.map(area => area.nome).join(" ");
  const marcaDaPosicao = ids => [...ids].sort().join("+");

  // Área que não pode ser marcada: limite atingido ou oposta a uma já marcada.
  function areaBloqueada(opcao, escolhidas) {
    if (escolhidas.includes(opcao.id)) return false;
    return escolhidas.length >= MAX_AREAS || opcao.opostos.some(id => escolhidas.includes(id));
  }

  function desenharPosicoes() {
    el("posicoesVeiculos").hidden = !posicoes.length && !opcoes?.length;
    el("resumoPosicoes").textContent = posicoes.length
      ? "Vão junto com os itens por enviar. Os já enviados não mudam."
      : "Nenhuma posição. Use só se a peça tiver lado ou posição de montagem.";
    el("listaPosicoes").innerHTML = posicoes.map((posicao, indice) =>
      `<li><span class="pill pill--neutral">${escaparHtml(nomeDaPosicao(posicao))}</span><button type="button" class="btn btn--quiet btn--compact" data-tirar="${indice}">Remover</button></li>`).join("");
    el("novaPosicao").hidden = !opcoes?.length || posicoes.length >= MAX_POSICOES;
    el("areasPosicao").innerHTML = (opcoes || []).map(opcao =>
      `<button type="button" class="choice" data-area="${escaparHtml(opcao.id)}" aria-pressed="${marcadas.includes(opcao.id)}"${areaBloqueada(opcao, marcadas) ? " disabled" : ""}>${escaparHtml(opcao.nome)}</button>`).join("");
    el("botaoCriarPosicao").disabled = !marcadas.length;
  }

  function marcarArea(evento) {
    const id = evento.target.closest("[data-area]")?.dataset.area;
    if (!id) return;
    marcadas = marcadas.includes(id) ? marcadas.filter(item => item !== id) : [...marcadas, id];
    desenharPosicoes();
  }

  async function guardarPosicoes() {
    desenharPosicoes();
    if (!await salvarFicha()) saida.textContent = "Não foi possível salvar as posições. Use Salvar ficha.";
  }

  function criarPosicao() {
    if (!marcadas.length || posicoes.length >= MAX_POSICOES) return;
    const nova = marcadas.map(id => ({ id, nome: opcoes.find(opcao => opcao.id === id).nome }));
    marcadas = [];
    const repetida = posicoes.some(posicao => marcaDaPosicao(posicao.map(area => area.id)) === marcaDaPosicao(nova.map(area => area.id)));
    if (!repetida) posicoes = [...posicoes, nova];
    guardarPosicoes();
  }

  function tirarPosicao(evento) {
    const indice = evento.target.closest("[data-tirar]")?.dataset.tirar;
    if (indice === undefined) return;
    posicoes = posicoes.filter((_, atual) => atual !== Number(indice));
    guardarPosicoes();
  }

  function mostrarResposta(resposta) {
    if (resposta.lista !== undefined && resposta.lista !== null) window.mlNoAnuncio.mostrar(resposta.lista, resposta.detalhada);
    if (resposta.posicoes !== undefined) {
      opcoes = resposta.posicoes;
      marcadas = [];
      desenharPosicoes();
    }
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
      mostrarResposta(await window.supabaseService.chamarFuncao("ml-compatibilidade", { pecaId: pecaId(), ...window.mlAnuncios?.alvo?.(), acao, ...extra }));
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
    const comPosicao = posicoes.length ? `\nPosições: ${posicoes.map(nomeDaPosicao).join("; ")}.` : "";
    const pergunta = `Enviar ${pendentes} ${pendentes === 1 ? "item" : "itens"} da lista ao anúncio?${comPosicao}\n\nCada item pode virar várias compatibilidades. O Pátio ainda não remove o que foi enviado: a remoção é no painel do Mercado Livre.`;
    if (!pendentes || !window.confirm(pergunta)) return;
    await pedir("enviar", { conferido: pendentes, posicoes: posicoes.map(posicao => posicao.map(area => area.id)) });
  }

  botaoConferir.addEventListener("click", conferir);
  botaoEnviar.addEventListener("click", enviar);
  el("areasPosicao").addEventListener("click", marcarArea);
  el("botaoCriarPosicao").addEventListener("click", criarPosicao);
  el("listaPosicoes").addEventListener("click", tirarPosicao);

  window.mlEnvioVeiculos = {
    iniciar(lerPecaId, salvar) {
      pecaId = lerPecaId;
      salvarFicha = salvar;
      window.mlNoAnuncio.iniciar(lerPecaId, () => posicoes.map(posicao => posicao.map(area => area.id)));
    },
    mostrar(publicado) { el("envioVeiculos").hidden = !publicado; },
    ler: () => ({ posicoes }),
    definir(ficha) {
      posicoes = Array.isArray(ficha?.posicoes) ? ficha.posicoes.filter(posicao => Array.isArray(posicao) && posicao.length) : [];
      desenharPosicoes();
    },
    // A lista mudou: só volta a enviar depois de conferir.
    invalidar() {
      pendentes = 0;
      botaoEnviar.disabled = true;
      saida.textContent = "";
    }
  };
})();
