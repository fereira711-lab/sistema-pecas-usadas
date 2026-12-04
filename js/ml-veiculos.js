// Veículos compatíveis, escolhidos como no painel do Mercado Livre: filtros de marcar vários e tabela de resultados.
// Aqui só se monta a lista, que vai para a ficha da peça. Nada é enviado ao anúncio.
(function () {
  // Teto de uma chamada de envio do Mercado Livre: 200 veículos.
  const MAXIMO = 200;
  const MAX_ANOS_POR_LEITURA = 15;
  // Uma busca faz uma leitura por modelo, ano e motor marcados.
  const MAX_LEITURAS_BUSCA = 60;
  const MAX_MARCAS = 5;
  const MAX_MODELOS = 10;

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

  // Linhas da tabela a partir das versões lidas. Ano sem versão listada vira uma linha "Todas".
  function montarLinhas(modelo, motor, porAno, anos) {
    return porAno.filter(grupo => grupo.versoes).flatMap(grupo => (grupo.versoes.length ? grupo.versoes : [null]).map(versao => ({
      marca: modelo.marca,
      modelo: { id: modelo.id, nome: modelo.nome },
      ano: { id: grupo.ano, nome: anos.get(grupo.ano) },
      versao: versao ? { id: versao.id, nome: versao.nome } : null,
      motor: motor ? { id: motor.id, nome: motor.nome } : null
    })));
  }

  const regras = { MAXIMO, chave, juntar, pecasComVeiculos, montarLinhas };
  if (typeof document === "undefined" || !document.getElementById("botaoVeiculos")) {
    window.mlVeiculos = regras;
    return;
  }

  const el = id => document.getElementById(id);
  const FILTROS = [
    { id: "marca", nome: "Marca" },
    { id: "modelo", nome: "Modelo" },
    { id: "ano", nome: "Ano" },
    { id: "versao", nome: "Versão" },
    { id: "motor", nome: "Motor" }
  ];
  // O que está marcado em cada filtro: id -> opção.
  const marcado = Object.fromEntries(FILTROS.map(filtro => [filtro.id, new Map()]));
  const modelosDaMarca = new Map();
  const dadosDoModelo = new Map();
  let marcas = null;
  let resultados = [];
  const selecionadas = new Set();
  let verSelecao = false;
  let veiculos = [];
  let avisarMudanca = () => {};
  let origens = [];
  const pecaAtual = new URLSearchParams(window.location.search).get("pecaId");
  // Resposta atrasada de uma escolha antiga é descartada.
  let rodada = 0;

  function escaparHtml(valor) {
    return String(valor ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function semAcento(valor) {
    return String(valor).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  }

  function avisar(texto) {
    el("avisoVeiculos").textContent = texto;
  }

  async function consultar(escolha) {
    avisar("Consultando o Mercado Livre…");
    const resposta = await window.supabaseService.chamarFuncao("ml-preparar", { acao: "veiculos", ...escolha });
    avisar("");
    return resposta;
  }

  async function carregarMarcas() {
    marcas ??= (await consultar({})).marcas;
  }

  async function carregarModelos() {
    for (const marca of marcado.marca.values()) {
      if (modelosDaMarca.has(marca.id)) continue;
      const { modelos } = await consultar({ marca: marca.id });
      modelosDaMarca.set(marca.id, modelos.map(item => ({ ...item, marca: { id: marca.id, nome: marca.nome } })));
    }
  }

  // Anos e motores de cada modelo marcado.
  async function carregarDadosDosModelos() {
    for (const modelo of marcado.modelo.values()) {
      if (dadosDoModelo.has(modelo.id)) continue;
      const resposta = await consultar({ marca: modelo.marca.id, modelo: modelo.id });
      dadosDoModelo.set(modelo.id, { anos: resposta.anos, motores: resposta.motores });
      if (resposta.motores === null) avisar(`Os motores de ${modelo.nome} não foram lidos.`);
    }
  }

  function unir(listas, ordem) {
    const porId = new Map(listas.flat().map(item => [item.id, item]));
    return [...porId.values()].sort((a, b) => ordem * a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
  }

  function opcoesDe(filtro) {
    if (filtro === "marca") return marcas || [];
    if (filtro === "modelo") return unir([...marcado.marca.keys()].map(id => modelosDaMarca.get(id) || []), 1);
    if (filtro === "versao") return unir(resultados.filter(linha => linha.versao).map(linha => linha.versao), 1);
    const dados = [...marcado.modelo.keys()].map(id => dadosDoModelo.get(id)).filter(Boolean);
    return filtro === "ano" ? unir(dados.map(item => item.anos), -1) : unir(dados.map(item => item.motores || []), 1);
  }

  function nomeDaOpcao(filtro, opcao) {
    return filtro === "modelo" && marcado.marca.size > 1 ? `${opcao.marca.nome} ${opcao.nome}` : opcao.nome;
  }

  function caixaDe(filtro) {
    return el("filtrosVeiculo").querySelector(`[data-filtro="${filtro}"]`);
  }

  function vazioDe(filtro) {
    if (filtro === "modelo" && !marcado.marca.size) return "Escolha a marca primeiro.";
    if ((filtro === "ano" || filtro === "motor") && !marcado.modelo.size) return "Escolha o modelo primeiro.";
    if (filtro === "versao" && !resultados.length) return "Busque os veículos primeiro.";
    return "Nada encontrado.";
  }

  function desenharContagens() {
    for (const { id } of FILTROS) {
      const quantos = marcado[id].size;
      const todos = quantos > 1 && quantos === opcoesDe(id).length;
      caixaDe(id).querySelector("[data-contagem]").textContent = quantos ? `${quantos} ${todos ? "todos" : quantos === 1 ? "selecionado" : "selecionados"}` : "Escolher";
    }
  }

  function desenharOpcoes(filtro) {
    const caixa = caixaDe(filtro);
    const busca = semAcento(caixa.querySelector("[data-busca]").value);
    const opcoes = opcoesDe(filtro).filter(item => semAcento(nomeDaOpcao(filtro, item)).includes(busca));
    caixa.querySelector("[data-lista]").innerHTML = opcoes.length
      ? opcoes.map(item => `<label><input type="checkbox" value="${escaparHtml(item.id)}"${marcado[filtro].has(item.id) ? " checked" : ""}> ${escaparHtml(nomeDaOpcao(filtro, item))}</label>`).join("")
      : `<p>${vazioDe(filtro)}</p>`;
    caixa.querySelector("[data-todas]").checked = opcoes.length > 0 && opcoes.every(item => marcado[filtro].has(item.id));
  }

  function descartarResultados() {
    rodada++;
    resultados = [];
    selecionadas.clear();
    marcado.versao.clear();
    desenharResultados();
  }

  // Mudou um filtro: o que dependia dele deixa de valer.
  function aposMarcar(filtro) {
    if (filtro === "versao") return desenharResultados();
    if (filtro === "marca") {
      for (const [id, modelo] of marcado.modelo) if (!marcado.marca.has(modelo.marca.id)) marcado.modelo.delete(id);
    }
    if (filtro === "marca" || filtro === "modelo") {
      marcado.ano.clear();
      marcado.motor.clear();
    }
    descartarResultados();
  }

  function marcar(filtro, ids, ligado) {
    const opcoes = new Map(opcoesDe(filtro).map(item => [item.id, item]));
    for (const id of ids) {
      if (ligado) marcado[filtro].set(id, opcoes.get(id));
      else marcado[filtro].delete(id);
    }
    const limite = { marca: MAX_MARCAS, modelo: MAX_MODELOS }[filtro];
    if (limite && marcado[filtro].size > limite) {
      [...marcado[filtro].keys()].slice(limite).forEach(id => marcado[filtro].delete(id));
      avisar(`Marque até ${limite} ${filtro === "marca" ? "marcas" : "modelos"} por busca.`);
    } else {
      avisar("");
    }
    aposMarcar(filtro);
    desenharOpcoes(filtro);
    desenharContagens();
  }

  // As opções são lidas só quando o filtro é aberto.
  async function abrirFiltro(filtro) {
    const caixa = caixaDe(filtro);
    el("filtrosVeiculo").querySelectorAll("details[open]").forEach(outra => { if (outra !== caixa) outra.open = false; });
    caixa.querySelector("[data-lista]").innerHTML = "<p>Carregando…</p>";
    try {
      if (filtro === "marca") await carregarMarcas();
      if (filtro === "modelo") await carregarModelos();
      if (filtro === "ano" || filtro === "motor") await carregarDadosDosModelos();
    } catch (erro) {
      console.error("Erro ao consultar veículos:", erro);
      avisar(erro.message || "Não foi possível consultar os veículos.");
    }
    desenharOpcoes(filtro);
    desenharContagens();
  }

  function montarFiltros() {
    el("filtrosVeiculo").innerHTML = FILTROS.map(({ id, nome }) => `
      <details class="filtro" data-filtro="${id}">
        <summary class="btn btn--secondary">${nome}: <span data-contagem>Escolher</span> <i class="ri-arrow-down-s-line" aria-hidden="true"></i></summary>
        <div class="filtro__painel">
          <input type="search" class="input" placeholder="Buscar" aria-label="Buscar em ${nome}" data-busca>
          <label class="filtro__todas"><input type="checkbox" data-todas> Todas as opções</label>
          <div class="filtro__lista" data-lista></div>
        </div>
      </details>`).join("");
    for (const { id } of FILTROS) {
      const caixa = caixaDe(id);
      caixa.addEventListener("toggle", () => { if (caixa.open) abrirFiltro(id); });
      caixa.querySelector("[data-busca]").addEventListener("input", () => desenharOpcoes(id));
      caixa.querySelector("[data-todas]").addEventListener("change", evento => {
        marcar(id, [...caixa.querySelectorAll("[data-lista] input")].map(item => item.value), evento.target.checked);
      });
      caixa.querySelector("[data-lista]").addEventListener("change", evento => marcar(id, [evento.target.value], evento.target.checked));
    }
  }

  async function buscar() {
    if (!marcado.modelo.size || !marcado.ano.size) return avisar("Marque marca, modelo e ao menos um ano.");
    descartarResultados();
    const pedido = rodada;
    const botao = el("botaoBuscarVeiculos");
    botao.disabled = true;
    try {
      await carregarDadosDosModelos();
      const leituras = [];
      for (const modelo of marcado.modelo.values()) {
        const dados = dadosDoModelo.get(modelo.id);
        const anos = dados.anos.filter(ano => marcado.ano.has(ano.id));
        const motores = marcado.motor.size ? (dados.motores || []).filter(motor => marcado.motor.has(motor.id)) : [null];
        for (const motor of motores) if (anos.length) leituras.push({ modelo, motor, anos });
      }
      const total = leituras.reduce((soma, item) => soma + item.anos.length, 0);
      if (!total) return avisar("Nenhum veículo com essa combinação.");
      if (total > MAX_LEITURAS_BUSCA) return avisar("Busca grande demais. Marque menos modelos, anos ou motores.");

      const achados = [];
      const semLeitura = new Set();
      for (const { modelo, motor, anos } of leituras) {
        const nomes = new Map(anos.map(ano => [ano.id, ano.nome]));
        for (let inicio = 0; inicio < anos.length; inicio += MAX_ANOS_POR_LEITURA) {
          const bloco = anos.slice(inicio, inicio + MAX_ANOS_POR_LEITURA);
          const { porAno } = await consultar({ marca: modelo.marca.id, modelo: modelo.id, motor: motor?.id || "", anos: bloco.map(ano => ano.id) });
          if (pedido !== rodada) return;
          achados.push(...montarLinhas(modelo, motor, porAno, nomes));
          porAno.filter(grupo => !grupo.versoes).forEach(grupo => semLeitura.add(`${modelo.nome} ${nomes.get(grupo.ano)}`));
        }
      }
      resultados = achados;
      desenharResultados();
      desenharContagens();
      avisar(semLeitura.size ? `Não foi possível ler: ${[...semLeitura].join(", ")}.` : achados.length ? "" : "Nenhum veículo encontrado.");
    } catch (erro) {
      console.error("Erro ao buscar veículos:", erro);
      avisar(erro.message || "Não foi possível buscar os veículos.");
    } finally {
      botao.disabled = false;
    }
  }

  function linhasVisiveis() {
    return resultados.filter(linha => (!marcado.versao.size || (linha.versao && marcado.versao.has(linha.versao.id)))
      && (!verSelecao || selecionadas.has(chave(linha))));
  }

  function desenharResultados() {
    const linhas = linhasVisiveis();
    el("resultadoVeiculos").hidden = !resultados.length;
    el("linhasResultado").innerHTML = linhas.map(item => `
      <tr>
        <td data-label="Selecionar"><input type="checkbox" value="${escaparHtml(chave(item))}" aria-label="Selecionar ${escaparHtml(`${item.modelo.nome} ${item.ano.nome} ${item.versao?.nome || ""}`)}"${selecionadas.has(chave(item)) ? " checked" : ""}></td>
        <td data-label="Marca">${escaparHtml(item.marca.nome)}</td>
        <td data-label="Modelo">${escaparHtml(item.modelo.nome)}</td>
        <td data-label="Ano">${escaparHtml(item.ano.nome)}</td>
        <td data-label="Versão">${escaparHtml(item.versao?.nome || "Todas")}</td>
        <td data-label="Motor">${escaparHtml(item.motor?.nome || "Todos")}</td>
      </tr>`).join("");
    el("todosResultados").checked = linhas.length > 0 && linhas.every(item => selecionadas.has(chave(item)));
    el("contagemResultados").textContent = `${selecionadas.size} ${selecionadas.size === 1 ? "selecionado" : "selecionados"} de ${resultados.length}`;
    el("botaoVerSelecao").setAttribute("aria-pressed", String(verSelecao));
    el("botaoVerSelecao").textContent = verSelecao ? "Ver todos" : "Ver seleção";
  }

  function selecionar(chaves, ligado) {
    chaves.forEach(item => (ligado ? selecionadas.add(item) : selecionadas.delete(item)));
    desenharResultados();
  }

  function limpar() {
    FILTROS.forEach(({ id }) => {
      marcado[id].clear();
      caixaDe(id).open = false;
      caixaDe(id).querySelector("[data-busca]").value = "";
    });
    verSelecao = false;
    descartarResultados();
    desenharContagens();
    avisar("");
  }

  function abrir(evento) {
    // Sem isto o mesmo clique fecharia o filtro que está sendo aberto.
    evento.stopPropagation();
    el("escolhaVeiculo").hidden = false;
    el("botaoVeiculos").hidden = true;
    caixaDe("marca").open = true;
  }

  function adicionar(novos) {
    const lista = juntar(veiculos, novos);
    if (!lista) return avisar(`A lista aceita até ${MAXIMO} veículos.`);
    veiculos = lista;
    avisar("");
    mostrar();
    avisarMudanca();
    return true;
  }

  function adicionarSelecionados() {
    const novos = resultados.filter(item => selecionadas.has(chave(item)));
    if (!novos.length) return avisar("Marque ao menos um veículo na tabela.");
    if (adicionar(novos)) {
      selecionadas.clear();
      verSelecao = false;
      desenharResultados();
    }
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

  montarFiltros();
  document.addEventListener("click", evento => {
    // Clique fora fecha o filtro aberto. Elemento já redesenhado não conta.
    if (!evento.target.isConnected) return;
    el("filtrosVeiculo").querySelectorAll("details[open]").forEach(caixa => { if (!caixa.contains(evento.target)) caixa.open = false; });
  });
  el("botaoVeiculos").addEventListener("click", abrir);
  el("botaoBuscarVeiculos").addEventListener("click", buscar);
  el("botaoLimparVeiculos").addEventListener("click", limpar);
  el("todosResultados").addEventListener("change", evento => selecionar(linhasVisiveis().map(chave), evento.target.checked));
  el("linhasResultado").addEventListener("change", evento => selecionar([evento.target.value], evento.target.checked));
  el("botaoVerSelecao").addEventListener("click", () => { verSelecao = !verSelecao; desenharResultados(); });
  el("botaoAdicionarSelecionados").addEventListener("click", adicionarSelecionados);
  el("botaoCopiarVeiculos").addEventListener("click", listarOrigensDeCopia);
  el("botaoAplicarCopia").addEventListener("click", copiar);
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
