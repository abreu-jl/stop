"use strict";

const crypto = require("node:crypto");
const StopScoring = require("../public/scoring.js");
const {
  TTL_SALA_SEGUNDOS,
  comLock,
  esperar,
  store,
} = require("./store.js");

const TOTAL_RODADAS = 10;
const MAX_JOGADORES = 8;
const MIN_JOGADORES = 2;
const SEGUNDOS_RODADA = Math.min(
  600,
  Math.max(5, Number(process.env.ROUND_SECONDS) || 90),
);
const DURACAO_RODADA_MS = SEGUNDOS_RODADA * 1000;
const LIMITE_CONECTADO_MS = 15000;
const LIMITE_REMOCAO_LOBBY_MS = 60000;
const LIMITE_TROCA_HOST_MS = 12000;
const CHAVES = StopScoring.CHAVES;
const ALFABETO_LETRAS = StopScoring.LETRAS;
const CORES = [
  "#ff6b6b",
  "#2ec4a6",
  "#f4c542",
  "#7c83fd",
  "#ff8b3d",
  "#38bdf8",
  "#d96bff",
  "#80c94d",
];
const ALFABETO_SALA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function chaveSala(codigo) {
  return `stop:sala:${codigo}`;
}

function limparNome(valor) {
  return StopScoring.limparEspacos(valor).slice(0, 24);
}

function normalizarCodigoSala(valor) {
  return String(valor ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 4);
}

function normalizarLetrasExcluidas(valor) {
  const lista = Array.isArray(valor) ? valor : [];
  const unicas = new Set();

  for (const item of lista) {
    const letra = StopScoring.normalizarLetra(item);
    if (letra) unicas.add(letra);
  }

  return Array.from(unicas).sort();
}

function letrasDisponiveis(sala) {
  const excluidas = new Set(normalizarLetrasExcluidas(sala?.letrasExcluidas));
  return ALFABETO_LETRAS.filter((letra) => !excluidas.has(letra));
}

function sortearLetra(sala) {
  const disponiveis = letrasDisponiveis(sala);
  if (disponiveis.length === 0) return null;
  return disponiveis[crypto.randomInt(disponiveis.length)];
}

function jogadorDaSala(sala, jogadorId) {
  return sala?.jogadores?.find((jogador) => jogador.id === jogadorId) || null;
}

function jogadorConectado(jogador, agora = Date.now()) {
  return agora - (jogador?.ultimaVez || 0) < LIMITE_CONECTADO_MS;
}

function criarJogador(id, nome, cor) {
  const agora = Date.now();
  return {
    id,
    nome,
    cor,
    ultimaVez: agora,
    entrouEm: agora,
  };
}

function escolherCor(sala) {
  const usadas = new Set(sala.jogadores.map((jogador) => jogador.cor));
  return CORES.find((cor) => !usadas.has(cor)) || CORES[0];
}

function validarNomeUnico(sala, nome, jogadorId) {
  const alvo = StopScoring.normalizarResposta("nome", nome);
  return !sala.jogadores.some(
    (jogador) =>
      jogador.id !== jogadorId &&
      StopScoring.normalizarResposta("nome", jogador.nome) === alvo,
  );
}

function categoriasFaltantes(respostas) {
  return StopScoring.CATEGORIAS.filter(
    (categoria) =>
      !StopScoring.limparEspacos(respostas?.[categoria.chave]),
  ).map((categoria) => categoria.rotulo);
}

function normalizarRespostas(recebidas) {
  const respostas = {};
  for (const chave of CHAVES) {
    respostas[chave] = StopScoring.limparEspacos(
      recebidas?.[chave] ?? "",
    ).slice(0, 80);
  }
  return respostas;
}

function estadoPublico(sala, agora = Date.now()) {
  return {
    codigo: sala.codigo,
    versao: sala.versao || 0,
    status: sala.status,
    rodada: sala.rodada,
    totalRodadas: TOTAL_RODADAS,
    minJogadores: MIN_JOGADORES,
    maxJogadores: MAX_JOGADORES,
    hostId: sala.hostId,
    jogadores: sala.jogadores.map((jogador) => ({
      id: jogador.id,
      nome: jogador.nome,
      cor: jogador.cor,
      conectado: jogadorConectado(jogador, agora),
      host: jogador.id === sala.hostId,
      pronto:
        sala.status === "jogando" &&
        Boolean(sala.respostas?.[jogador.id]),
    })),
    inicioRodadaEm: sala.inicioRodadaEm || null,
    fimRodadaEm: sala.fimRodadaEm || null,
    duracaoRodadaMs: DURACAO_RODADA_MS,
    letra: sala.letra || null,
    letrasExcluidas: normalizarLetrasExcluidas(sala.letrasExcluidas),
    letrasDisponiveis: letrasDisponiveis(sala),
    historico: sala.historico,
    stopPor: sala.stopPor || null,
    motivoFim: sala.motivoFim || null,
    servidorAgora: agora,
  };
}

