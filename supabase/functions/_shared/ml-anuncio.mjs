// Anúncio já publicado: ler a situação no Mercado Livre e enviar a descrição que faltou.
// Só por clique de uma pessoa. A leitura não altera nada; a descrição é uma tentativa, sem repetir,
// e só sai quando o Mercado Livre confirma que o anúncio está sem descrição. Nunca encerra nem apaga.
import { CONTA_TESTE, chamar, conexaoAtualizada } from "./ml-regras.mjs";

const TEMPO_ENVIO_MS = 30 * 1000;

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function falha(status, erro) {
  return { status, corpo: { erro } };
}

// "sim", "nao" ou "indefinida" (resposta que não permite afirmar nada).
function temDescricao(resposta) {
  if (resposta.status === 404) return "nao";
  if (resposta.status !== 200 || !resposta.corpo) return "indefinida";
  return texto(resposta.corpo.plain_text) || texto(resposta.corpo.text) ? "sim" : "nao";
}

export async function consultarAnuncio({ env, banco, buscar, pedido, agora = Date.now() }) {
  const pecaId = Number(pedido?.pecaId);
  const acao = pedido?.acao;
  if (!Number.isInteger(pecaId) || pecaId <= 0 || !["situacao", "descricao"].includes(acao)) return falha(400, "Pedido inválido.");

  const registro = await banco.lerAnuncioAtivo(pecaId);
  if (!registro || registro.estado !== "publicado" || !/^MLB\d+$/.test(texto(registro.item_id))) {
    return falha(409, "Esta peça não tem anúncio publicado.");
  }

  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });
  if (!conexao || conexao.situacao !== "conectada" || conexao.ml_user_id !== CONTA_TESTE || !conexao.access_token) {
    return falha(409, "Conecte a conta do Mercado Livre antes de consultar.");
  }

  const autorizacao = { Authorization: `Bearer ${conexao.access_token}` };
  const ler = caminho => chamar(buscar, caminho, { method: "GET", headers: autorizacao });
  const caminho = `/items/${registro.item_id}`;

  const item = await ler(caminho);
  if (item.status !== 200 || !item.corpo) return falha(502, "Não foi possível ler o anúncio no Mercado Livre.");
  if (String(item.corpo.seller_id) !== CONTA_TESTE) return falha(409, "O anúncio não é da conta de teste.");

  let descricao = temDescricao(await ler(`${caminho}/description`));
  let aviso = null;

  if (acao === "descricao") {
    const textoGravado = texto(registro.enviado?.descricao);
    if (!textoGravado) return falha(409, "Não há descrição gravada para este anúncio.");
    if (descricao === "indefinida") return falha(502, "Não foi possível conferir a descrição atual. Nada foi enviado.");

    if (descricao === "sim") {
      aviso = "O anúncio já tem descrição. Nada foi enviado.";
    } else {
      // O dono do token é conferido no próprio Mercado Livre antes de qualquer escrita.
      const dono = await ler("/users/me");
      if (dono.status !== 200 || String(dono.corpo?.id) !== CONTA_TESTE || !dono.corpo.tags?.includes("test_user")) {
        return falha(409, "Não foi possível confirmar a conta de teste. Nada foi enviado.");
      }
      const envio = await chamar(buscar, `${caminho}/description`, {
        method: "POST",
        headers: { ...autorizacao, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ plain_text: textoGravado })
      }, TEMPO_ENVIO_MS);
      const aceito = envio.status === 200 || envio.status === 201;
      descricao = aceito ? "sim" : "indefinida";
      aviso = aceito ? "Descrição enviada." : "A descrição não foi confirmada. Atualize a situação antes de tentar de novo.";
    }
  }

  const situacao = {
    status: texto(item.corpo.status),
    detalhes: Array.isArray(item.corpo.sub_status) ? item.corpo.sub_status.map(texto).filter(Boolean) : [],
    fotos: Array.isArray(item.corpo.pictures) ? item.corpo.pictures.length : 0,
    descricao,
    lidaEm: new Date(agora).toISOString()
  };

  await banco.atualizarAnuncio(registro.id, { resposta: { ...registro.resposta, situacao }, atualizado_em: situacao.lidaEm });

  return { status: 200, corpo: { situacao, aviso } };
}
