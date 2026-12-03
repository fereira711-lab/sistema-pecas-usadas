// Regras da conexão com o Mercado Livre. Sem dependências: banco, fetch e relógio entram por parâmetro,
// para os testes (node --test) rodarem sem rede e sem banco.
// Regras trazidas da Vitrine (agente-ml): access token vale 6 h; refresh token é de uso único.

// Nesta fase SÓ a conta de teste vendedora pode ser conectada (decisão de 2026-12-03).
export const CONTA_TESTE = "3683311088";

export const ORIGENS_PERMITIDAS = [
  "https://patio-pecas.netlify.app",
  "http://127.0.0.1:8080",
  "http://localhost:8080"
];

const URL_AUTORIZACAO = "https://auth.mercadolivre.com.br/authorization";
const URL_API = "https://api.mercadolibre.com";
const VALIDADE_ESTADO_MS = 10 * 60 * 1000;
const MARGEM_RENOVACAO_MS = 10 * 60 * 1000;
const TRAVA_RENOVACAO_MS = 30 * 1000;
const TEMPO_LIMITE_MS = 10 * 1000;

export function enderecoRetorno(env) {
  return `${env.SUPABASE_URL}/functions/v1/ml-retorno`;
}

export function estaConfigurado(env) {
  return Boolean(env.ML_CLIENT_ID && env.ML_CLIENT_SECRET);
}

export function gerarEstado() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function iso(momento) {
  return new Date(momento).toISOString();
}

function texto(valor) {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

// Uma chamada ao Mercado Livre, sem repetir. status null = sem resposta (tempo esgotado ou rede).
export async function chamar(buscar, caminho, opcoes, limiteMs = TEMPO_LIMITE_MS) {
  try {
    const resposta = await buscar(`${URL_API}${caminho}`, { ...opcoes, signal: AbortSignal.timeout(limiteMs) });
    const corpo = await resposta.json().catch(() => null);
    return { status: resposta.status, corpo };
  } catch {
    return { status: null, corpo: null };
  }
}

function pedirToken(buscar, env, campos) {
  return chamar(buscar, "/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: env.ML_CLIENT_ID, client_secret: env.ML_CLIENT_SECRET, ...campos }).toString()
  });
}

function paresDeToken(resposta, agora) {
  const acesso = texto(resposta.corpo?.access_token);
  const renovacao = texto(resposta.corpo?.refresh_token);
  if (resposta.status !== 200 || !acesso || !renovacao) return null;

  const segundos = Number(resposta.corpo.expires_in);
  return {
    access_token: acesso,
    refresh_token: renovacao,
    expira_em: segundos > 0 ? iso(agora + segundos * 1000) : null
  };
}

export async function iniciarConexao({ env, banco, usuarioId, origem, agora = Date.now(), novoEstado = gerarEstado }) {
  if (!ORIGENS_PERMITIDAS.includes(origem)) {
    return { status: 403, corpo: { erro: "Endereço do sistema não autorizado." } };
  }
  if (!estaConfigurado(env)) {
    return { status: 409, corpo: { erro: "O aplicativo do Mercado Livre ainda não foi cadastrado no servidor." } };
  }

  const estado = novoEstado();
  await banco.limparEstadosVencidos(iso(agora));
  await banco.salvarEstado({
    estado,
    usuario_id: usuarioId,
    voltar_para: origem,
    expira_em: iso(agora + VALIDADE_ESTADO_MS)
  });

  const consulta = new URLSearchParams({
    response_type: "code",
    client_id: env.ML_CLIENT_ID,
    redirect_uri: enderecoRetorno(env),
    state: estado
  });

  return { status: 200, corpo: { url: `${URL_AUTORIZACAO}?${consulta}` } };
}