async function carregarSala(codigo) {
  const bruto = await store.get(chaveSala(codigo));
  if (!bruto) return null;

  try {
    const sala = JSON.parse(bruto);
    if (
      !sala ||
      sala.codigo !== codigo ||
      !Array.isArray(sala.jogadores) ||
      !Array.isArray(sala.historico)
    ) {
      return null;
    }
    return sala;
  } catch {
    return null;
  }
}

async function salvarSala(sala) {
  if (!sala) return;

  if (sala.jogadores.length === 0) {
    await store.del(chaveSala(sala.codigo));
    return;
  }

  sala.versao = (sala.versao || 0) + 1;
  sala.atualizadaEm = Date.now();
  await store.set(
    chaveSala(sala.codigo),
    JSON.stringify(sala),
    TTL_SALA_SEGUNDOS,
  );
}

async function gerarCodigoSala() {
  for (let tentativa = 0; tentativa < 50; tentativa += 1) {
    let codigo = "";
    for (let i = 0; i < 4; i += 1) {
      codigo += ALFABETO_SALA[crypto.randomInt(ALFABETO_SALA.length)];
    }
    if (!(await carregarSala(codigo))) return codigo;
  }

  return crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 4);
}

async function criarSala(codigo, hostId, nome) {
  const sala = {
    codigo,
    versao: 0,
    status: "lobby",
    rodada: 0,
    hostId,
    jogadores: [criarJogador(hostId, nome, CORES[0])],
    historico: [],
    respostas: {},
    rascunhos: {},
    stopPor: null,
    motivoFim: null,
    letra: null,
    letrasExcluidas: [],
    inicioRodadaEm: null,
    fimRodadaEm: null,
    criadaEm: Date.now(),
    atualizadaEm: Date.now(),
  };

  await salvarSala(sala);
  return sala;
}

async function comSala(codigo, acao) {
  for (let tentativa = 0; tentativa < 25; tentativa += 1) {
    const retorno = await comLock(store, `stop:lock:sala:${codigo}`, async () => {
      const sala = await carregarSala(codigo);
      if (!sala) {
        return {
          sala: null,
          resultado: { erro: "Sala não encontrada. Confira o código." },
        };
      }

      const resultado = (await acao(sala)) || { ok: true };
      await salvarSala(sala);
      return { sala, resultado };
    });

    if (retorno !== null) return retorno;
    await esperar(45 + Math.random() * 55);
  }

  const erro = new Error("O servidor está ocupado. Tente novamente.");
  erro.codigo = "LOCK";
  throw erro;
}

function removerJogador(sala, jogadorId, agora = Date.now()) {
  const indice = sala.jogadores.findIndex(
    (jogador) => jogador.id === jogadorId,
  );
  if (indice < 0) return null;

  const [removido] = sala.jogadores.splice(indice, 1);
  delete sala.respostas[jogadorId];
  if (sala.rascunhos) delete sala.rascunhos[jogadorId];

  if (sala.hostId === jogadorId) {
    const novoHost =
      sala.jogadores.find((jogador) => jogadorConectado(jogador, agora)) ||
      sala.jogadores[0] ||
      null;
    sala.hostId = novoHost?.id || null;
  }

  return removido;
}

function podarDesconectados(sala, agora = Date.now()) {
  const restantes = sala.jogadores.filter((jogador) =>
    jogadorConectado(jogador, agora),
  );

  if (restantes.length === sala.jogadores.length) return;

  for (const jogador of sala.jogadores) {
    if (!restantes.includes(jogador)) {
      delete sala.respostas[jogador.id];
      if (sala.rascunhos) delete sala.rascunhos[jogador.id];
    }
  }

  sala.jogadores = restantes;

  if (!sala.jogadores.some((jogador) => jogador.id === sala.hostId)) {
    sala.hostId = sala.jogadores[0]?.id || null;
  }
}

