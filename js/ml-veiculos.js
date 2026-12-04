// Veículos compatíveis, escolhidos como no painel do Mercado Livre: marca, modelo, anos e tabela de versões.
// Aqui só se monta a lista, que vai para a ficha da peça. Nada é enviado ao anúncio.
(function () {
  // Teto de uma chamada de envio do Mercado Livre: 200 veículos.
  const MAXIMO = 200;
  const MAX_ANOS_POR_LEITURA = 15;

  function chave(item) {
    return [item.marca.id, item.modelo.id, item.ano.id, item.versao?.id || "", item.motor?.id || ""].join("-");
  }

  // Junta sem repetir. Um ano "com todas as versões" substitui as versões soltas dele, e vice-versa.
  function juntar(atuais, novos) {
    let lista = [...atuais];
    for (const novo of novos) {
      const mesmoAno = item => item.marca.id === novo.marca.id && item.modelo.id === novo.modelo.id
        && item.ano.id === novo.ano.id && (item.motor?.id || "") === (novo.motor?.id || "");
      lista = lista.filter(item => chave(item) !== chave(novo) && !(mesmoAno(item) && !item.versao !== !novo.versao));
      lista.push(novo);
    }
    return lista.length > MAXIMO ? null : lista;
  }

  // Peças que têm lista para copiar, menos a que está aberta.
  function pecasComVeiculos(pecas, atualId) {
    return (pecas || []).filter(peca => String(peca.id) !== String(atualId) && peca.mlFicha?.veiculos?.length);
  }

  const regras = { MAXIMO, chave, juntar, pecasComVeiculos };
  if (typeof document === "undefined" || !document.getElementById("botaoVeiculos")) {
    window.mlVeiculos = regras;
    return;
  }

  const el = id => document.getElementById(id);
  const marca = el("veiculoMarca");
  const modelo = el("veiculoModelo");
  const motor = el("veiculoMotor");
  let veiculos = [];
  let avisarMudanca = () => {};
  let origens = [];
  const pecaAtual = new URLSearchParams(window.location.search).get("pecaId");
  // Resposta atrasada de uma escolha antiga é descartada.
  let rodada = 0;

  function escaparHtml(valor) {
    return String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function avisar(texto) {
    el("avisoVeiculos").textContent = texto;
  }

  function opcoes(campo, lista, vazio) {
    campo.innerHTML = `<option value="">${vazio}</option>` + lista.map(item => `<option value="${escaparHtml(item.id)}">${escaparHtml(item.nome)}</option>`).join("");
    campo.disabled = !lista.length;
  }

  function escolhido(campo) {
    return campo.value ? { id: campo.value, nome: campo.selectedOptions[0].textContent } : null;
  }

  function marcados(lista) {
    return [...el(lista).querySelectorAll("input:checked")];
  }

  function caixa(atributos, rotulo) {
    return `<label><input type="checkbox" ${atributos}> ${escaparHtml(rotulo)}</label>`;
  }

  async function consultar(escolha) {
    const pedido = ++rodada;
    avisar("Consultando o Mercado Livre…");
    try {
      const resposta = await window.supabaseService.chamarFuncao("ml-preparar", { acao: "veiculos", ...escolha });
      if (pedido !== rodada) return null;
      avisar("");
      return resposta;
    } catch (erro) {
      if (pedido !== rodada) return null;
      console.error("Erro ao consultar veículos:", erro);
      avisar(erro.message || "Não foi possível consultar os veículos.");
      return null;
    }
  }

  function limparAnos() {
    el("blocoAnos").hidden = true;
    el("blocoVersoes").hidden = true;
    el("listaAnos").innerHTML = "";
    el("listaVersoes").innerHTML = "";
    el("todosAnos").checked = false;
    el("todasVersoes").checked = false;
  }

  async function abrir() {
    const resposta = await consultar({});
    if (!resposta) return;
    opcoes(marca, resposta.marcas, "Escolha a marca");
    opcoes(modelo, [], "Escolha a marca primeiro");
    opcoes(motor, [], "Todos");
    limparAnos();
    el("escolhaVeiculo").hidden = false;
    el("botaoVeiculos").hidden = true;
  }

  async function escolherMarca() {
    opcoes(modelo, [], "Escolha a marca primeiro");
    opcoes(motor, [], "Todos");
    limparAnos();
    rodada++;
    if (!marca.value) return;
    const resposta = await consultar({ marca: marca.value });
    if (resposta) opcoes(modelo, resposta.modelos, "Escolha o modelo");
  }

  async function escolherModelo() {
    opcoes(motor, [], "Todos");
    limparAnos();
    rodada++;
    if (!modelo.value) return;
    const resposta = await consultar({ marca: marca.value, modelo: modelo.value });
    if (!resposta) return;
    opcoes(motor, resposta.motores || [], "Todos");
    el("listaAnos").innerHTML = resposta.anos.map(ano => caixa(`value="${escaparHtml(ano.id)}" data-nome="${escaparHtml(ano.nome)}"`, ano.nome)).join("");
    el("blocoAnos").hidden = false;
    if (!resposta.anos.length) avisar("O Mercado Livre não listou anos para esse modelo.");
    else if (resposta.motores === null) avisar("A lista de motores não foi lida.");
  }

  function limparVersoes() {
    rodada++;
    el("blocoVersoes").hidden = true;
    el("listaVersoes").innerHTML = "";
    el("todasVersoes").checked = false;
    avisar("");
  }

  async function verVersoes() {
    const anos = marcados("listaAnos");
    limparVersoes();
    if (!anos.length) return avisar("Marque ao menos um ano.");
    if (anos.length > MAX_ANOS_POR_LEITURA) return avisar(`Veja as versões de até ${MAX_ANOS_POR_LEITURA} anos por vez.`);
    const nomes = Object.fromEntries(anos.map(item => [item.value, item.dataset.nome]));
    const resposta = await consultar({ marca: marca.value, modelo: modelo.value, motor: motor.value, anos: anos.map(item => item.value) });
    if (!resposta) return;
    el("listaVersoes").innerHTML = resposta.porAno.flatMap(grupo => (grupo.versoes || []).map(versao => caixa(
      `value="${escaparHtml(versao.id)}" data-nome="${escaparHtml(versao.nome)}" data-ano="${escaparHtml(grupo.ano)}" data-nome-ano="${escaparHtml(nomes[grupo.ano])}"`,
      `${nomes[grupo.ano]} · ${versao.nome}`))).join("");
    el("blocoVersoes").hidden = !el("listaVersoes").innerHTML;
    const semLeitura = resposta.porAno.filter(grupo => !grupo.versoes).map(grupo => nomes[grupo.ano]);
    const semVersao = resposta.porAno.filter(grupo => grupo.versoes && !grupo.versoes.length).map(grupo => nomes[grupo.ano]);
    avisar([
      semLeitura.length ? `Versões não lidas: ${semLeitura.join(", ")}.` : "",
      semVersao.length ? `Sem versão listada: ${semVersao.join(", ")}.` : ""
    ].filter(Boolean).join(" "));
  }

  function adicionar(novos) {
    const lista = juntar(veiculos, novos);
    if (!lista) return avisar(`A lista aceita até ${MAXIMO} veículos.`);
    veiculos = lista;
    avisar("");
    mostrar();
    avisarMudanca();
  }

  function montar(ano, versao) {
    return { marca: escolhido(marca), modelo: escolhido(modelo), ano, versao, motor: escolhido(motor) };
  }

  function adicionarAnos() {
    const anos = marcados("listaAnos");
    if (!anos.length) return avisar("Marque ao menos um ano.");
    adicionar(anos.map(item => montar({ id: item.value, nome: item.dataset.nome }, null)));
  }

  function adicionarVersoes() {
    const linhas = marcados("listaVersoes");
    if (!linhas.length) return avisar("Marque ao menos uma versão.");
    adicionar(linhas.map(item => montar({ id: item.dataset.ano, nome: item.dataset.nomeAno }, { id: item.value, nome: item.dataset.nome })));
  }

  async function listarOrigensDeCopia() {
    avisar("Procurando peças com veículos…");
    try {
      origens = pecasComVeiculos(await window.supabaseService.listarPecas(), pecaAtual);
    } catch (erro) {
      console.error("Erro ao listar peças:", erro);
      return avisar("Não foi possível listar as peças.");
    }
    el("campoCopia").hidden = !origens.length;
    el("pecaOrigemVeiculos").innerHTML = origens.map((peca, indice) => `<option value="${indice}">${escaparHtml([peca.nome, peca.sku].filter(Boolean).join(" · "))} (${peca.mlFicha.veiculos.length})</option>`).join("");
    avisar(origens.length ? "" : "Nenhuma outra peça tem lista de veículos salva.");
  }

  function copiar() {
    const ficha = origens[Number(el("pecaOrigemVeiculos").value)]?.mlFicha;
    if (!ficha) return;
    const observacao = el("observacaoVeiculos");
    if (!observacao.value.trim() && ficha.observacaoVeiculos) observacao.value = ficha.observacaoVeiculos;
    el("campoCopia").hidden = true;
    // Soma à lista atual, sem repetir.
    adicionar(ficha.veiculos);
  }

  function mostrar() {
    el("resumoVeiculos").textContent = veiculos.length
      ? `${veiculos.length} ${veiculos.length === 1 ? "item na lista" : "itens na lista"}.`
      : "Nenhum veículo na lista.";
    el("tabelaVeiculos").hidden = !veiculos.length;
    el("listaVeiculos").innerHTML = veiculos.map((item, indice) => `
      <tr>
        <td data-label="Marca">${escaparHtml(item.marca.nome)}</td>
        <td data-label="Modelo">${escaparHtml(item.modelo.nome)}</td>
        <td data-label="Ano">${escaparHtml(item.ano.nome)}</td>
        <td data-label="Versão">${escaparHtml(item.versao?.nome || "Todas")}</td>
        <td data-label="Motor">${escaparHtml(item.motor?.nome || "Todos")}</td>
        <td class="cell-acoes"><button type="button" class="btn btn--secondary" data-remover="${indice}">Remover</button></td>
      </tr>`).join("");
  }

  function remover(evento) {
    const indice = evento.target.closest("[data-remover]")?.dataset.remover;
    if (indice === undefined) return;
    veiculos = veiculos.filter((_, posicao) => posicao !== Number(indice));
    mostrar();
    avisarMudanca();
  }

  function marcarTodos(origem, lista) {
    el(origem).addEventListener("change", () => {
      el(lista).querySelectorAll("input").forEach(item => { item.checked = el(origem).checked; });
      if (lista === "listaAnos") limparVersoes();
    });
  }

  el("botaoVeiculos").addEventListener("click", abrir);
  el("botaoCopiarVeiculos").addEventListener("click", listarOrigensDeCopia);
  el("botaoAplicarCopia").addEventListener("click", copiar);
  marca.addEventListener("change", escolherMarca);
  modelo.addEventListener("change", escolherModelo);
  motor.addEventListener("change", limparVersoes);
  el("listaAnos").addEventListener("change", limparVersoes);
  marcarTodos("todosAnos", "listaAnos");
  marcarTodos("todasVersoes", "listaVersoes");
  el("botaoVersoes").addEventListener("click", verVersoes);
  el("botaoAdicionarAnos").addEventListener("click", adicionarAnos);
  el("botaoAdicionarVersoes").addEventListener("click", adicionarVersoes);
  el("listaVeiculos").addEventListener("click", remover);
  el("observacaoVeiculos").addEventListener("change", () => avisarMudanca());
  mostrar();

  window.mlVeiculos = {
    ...regras,
    aoMudar(funcao) { avisarMudanca = funcao; },
    ler: () => ({ veiculos, observacaoVeiculos: el("observacaoVeiculos").value.trim() }),
    definir(ficha) {
      veiculos = Array.isArray(ficha.veiculos) ? ficha.veiculos.filter(item => item?.marca && item.modelo && item.ano) : [];
      el("observacaoVeiculos").value = ficha.observacaoVeiculos || "";
      mostrar();
    }
  };
})();
