// Cartão das notas do Mercado Livre na tela do anúncio. Só mostra o que a leitura devolveu.
(function () {
  const el = id => document.getElementById(id);
  const CORES = { green: "success", yellow: "warning", orange: "warning", red: "danger" };
  // Uma consulta por vez.
  let consulta = null;

  // O nível da qualidade chega em espanhol.
  const NIVEIS = { Profesional: "Profissional", "Estándar": "Padrão", Estandar: "Padrão", "Básica": "Básica" };

  const porNota = nota => (nota >= 80 ? "success" : nota >= 50 ? "warning" : "danger");

  function bloco(nome, dados, cor, rotulo, itens, vazio) {
    const { escapar } = window.mlAnuncios;
    if (!dados || dados.indisponivel !== undefined) {
      const codigo = dados?.indisponivel ? ` (código ${Number(dados.indisponivel)})` : "";
      return `<div><h3 class="qualidade__nome">${nome}</h3><p class="field__hint">O Mercado Livre não informou${codigo}.</p></div>`;
    }
    const nota = dados.nota === null ? "Sem dados" : `${dados.nota} de 100`;
    const linhas = itens.length ? `<ul class="qualidade__lista">${itens.map(item => `<li>${escapar(item)}</li>`).join("")}</ul>` : `<p class="field__hint">${vazio}</p>`;
    return `<div><h3 class="qualidade__nome">${nome} <span class="pill pill--${cor}">${escapar([nota, rotulo].filter(Boolean).join(" · "))}</span></h3>${linhas}</div>`;
  }

  function desenhar({ qualidade, experiencia }) {
    const temNota = qualidade?.indisponivel === undefined;
    const temExperiencia = experiencia?.indisponivel === undefined;
    el("qualidadeAnuncio").innerHTML = [
      bloco("Qualidade do anúncio", qualidade, temNota ? porNota(qualidade.nota) : "neutral", NIVEIS[qualidade?.nivel] || qualidade?.nivel,
        (qualidade?.pendentes || []).map(item => `Falta: ${item}`), "Nada pendente."),
      bloco("Experiência de compra", experiencia, temExperiencia ? CORES[experiencia.cor] || "neutral" : "neutral", experiencia?.nivel,
        experiencia?.textos || [], "Sem observações.")
    ].join("");
    el("qualidadeAnuncio").hidden = false;
  }

  function mostrar(pecaId, itemId) {
    consulta ??= (async () => {
      try {
        desenhar(await window.supabaseService.chamarFuncao("ml-anuncio", { pecaId, acao: "qualidade", ...(itemId ? { itemId } : {}) }));
      } catch (erro) {
        console.error("Erro ao consultar a qualidade do anúncio:", erro);
      } finally {
        consulta = null;
      }
    })();
    return consulta;
  }

  window.mlQualidade = { mostrar };
})();