function iniciarRodada(sala, agora = Date.now()) {
  sala.rodada += 1;
  sala.status = "jogando";
  sala.respostas = {};
  sala.rascunhos = {};
  sala.stopPor = null;
  sala.motivoFim = null;
  sala.letra = sortearLetra(sala);
  sala.inicioRodadaEm = agora;
  sala.fimRodadaEm = agora + DURACAO_RODADA_MS;
}

function finalizarRodada(sala, agora = Date.now(), opcoes = {}) {
  if (sala.status !== "jogando") return;

  const motivo = opcoes.motivo || "tempo";
  const stopPor = opcoes.stopPor
    ? { id: opcoes.stopPor.id, nome: opcoes.stopPor.nome }
    : null;

  const entrada = {
    rodada: sala.rodada,
    letra: sala.letra || null,
    encerradaEm: agora,
    motivo,
    stopPor,
    jogadores: sala.jogadores.map((jogador) => ({
      id: jogador.id,
      nome: jogador.nome,
      cor: jogador.cor,
      respostas: normalizarRespostas(
        sala.respostas[jogador.id] || sala.rascunhos?.[jogador.id] || {},
      ),
    })),
  };

  sala.historico.push(entrada);
  sala.status =
    sala.rodada >= TOTAL_RODADAS ? "finalizada" : "revelando";
  sala.respostas = {};
  sala.rascunhos = {};
  sala.stopPor = stopPor;
  sala.motivoFim = motivo;
  sala.fimRodadaEm = agora;
}

function sincronizarSala(sala, agora = Date.now()) {
  for (const jogador of sala.jogadores) {
    jogador.conectado = jogadorConectado(jogador, agora);
  }

  const host = jogadorDaSala(sala, sala.hostId);
  if (host && agora - (host.ultimaVez || 0) > LIMITE_TROCA_HOST_MS) {
    const candidato = sala.jogadores.find(
      (jogador) =>
        jogador.id !== host.id && jogadorConectado(jogador, agora),
    );
    if (candidato) sala.hostId = candidato.id;
  }

  if (sala.status === "lobby") {
    const restantes = sala.jogadores.filter(
      (jogador) => agora - (jogador.ultimaVez || 0) < LIMITE_REMOCAO_LOBBY_MS,
    );

    if (restantes.length !== sala.jogadores.length) {
      for (const jogador of sala.jogadores) {
        if (!restantes.includes(jogador)) {
          delete sala.respostas[jogador.id];
          if (sala.rascunhos) delete sala.rascunhos[jogador.id];
        }
      }
      sala.jogadores = restantes;
    }

    if (!sala.jogadores.some((jogador) => jogador.id === sala.hostId)) {
      sala.hostId =
        sala.jogadores.find((jogador) => jogadorConectado(jogador, agora))
          ?.id ||
        sala.jogadores[0]?.id ||
        null;
    }
  }

  if (
    sala.status === "jogando" &&
    sala.fimRodadaEm &&
    agora >= sala.fimRodadaEm
  ) {
    finalizarRodada(sala, agora, { motivo: "tempo" });
  }

  return sala;
}

function reiniciarParaLobby(sala, hostId, agora = Date.now()) {
  sala.status = "lobby";
  sala.rodada = 0;
  sala.historico = [];
  sala.respostas = {};
  sala.rascunhos = {};
  sala.stopPor = null;
  sala.motivoFim = null;
  sala.letra = null;
  sala.inicioRodadaEm = null;
  sala.fimRodadaEm = null;

  if (!sala.jogadores.some((jogador) => jogador.id === sala.hostId)) {
    sala.hostId = hostId;
  }

  for (const jogador of sala.jogadores) {
    jogador.ultimaVez = jogador.ultimaVez || agora;
    jogador.conectado = jogadorConectado(jogador, agora);
  }
}

module.exports = {
  TOTAL_RODADAS,
  MAX_JOGADORES,
  MIN_JOGADORES,
  SEGUNDOS_RODADA,
  DURACAO_RODADA_MS,
  CHAVES,
  ALFABETO_LETRAS,
  CORES,
  limparNome,
  normalizarCodigoSala,
  normalizarLetrasExcluidas,
  letrasDisponiveis,
  sortearLetra,
  jogadorDaSala,
  jogadorConectado,
  criarJogador,
  escolherCor,
  validarNomeUnico,
  categoriasFaltantes,
  normalizarRespostas,
  estadoPublico,
  carregarSala,
  salvarSala,
  gerarCodigoSala,
  criarSala,
  comSala,
  removerJogador,
  podarDesconectados,
  iniciarRodada,
  finalizarRodada,
  sincronizarSala,
  reiniciarParaLobby,
};
