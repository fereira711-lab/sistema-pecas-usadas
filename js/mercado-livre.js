// Mercado Livre: situação da conexão e botão de conectar. Toda a conversa com o Mercado Livre
// fica nas funções do Supabase; a tela nunca recebe token nem a chave do aplicativo.
(function () {
  const resumo = document.getElementById("resumoMercadoLivre");
  const mensagem = document.getElementById("mensagemMercadoLivre");
  const botaoAtualizar = document.getElementById("botaoAtualizarMl");
  const botaoConectar = document.getElementById("botaoConectarMl");
  const pilula = document.getElementById("situacaoMl");
  const detalhe = document.getElementById("detalheMl");
  const cartaoConfiguracao = document.getElementById("cartaoConfiguracaoMl");
  const enderecoRetorno = document.getElementById("enderecoRetornoMl");

  const RESULTADOS = {
    conectada: ["Conta conectada.", "success"],
    cancelada: ["A autorização foi cancelada no Mercado Livre.", ""],
    conta_recusada: ["Essa não é a conta de teste, por isso nada foi gravado. Abra o sistema numa janela anônima e entre com a conta de teste vendedora.", ""],
    falhou: ["O Mercado Livre não concluiu a conexão. Tente de novo.", ""]
  };

  const SITUACOES = {
    conectada: ["Conectada", "pill--success", "Conectar de novo"],
    login_necessario: ["Precisa entrar de novo", "pill--warning", "Conectar de novo"],
    desconectada: ["Não conectada", "pill--neutral", "Conectar conta"]
  };

  function avisar(texto, tipo = "") {
    mensagem.textContent = texto;
    mensagem.className = `page-message${tipo ? ` page-message--${tipo}` : ""}`;
  }

  function formatarDataHora(valor) {
    const data = new Date(valor);
    return Number.isNaN(data.getTime()) ? "—" : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  function mostrar(dados) {
    const [rotulo, classe, textoBotao] = SITUACOES[dados.situacao] || SITUACOES.desconectada;
    pilula.textContent = rotulo;
    pilula.className = `pill ${classe}`;

    if (dados.situacao === "conectada") {
      resumo.textContent = `Conectado como ${dados.apelido || dados.conta_id}`;
      detalhe.textContent = `Conta ${dados.conta_id}${dados.conta_teste ? " (teste)" : ""}, conectada em ${formatarDataHora(dados.conectado_em)}. A autorização é renovada automaticamente.`;
    } else {
      resumo.textContent = "Nenhuma conta em uso";
      detalhe.textContent = dados.motivo || "";
    }

    botaoConectar.lastChild.textContent = textoBotao;
    botaoConectar.hidden = !dados.configurado;
    cartaoConfiguracao.hidden = dados.configurado;
    enderecoRetorno.textContent = dados.endereco_retorno || "";
  }

  async function atualizar() {
    botaoAtualizar.disabled = true;
    try {
      mostrar(await window.supabaseService.chamarFuncao("ml-situacao"));
    } catch (erro) {
      console.error("Erro ao consultar o Mercado Livre:", erro);
      // Sem resposta não é o mesmo que desconectado.
      resumo.textContent = "Situação não conferida";
      pilula.textContent = "Não conferida";
      pilula.className = "pill pill--warning";
      detalhe.textContent = "";
      avisar(erro.message || "Não foi possível consultar agora.");
    } finally {
      botaoAtualizar.disabled = false;
    }
  }

  async function conectar() {
    botaoConectar.disabled = true;
    avisar("Abrindo o Mercado Livre…");
    try {
      const { url } = await window.supabaseService.chamarFuncao("ml-conectar");
      window.location.assign(url);
    } catch (erro) {
      console.error("Erro ao iniciar a conexão:", erro);
      avisar(erro.message || "Não foi possível iniciar a conexão.");
      botaoConectar.disabled = false;
    }
  }

  function mostrarResultadoDoRetorno() {
    const parametros = new URLSearchParams(window.location.search);
    const resultado = RESULTADOS[parametros.get("ml")];
    if (!resultado) return;
    avisar(resultado[0], resultado[1]);
    window.history.replaceState(null, "", window.location.pathname);
  }

  botaoAtualizar.addEventListener("click", () => {
    avisar("");
    atualizar();
  });
  botaoConectar.addEventListener("click", conectar);

  document.addEventListener("auth:sessao-ok", () => {
    mostrarResultadoDoRetorno();
    atualizar();
  });
})();
