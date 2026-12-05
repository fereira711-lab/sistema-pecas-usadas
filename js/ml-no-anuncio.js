// Veículos que já estão no anúncio: ver posição e observação, alterar e remover os marcados.
// Quem decide e confere é a função ml-compatibilidade; nada muda sem clique e confirmação.
(function () {
  const el = id => document.getElementById(id);
  const MAXIMO = 200;
  let pecaId = () => null;
  let lerPosicoes = () => [];
  let lista = [];
  let detalhada = false;
  let marcados = new Set();
  let ocupado = false;

  function escaparHtml(valor) {
    return String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  const semAcento = valor => String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Cada palavra da busca precisa aparecer no nome, na posição ou na observação.
  function filtrar(itens, busca) {
    const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
    return itens.filter(item => {
      const texto = semAcento([item.nome, ...item.posicoes, item.nota].join(" "));
      return palavras.every(palavra => texto.includes(palavra));
    });
  }

  const visiveis = () => filtrar(lista, el("buscaNoAnuncio").value);

  function linha(item) {
    const marca = item.editavel
      ? `<input type="checkbox" data-id="${escaparHtml(item.id)}" aria-label="Marcar ${escaparHtml(item.nome)}"${marcados.has(item.id) ? " checked" : ""}>`
      : `<span class="pill pill--neutral">Catálogo</span>`;
    const posicao = detalhada ? item.posicoes.join("; ") || "—" : "não informada";
    const nota = detalhada ? item.nota || "—" : "não informada";
    return `<tr><td data-label="Marcar">${marca}</td><td data-label="Veículo">${escaparHtml(item.nome)}</td><td data-label="Posição">${escaparHtml(posicao)}</td><td data-label="Observação">${escaparHtml(nota)}</td></tr>`;
  }

  function desenhar() {
    el("noAnuncio").hidden = false;
    const mostrados = visiveis();
    el("linhasNoAnuncio").innerHTML = mostrados.map(linha).join("");
    el("contagemNoAnuncio").textContent = `${marcados.size} marcados de ${lista.length}`;
    const editaveis = mostrados.filter(item => item.editavel);
    el("todosNoAnuncio").checked = editaveis.length > 0 && editaveis.every(item => marcados.has(item.id));
    el("avisoNoAnuncio").textContent = !lista.length ? "O anúncio não tem veículos."
      : !detalhada ? "O Mercado Livre não devolveu posição e observação nesta leitura." : "";
    for (const botao of document.querySelectorAll("[data-mudar]")) {
      const tipo = botao.dataset.mudar;
      botao.disabled = ocupado || !marcados.size || (tipo !== "remover" && !detalhada);
    }
  }

  function marcar(evento) {
    const id = evento.target.dataset.id;
    if (!id) return;
    if (evento.target.checked) marcados.add(id);
    else marcados.delete(id);
    desenhar();
  }

  function marcarTodos(evento) {
    for (const item of visiveis().filter(item => item.editavel)) {
      if (evento.target.checked) marcados.add(item.id);
      else marcados.delete(item.id);
    }
    desenhar();
  }

  // null = não há o que fazer (a tela explica).
  function montarPedido(tipo) {
    const ids = [...marcados];
    const total = `${ids.length} ${ids.length === 1 ? "veículo" : "veículos"}`;
    if (tipo === "remover") return { pergunta: `Remover ${total} do anúncio? Não há como desfazer pelo Pátio.`, dados: { acao: "remover", ids } };
    if (tipo === "semPosicao") return { pergunta: `Tirar as posições de ${total}?`, dados: { acao: "alterar", ids, posicoes: [] } };
    if (tipo === "posicao") {
      const posicoes = lerPosicoes();
      if (!posicoes.length) return null;
      return { pergunta: `Aplicar as posições criadas a ${total}? Elas substituem as posições atuais.`, dados: { acao: "alterar", ids, posicoes } };
    }
    const nota = el("notaNoAnuncio").value.trim();
    return { pergunta: nota ? `Trocar a observação de ${total}?` : `Apagar a observação de ${total}?`, dados: { acao: "alterar", ids, nota } };
  }

  function resultado(resposta) {
    if (resposta.alteracao === "recusada") {
      return `<p><span class="pill pill--warning">Recusado</span> Nada mudou.</p><ul>${resposta.erros.map(erro => `<li>${escaparHtml(erro)}</li>`).join("")}</ul>`;
    }
    if (resposta.alteracao === "sem_resposta") return `<p><span class="pill pill--warning">Sem confirmação</span> Confira no anúncio antes de repetir.</p>`;
    if (resposta.confirmado === true) return `<p><span class="pill pill--success">Feito</span> Confirmado na leitura do anúncio.</p>`;
    return `<p><span class="pill pill--warning">Aceito</span> A leitura ainda não mostra a mudança. Confira de novo em alguns minutos.</p>`;
  }

  async function mudar(evento) {
    const tipo = evento.target.closest("[data-mudar]")?.dataset.mudar;
    if (!tipo || ocupado || !marcados.size) return;
    const saida = el("resultadoNoAnuncio");
    if (marcados.size > MAXIMO) {
      saida.textContent = `Marque no máximo ${MAXIMO} veículos por vez.`;
      return;
    }
    const pedido = montarPedido(tipo);
    if (!pedido) {
      saida.textContent = "Crie a posição primeiro, em Posições.";
      return;
    }
    if (!window.confirm(pedido.pergunta)) return;
    ocupado = true;
    desenhar();
    saida.textContent = "Enviando ao Mercado Livre…";
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-compatibilidade", { pecaId: pecaId(), ...window.mlAnuncios?.alvo?.(), ...pedido.dados });
      ocupado = false;
      if (resposta.lista) mostrar(resposta.lista, resposta.detalhada, resposta.alteracao !== "aceita");
      saida.innerHTML = resultado(resposta);
    } catch (erro) {
      console.error("Erro ao mudar veículos do anúncio:", erro);
      saida.textContent = `${erro.message || "Não foi possível concluir."} Confira no anúncio antes de repetir.`;
    } finally {
      ocupado = false;
      desenhar();
    }
  }

  // Anúncio de origem conferido: só ele pode ser copiado.
  let origem = null;

  function textoDaOrigem(dados) {
    const veiculos = `${dados.copiaveis} ${dados.copiaveis === 1 ? "veículo pode ser copiado" : "veículos podem ser copiados"}`;
    const catalogo = dados.doCatalogo ? ` ${dados.doCatalogo} do catálogo não são copiados.` : "";
    return `<p>${escaparHtml(dados.titulo || dados.anuncio)}: ${veiculos}.${catalogo}</p>`;
  }

  function textoDaCopia(resposta) {
    if (resposta.copia === "recusada") {
      return `<p><span class="pill pill--warning">Recusado</span> Nada foi copiado.</p><ul>${resposta.erros.map(erro => `<li>${escaparHtml(erro)}</li>`).join("")}</ul>`;
    }
    if (resposta.copia === "sem_resposta") return `<p><span class="pill pill--warning">Sem confirmação</span> Confira no anúncio antes de repetir.</p>`;
    if (resposta.novos > 0) return `<p><span class="pill pill--success">Copiado</span> ${resposta.novos} a mais no anúncio.</p>`;
    return `<p><span class="pill pill--warning">Aceito</span> A leitura ainda não mostra veículo novo. Confira de novo em alguns minutos.</p>`;
  }

  function esquecerOrigem() {
    origem = null;
    el("botaoCopiarAnuncio").disabled = true;
    el("resultadoCopia").textContent = "";
  }

  async function pedirCopia(dados, aviso) {
    const saida = el("resultadoCopia");
    el("botaoVerOrigem").disabled = true;
    el("botaoCopiarAnuncio").disabled = true;
    saida.textContent = aviso;
    try {
      return await window.supabaseService.chamarFuncao("ml-compatibilidade", { pecaId: pecaId(), ...window.mlAnuncios?.alvo?.(), ...dados });
    } catch (erro) {
      console.error("Erro ao copiar veículos:", erro);
      saida.textContent = erro.message || "Não foi possível concluir.";
      return null;
    } finally {
      el("botaoVerOrigem").disabled = false;
    }
  }

  async function verOrigem() {
    origem = null;
    const resposta = await pedirCopia({ acao: "origem", anuncio: el("anuncioOrigem").value }, "Lendo o anúncio…");
    if (!resposta) return;
    origem = resposta;
    el("resultadoCopia").innerHTML = textoDaOrigem(resposta);
    el("botaoCopiarAnuncio").disabled = !resposta.copiaveis;
  }

  async function copiarAnuncio() {
    if (!origem?.copiaveis) return;
    const total = `${origem.copiaveis} ${origem.copiaveis === 1 ? "veículo" : "veículos"}`;
    if (!window.confirm(`Copiar ${total} de ${origem.anuncio} para este anúncio?`)) return;
    const resposta = await pedirCopia({ acao: "copiar", anuncio: origem.anuncio, conferido: origem.copiaveis, detalhes: el("copiarDetalhes").checked }, "Copiando…");
    origem = null;
    if (!resposta) return;
    if (resposta.lista) mostrar(resposta.lista, resposta.detalhada);
    el("resultadoCopia").innerHTML = textoDaCopia(resposta);
  }

  function mostrar(itens, comDetalhes, manterMarcados = false) {
    lista = itens;
    detalhada = comDetalhes;
    marcados = new Set(manterMarcados ? [...marcados].filter(id => itens.some(item => item.id === id)) : []);
    el("resultadoNoAnuncio").textContent = "";
    desenhar();
  }

  // Sem a tela (testes), só as regras.
  if (!document.getElementById("noAnuncio")) {
    window.mlNoAnuncio = { filtrar };
    return;
  }
  el("linhasNoAnuncio").addEventListener("change", marcar);
  el("todosNoAnuncio").addEventListener("change", marcarTodos);
  el("buscaNoAnuncio").addEventListener("input", desenhar);
  el("noAnuncio").addEventListener("click", mudar);
  el("botaoVerOrigem").addEventListener("click", verOrigem);
  el("botaoCopiarAnuncio").addEventListener("click", copiarAnuncio);
  el("anuncioOrigem").addEventListener("input", esquecerOrigem);

  window.mlNoAnuncio = {
    filtrar,
    mostrar,
    iniciar(lerPecaId, posicoes) {
      pecaId = lerPecaId;
      lerPosicoes = posicoes;
    }
  };
})();