// Volta do Mercado Livre. Sem state válido não há para onde voltar: responde texto simples.
export async function tratarRetorno({ env, banco, buscar, parametros, agora = Date.now() }) {
  const estado = parametros.get("state");
  const registro = estado ? await banco.consumirEstado(estado) : null;

  if (!registro || Date.parse(registro.expira_em) < agora || !ORIGENS_PERMITIDAS.includes(registro.voltar_para)) {
    return { status: 400, texto: "Pedido de conexão inválido ou expirado. Volte ao Pátio Peças e clique em Conectar de novo." };
  }

  const voltar = resultado => ({ status: 302, destino: `${registro.voltar_para}/paginas/mercado-livre.html?ml=${resultado}` });
  const codigo = parametros.get("code");

  if (parametros.get("error") || !codigo) return voltar("cancelada");
  if (!estaConfigurado(env)) return voltar("falhou");

  const resposta = await pedirToken(buscar, env, {
    grant_type: "authorization_code",
    code: codigo,
    redirect_uri: enderecoRetorno(env)
  });
  const par = paresDeToken(resposta, agora);
  if (!par) return voltar("falhou");

  const identidade = await chamar(buscar, "/users/me", { headers: { Authorization: `Bearer ${par.access_token}` } });
  if (identidade.status !== 200 || !identidade.corpo) return voltar("falhou");

  const conta = String(identidade.corpo.id ?? "");
  const marcas = Array.isArray(identidade.corpo.tags) ? identidade.corpo.tags : [];

  // Qualquer outra conta: nada é gravado e a autorização recebida é descartada.
  if (conta !== CONTA_TESTE || identidade.corpo.site_id !== "MLB" || !marcas.includes("test_user")) {
    return voltar("conta_recusada");
  }

  await banco.salvarConexao({
    ml_user_id: conta,
    apelido: texto(identidade.corpo.nickname),
    site_id: identidade.corpo.site_id,
    conta_teste: true,
    ...par,
    situacao: "conectada",
    motivo: null,
    renovando_ate: null,
    conectado_em: iso(agora),
    atualizado_em: iso(agora)
  });

  return voltar("conectada");
}

function precisaRenovar(conexao, agora) {
  return conexao.situacao === "conectada"
    && conexao.ml_user_id === CONTA_TESTE
    && Boolean(conexao.expira_em)
    && Date.parse(conexao.expira_em) - agora < MARGEM_RENOVACAO_MS;
}

// Devolve a conexão atual, renovando antes se estiver para vencer. Uma renovação por vez (trava no banco),
// porque o refresh token só pode ser usado uma vez.
export async function conexaoAtualizada({ env, banco, buscar, agora = Date.now() }) {
  const conexao = await banco.lerConexao();
  if (!conexao || !estaConfigurado(env) || !precisaRenovar(conexao, agora)) return conexao;

  const reservada = await banco.reservarRenovacao(conexao.refresh_token, iso(agora), iso(agora + TRAVA_RENOVACAO_MS));
  if (!reservada) return banco.lerConexao();

  const resposta = await pedirToken(buscar, env, { grant_type: "refresh_token", refresh_token: conexao.refresh_token });
  const par = paresDeToken(resposta, agora);
  let mudanca;

  if (par) {
    mudanca = { ...par, motivo: null };
  } else if (resposta.status === 429 || resposta.status >= 500) {
    // Mercado Livre indisponível: mantém a conexão e tenta numa próxima consulta.
    mudanca = { motivo: "Mercado Livre indisponível na última renovação." };
  } else {
    mudanca = {
      situacao: "login_necessario",
      access_token: null,
      refresh_token: null,
      motivo: resposta.status === null ? "A renovação ficou sem resposta." : "O Mercado Livre recusou a renovação."
    };
  }

  await banco.atualizarConexao({ ...mudanca, renovando_ate: null, atualizado_em: iso(agora) }, conexao.refresh_token);
  return banco.lerConexao();
}

// O que a tela pode saber. Nunca inclui token.
export async function consultarSituacao({ env, banco, buscar, agora = Date.now() }) {
  const conexao = await conexaoAtualizada({ env, banco, buscar, agora });

  return {
    configurado: estaConfigurado(env),
    endereco_retorno: enderecoRetorno(env),
    situacao: conexao ? conexao.situacao : "desconectada",
    conta_id: conexao?.ml_user_id ?? null,
    apelido: conexao?.apelido ?? null,
    conta_teste: conexao?.conta_teste ?? null,
    conectado_em: conexao?.conectado_em ?? null,
    expira_em: conexao?.situacao === "conectada" ? conexao.expira_em : null,
    motivo: conexao?.motivo ?? null
  };
}
