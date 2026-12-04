// Como o histórico de um anúncio aparece na tela. Funções puras: recebem as linhas de
// ml_anuncio_historico e devolvem textos; quem grava o histórico é o servidor.
(function () {
  const SITUACOES = { active: "Ativo", paused: "Pausado", closed: "Encerrado", under_review: "Em revisão", inactive: "Inativo" };
  const DETALHES = { out_of_stock: "sem estoque", deleted: "excluído", waiting_for_patch: "aguardando correção", suspended: "suspenso", forbidden: "bloqueado", expired: "vencido" };
  const PEDIDOS = {
    paid: "pago", confirmed: "confirmado", cancelled: "cancelado", payment_required: "aguardando pagamento",
    payment_in_process: "pagamento em análise", partially_paid: "pago em parte", partially_refunded: "reembolsado em parte", invalid: "invalidado"
  };
  const CAMPOS = {
    status: "situação", preco: "preço", quantidade: "quantidade", titulo: "título", fotos: "fotos", descricao: "descrição", automacao: "automação de preço",
    tipo: "tipo de anúncio", garantia: "garantia", retirada: "retirada", condicao: "condição", caracteristicas: "características"
  };
  const TIPOS = { gold_special: "Clássico", gold_pro: "Premium", free: "Grátis" };
  const TENTATIVAS = { pausar: "pausar", reativar: "reativar", sincronizar: "ajustar ao estoque", descricao: "enviar a descrição", editar: "editar" };

  const moeda = valor => window.moedaUtils.formatarMoedaBR(Number(valor));

  function situacao(valor) {
    const [status, ...detalhes] = String(valor || "").split(":");
    const motivos = detalhes.filter(item => item !== "paused_by_seller").map(item => DETALHES[item] || item);
    return `${SITUACOES[status] || status}${motivos.length ? ` (${motivos.join(", ")})` : ""}`;
  }

  function automacao(valor) {
    const [tem, status] = String(valor || "").split(":");
    if (tem !== "sim") return "desligada";
    return status && status.toUpperCase() !== "ACTIVE" ? `ligada (${status})` : "ligada";
  }

  const situacaoDoPedido = valor => PEDIDOS[valor] || valor || "sem situação";
  const nomeDoCampo = campo => CAMPOS[campo] || campo || "anúncio";

  // texto = a frase da linha; textos = antes e depois de um texto longo, mostrados sob demanda.
  function descrever(linha) {
    if (linha.evento === "venda") {
      const partes = [`Pedido ${linha.pedido_id} ${situacaoDoPedido(linha.depois)}`,
        linha.quantidade ? `${linha.quantidade} un.` : "", linha.valor ? moeda(linha.valor) : ""];
      return { texto: partes.filter(Boolean).join(" · ") };
    }
    if (linha.evento === "tentativa") return { texto: `Não deu certo ${TENTATIVAS[linha.campo] || linha.campo}: ${linha.depois}` };

    const { campo, antes, depois } = linha;
    if (campo === "status") return { texto: `Situação: ${situacao(antes)} → ${situacao(depois)}` };
    if (campo === "preco") return { texto: `Preço: ${moeda(antes)} → ${moeda(depois)}` };
    if (campo === "quantidade") return { texto: `Quantidade no anúncio: ${antes} → ${depois}` };
    if (campo === "titulo") return { texto: `Título: "${antes}" → "${depois}"` };
    if (campo === "fotos") return { texto: antes === depois ? `Fotos trocadas ou reordenadas (${depois})` : `Fotos: ${antes} → ${depois}` };
    if (campo === "descricao") return { texto: "Descrição alterada", textos: { antes: antes || "(sem descrição)", depois: depois || "(sem descrição)" } };
    if (campo === "tipo") return { texto: `Tipo de anúncio: ${TIPOS[antes] || antes} → ${TIPOS[depois] || depois}` };
    if (campo === "garantia") return { texto: `Garantia: ${antes} → ${depois}` };
    if (campo === "retirada") return { texto: `Retirar pessoalmente: ${antes === "sim" ? "oferece" : "não oferece"} → ${depois === "sim" ? "oferece" : "não oferece"}` };
    if (campo === "condicao") return { texto: `Condição: ${antes} → ${depois}` };
    if (campo === "caracteristicas") return { texto: "Características alteradas", textos: { antes, depois } };
    if (campo === "automacao") return { texto: `Automação de preço: ${automacao(antes)} → ${automacao(depois)}` };
    return { texto: `${nomeDoCampo(campo)}: ${antes} → ${depois}` };
  }

  function onde(linha) {
    if (linha.evento === "venda") return { texto: "Venda no Mercado Livre", pilula: "warning" };
    return linha.origem === "patio" ? { texto: "No Pátio", pilula: "neutral" } : { texto: "Fora do Pátio", pilula: "info" };
  }

  function dataHora(valor) {
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "—";
    return `${data.toLocaleDateString("pt-BR")} ${data.toLocaleTimeString("pt-BR")}`;
  }

  // De onde vem a hora mostrada. A do Mercado Livre nem sempre existe.
  function origemDaHora(linha) {
    if (linha.origem === "patio") return "";
    if (!linha.hora_do_ml) return "hora em que o Pátio percebeu";
    const atraso = Date.parse(linha.registrado_em) - Date.parse(linha.ocorrido_em);
    return atraso > 2 * 60 * 1000 ? `hora do Mercado Livre · registrado em ${dataHora(linha.registrado_em)}` : "hora do Mercado Livre";
  }

  const eNovidade = linha => linha.origem === "mercado_livre" && !linha.visto_em;

  window.mlHistorico = { descrever, onde, dataHora, origemDaHora, eNovidade, nomeDoCampo };
})();
