// Perguntas novas e respondidas. Ler e responder passam pela função ml-perguntas; quem envia é a pessoa, no botão.
(function () {
  const cartao = document.getElementById("cartaoPerguntas");
  const lista = document.getElementById("listaPerguntas");
  const resumo = document.getElementById("resumoPerguntas");
  const botaoLer = document.getElementById("botaoPerguntas");
  const regras = window.mlPerguntasRegras;
  const filtro = document.getElementById("filtroPerguntas");
  let perguntas = [];
  let situacao = "novas";
  let pedido = 0;

  function escaparHtml(valor) {
    return String(valor ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function formatarDataHora(valor) {
    const data = new Date(valor);
    return Number.isNaN(data.getTime()) ? "" : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  function cabecalho(pergunta) {
    const nome = pergunta.peca?.nome || "Anúncio sem peça ligada no sistema";
    return `
        <p class="card__subtitle">${escaparHtml([nome, pergunta.titulo, pergunta.itemId, formatarDataHora(pergunta.perguntadaEm)].filter(Boolean).join(" · "))}</p>
        <p><strong>${escaparHtml(pergunta.texto)}</strong></p>`;
  }

  function montarRespondida(pergunta) {
    const quando = formatarDataHora(pergunta.respondidaEm);
    return `
      <article class="card">${cabecalho(pergunta)}
        <p>${escaparHtml(pergunta.resposta || "O Mercado Livre não devolveu o texto da resposta.")}</p>
        ${quando ? `<p class="card__subtitle">Respondida em ${escaparHtml(quando)}</p>` : ""}
      </article>`;
  }

  function montar(pergunta) {
    const prontas = regras.respostasProntas(pergunta.peca)
      .map((item, indice) => `<button type="button" class="btn btn--secondary" data-pronta="${indice}">${escaparHtml(item.nome)}</button>`)
      .join(" ");
    return `
      <article class="card" data-pergunta="${pergunta.id}">${cabecalho(pergunta)}
        ${prontas ? `<p>${prontas}</p>` : ""}
        <div class="field">
          <label class="field__label" for="resposta${pergunta.id}">Sua resposta</label>
          <textarea id="resposta${pergunta.id}" class="input" rows="3" maxlength="2000"></textarea>
        </div>
        <p><button type="button" class="btn btn--primary" data-enviar>Enviar resposta</button></p>
        <p role="status" data-retorno></p>
      </article>`;
  }

  async function ler() {
    const atual = ++pedido;
    const respondidas = situacao === "respondidas";
    botaoLer.disabled = true;
    resumo.textContent = "Lendo as perguntas…";
    lista.innerHTML = "";
    try {
      const dados = await window.supabaseService.chamarFuncao("ml-perguntas", { acao: "listar", situacao });
      // Trocou de aba no meio da leitura: a resposta antiga é descartada.
      if (atual !== pedido) return;
      perguntas = dados.perguntas;
      lista.innerHTML = perguntas.map(respondidas ? montarRespondida : montar).join("");
      const rotulo = respondidas ? "respondida" : "aguardando resposta";
      const plural = respondidas && dados.total !== 1 ? "s" : "";
      resumo.textContent = [
        dados.total ? `${dados.total} ${rotulo}${plural}` : `Nenhuma pergunta ${rotulo}`,
        dados.total > perguntas.length + dados.ignoradas ? `mostrando ${perguntas.length} ${respondidas ? "mais recentes" : "mais antigas"}` : "",
        dados.ignoradas ? `${dados.ignoradas} não puderam ser lidas` : ""
      ].filter(Boolean).join(" · ");
    } catch (erro) {
      if (atual !== pedido) return;
      console.error("Erro ao ler perguntas:", erro);
      // Falha de leitura não é o mesmo que não ter pergunta.
      resumo.textContent = erro.message || "Não foi possível ler as perguntas.";
    } finally {
      if (atual === pedido) botaoLer.disabled = false;
    }
  }

  async function enviar(artigo, pergunta, botao) {
    const campo = artigo.querySelector("textarea");
    const retorno = artigo.querySelector("[data-retorno]");
    const texto = campo.value.trim();
    if (!texto) {
      retorno.textContent = "Escreva a resposta antes de enviar.";
      return;
    }
    if (!window.confirm(`Enviar esta resposta? Depois de enviada ela não pode ser editada.\n\n${texto}`)) return;

    botao.disabled = true;
    campo.disabled = true;
    retorno.textContent = "Enviando…";
    try {
      const dados = await window.supabaseService.chamarFuncao("ml-perguntas", { acao: "responder", perguntaId: pergunta.id, texto });
      if (dados.estado === "enviada") {
        retorno.textContent = "Resposta enviada. Ela aparece na aba Respondidas.";
        return;
      }
      if (dados.estado === "recusada") {
        retorno.textContent = `O Mercado Livre recusou a resposta. ${dados.motivo || ""}`.trim();
        botao.disabled = false;
        campo.disabled = false;
        return;
      }
      retorno.textContent = "O envio ficou sem confirmação. Leia as perguntas de novo antes de tentar outra vez.";
    } catch (erro) {
      console.error("Erro ao responder:", erro);
      retorno.textContent = `${erro.message || "Não foi possível enviar."} Leia as perguntas de novo antes de tentar outra vez.`;
    }
  }

  lista.addEventListener("click", evento => {
    const botao = evento.target.closest("button");
    const artigo = botao?.closest("[data-pergunta]");
    if (!artigo) return;
    const pergunta = perguntas.find(item => String(item.id) === artigo.dataset.pergunta);
    if (!pergunta) return;

    if (botao.dataset.pronta !== undefined) {
      const campo = artigo.querySelector("textarea");
      if (campo.disabled) return;
      const pronta = regras.respostasProntas(pergunta.peca)[Number(botao.dataset.pronta)].texto;
      // Acrescenta ao que já foi escrito, sem apagar nada; a saudação não se repete.
      campo.value = campo.value.trim() ? `${campo.value.trim()} ${pronta.replace(/^Olá! /, "")}` : pronta;
      campo.focus();
    } else if (botao.hasAttribute("data-enviar")) {
      enviar(artigo, pergunta, botao);
    }
  });

  filtro.addEventListener("click", evento => {
    const botao = evento.target.closest("[data-situacao]");
    if (!botao || botao.dataset.situacao === situacao) return;
    situacao = botao.dataset.situacao;
    filtro.querySelectorAll("[data-situacao]").forEach(item => item.setAttribute("aria-pressed", String(item === botao)));
    ler();
  });
  botaoLer.addEventListener("click", ler);
  document.addEventListener("auth:sessao-ok", () => { cartao.hidden = false; });
})();
