"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const { store } = require("./lib/store.js");
const { lerSessao, salvarSessao, limparSessao } = require("./lib/sessao.js");
const jogo = require("./lib/game.js");

const app = express();
const PORTA = Number(process.env.PORT) || 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

app.use((req, res, next) => {
  req.sessao = lerSessao(req);
  next();
});

app.get("/", (req, res) => {
  if (req.sessao?.nome) return res.redirect("/jogo");
  return res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/jogo", (req, res) => {
  if (!req.sessao?.nome) return res.redirect("/");
  return res.sendFile(path.join(__dirname, "public", "jogo.html"));
});

app.get("/api/sessao", (req, res) => {
  if (!req.sessao?.nome) {
    return res
      .status(401)
      .json({ ok: false, erro: "Faça login para continuar." });
  }

  return res.json({
    ok: true,
    id: req.sessao.id,
    nome: req.sessao.nome,
    sala: req.sessao.sala || null,
  });
});

app.get("/api/saude", (req, res) => {
  return res.json({
    ok: true,
    armazenamento: store.tipo,
    rodadas: jogo.TOTAL_RODADAS,
    segundosRodada: jogo.SEGUNDOS_RODADA,
    jogadores: `${jogo.MIN_JOGADORES}-${jogo.MAX_JOGADORES}`,
  });
});

app.post("/entrar", (req, res) => {
  const nome = jogo.limparNome(req.body?.nome);

  if (nome.length < 2) {
    return res.redirect(
      `/?erro=${encodeURIComponent(
        "Digite um nome com pelo menos 2 caracteres.",
      )}`,
    );
  }

  const anterior = req.sessao;
  salvarSessao(req, res, {
    id: anterior?.id || crypto.randomUUID(),
    nome,
    sala: anterior?.sala || null,
  });

  return res.redirect("/jogo");
});

app.post("/sair", async (req, res) => {
  const sessao = req.sessao;

  if (sessao?.sala && sessao.id) {
    try {
      await jogo.comSala(sessao.sala, (sala) => {
        if (sala.status === "lobby") {
          jogo.removerJogador(sala, sessao.id);
        }
        return { ok: true };
      });
    } catch {
      // Sair do jogo deve funcionar mesmo se a sala já tiver expirado.
    }
  }

  limparSessao(res);
  return res.redirect("/");
});

function exigirLoginApi(req, res, next) {
  if (!req.sessao?.id || !req.sessao?.nome) {
    return res
      .status(401)
      .json({ ok: false, erro: "Faça login para continuar." });
  }
  return next();
}

function responderErro(res, mensagem, status = 400) {
  return res.status(status).json({ ok: false, erro: mensagem });
}

function limparSalaDaSessao(req, res) {
  req.sessao.sala = null;
  salvarSessao(req, res, req.sessao);
}

async function comSessaoSala(req, res, next, acao) {
  const sessao = req.sessao;

  if (!sessao?.sala) {
    return responderErro(res, "Você não está em uma sala.");
  }

  try {
    const { sala, resultado } = await jogo.comSala(
      sessao.sala,
      async (salaAtual) => {
        const jogador = jogo.jogadorDaSala(salaAtual, sessao.id);

        if (!jogador) {
          sessao.sala = null;
          return {
            erro: "Sua vaga na sala não está mais ativa.",
            limparSessao: true,
          };
        }

        jogador.ultimaVez = Date.now();
        jogo.sincronizarSala(salaAtual);

        return (await acao(salaAtual, jogador)) || { ok: true };
      },
    );

    if (resultado.limparSessao) salvarSessao(req, res, sessao);

    if (!sala) {
      sessao.sala = null;
      salvarSessao(req, res, sessao);
      return responderErro(res, resultado.erro, 404);
    }

    if (resultado.erro) {
      return responderErro(res, resultado.erro, resultado.status || 400);
    }

    return res.json({
      ok: true,
      ...resultado,
      sala: jogo.estadoPublico(sala),
    });
  } catch (erro) {
    if (erro.codigo === "LOCK") {
      return responderErro(res, erro.message, 503);
    }
    return next(erro);
  }
}

app.get("/api/estado", exigirLoginApi, async (req, res, next) => {
  const sessao = req.sessao;

  if (!sessao.sala) {
    return res.json({ ok: true, sala: null });
  }

  try {
    const { sala, resultado } = await jogo.comSala(
      sessao.sala,
      (salaAtual) => {
        const jogador = jogo.jogadorDaSala(salaAtual, sessao.id);

        if (!jogador) {
          sessao.sala = null;
          return {
            erro: "Sua vaga na sala não está mais ativa.",
            limparSessao: true,
          };
        }

        jogador.ultimaVez = Date.now();
        jogo.sincronizarSala(salaAtual);
        return { ok: true };
      },
    );

    if (resultado.limparSessao) salvarSessao(req, res, sessao);

    if (resultado.erro) {
      sessao.sala = null;
      salvarSessao(req, res, sessao);
      return res.json({ ok: true, sala: null });
    }

    return res.json({
      ok: true,
      sala: sala ? jogo.estadoPublico(sala) : null,
    });
  } catch (erro) {
    if (erro.codigo === "LOCK") {
      return res
        .status(503)
        .json({ ok: false, erro: "O servidor está ocupado. Tente novamente." });
    }
    return next(erro);
  }
});

app.post("/api/criar-sala", exigirLoginApi, async (req, res, next) => {
  try {
    if (req.sessao.sala) {
      const existente = await jogo.carregarSala(req.sessao.sala);
      if (existente && jogo.jogadorDaSala(existente, req.sessao.id)) {
        return responderErro(res, "Você já está em uma sala.");
      }
      limparSalaDaSessao(req, res);
    }

    const codigo = await jogo.gerarCodigoSala();
    const sala = await jogo.criarSala(
      codigo,
      req.sessao.id,
      req.sessao.nome,
    );

    req.sessao.sala = codigo;
    salvarSessao(req, res, req.sessao);

    return res.status(201).json({
      ok: true,
      sala: jogo.estadoPublico(sala),
    });
  } catch (erro) {
    return next(erro);
  }
});

app.post("/api/entrar-sala", exigirLoginApi, async (req, res, next) => {
  const codigo = jogo.normalizarCodigoSala(req.body?.codigo);

  if (codigo.length !== 4) {
    return responderErro(res, "Digite um código de sala válido.");
  }

  try {
    if (req.sessao.sala) {
      const existente = await jogo.carregarSala(req.sessao.sala);
      if (existente && jogo.jogadorDaSala(existente, req.sessao.id)) {
        return responderErro(
          res,
          "Você já está em uma sala. Saia dela antes de entrar em outra.",
        );
      }
      limparSalaDaSessao(req, res);
    }

    const { sala, resultado } = await jogo.comSala(codigo, (salaAtual) => {
      jogo.sincronizarSala(salaAtual);

      if (salaAtual.status !== "lobby") {
        return {
          erro: "Essa partida já começou. Peça um novo código ao anfitrião.",
        };
      }

      if (salaAtual.jogadores.length >= jogo.MAX_JOGADORES) {
        return { erro: "Essa sala já está cheia." };
      }

      if (!jogo.validarNomeUnico(salaAtual, req.sessao.nome, req.sessao.id)) {
        return { erro: "Já existe um jogador com esse nome nessa sala." };
      }

      salaAtual.jogadores.push(
        jogo.criarJogador(
          req.sessao.id,
          req.sessao.nome,
          jogo.escolherCor(salaAtual),
        ),
      );

      return { ok: true };
    });

    if (resultado.erro) return responderErro(res, resultado.erro);

    req.sessao.sala = codigo;
    salvarSessao(req, res, req.sessao);

    return res.json({
      ok: true,
      sala: jogo.estadoPublico(sala),
    });
  } catch (erro) {
    if (erro.codigo === "LOCK") {
      return responderErro(res, erro.message, 503);
    }
    return next(erro);
  }
});

app.post("/api/sair-sala", exigirLoginApi, async (req, res, next) => {
  const sessao = req.sessao;
  const codigo = sessao.sala;

  if (!codigo) {
    return res.json({ ok: true, semSala: true });
  }

  try {
    const { sala, resultado } = await jogo.comSala(codigo, (salaAtual) => {
      const jogador = jogo.jogadorDaSala(salaAtual, sessao.id);
      if (!jogador) return { ok: true };

      if (salaAtual.status !== "lobby") {
        return {
          erro: "Não é possível sair da sala durante uma partida.",
        };
      }

      jogo.removerJogador(salaAtual, sessao.id);
      return { ok: true };
    });

    if (!sala) {
      limparSalaDaSessao(req, res);
      return res.json({ ok: true, semSala: true });
    }

    if (resultado.erro) return responderErro(res, resultado.erro);

    limparSalaDaSessao(req, res);
    return res.json({ ok: true, semSala: true });
  } catch (erro) {
    if (erro.codigo === "LOCK") {
      return responderErro(res, erro.message, 503);
    }
    return next(erro);
  }
});

app.post(
  "/api/letras",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.hostId !== jogador.id) {
        return { erro: "Apenas o anfitrião pode escolher as letras." };
      }

      if (sala.status !== "lobby") {
        return {
          erro: "As letras só podem ser alteradas antes da partida começar.",
        };
      }

      const excluidas = jogo.normalizarLetrasExcluidas(req.body?.excluidas);
      const disponiveis = jogo.ALFABETO_LETRAS.filter(
        (letra) => !excluidas.includes(letra),
      );

      if (disponiveis.length === 0) {
        return {
          erro: "Deixe pelo menos uma letra disponível para o sorteio.",
          status: 422,
        };
      }

      sala.letrasExcluidas = excluidas;
      return { ok: true };
    }),
);

app.post(
  "/api/iniciar-jogo",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.hostId !== jogador.id) {
        return { erro: "Apenas o anfitrião pode iniciar a partida." };
      }

      if (sala.status !== "lobby") {
        return { erro: "A partida já foi iniciada." };
      }

      if (jogo.letrasDisponiveis(sala).length === 0) {
        return { erro: "Deixe pelo menos uma letra disponível para o sorteio." };
      }

      jogo.podarDesconectados(sala);

      if (
        sala.jogadores.filter((item) => item.conectado).length <
        jogo.MIN_JOGADORES
      ) {
        return { erro: "É preciso ter pelo menos 2 jogadores conectados." };
      }

      if (!jogo.jogadorDaSala(sala, jogador.id)) {
        return { erro: "Sua vaga na sala não está mais ativa." };
      }

      sala.hostId = jogador.id;
      sala.historico = [];
      sala.rodada = 0;
      sala.fimRodadaEm = null;
      jogo.iniciarRodada(sala);
      return { ok: true };
    }),
);

app.post("/api/rascunho", exigirLoginApi, async (req, res, next) => {
  const sessao = req.sessao;

  if (!sessao.sala) {
    return res.json({ ok: true, ignorado: true });
  }

  try {
    const { sala, resultado } = await jogo.comSala(
      sessao.sala,
      (salaAtual) => {
        const jogador = jogo.jogadorDaSala(salaAtual, sessao.id);

        if (!jogador) {
          sessao.sala = null;
          return {
            erro: "Sua vaga na sala não está mais ativa.",
            limparSessao: true,
          };
        }

        jogador.ultimaVez = Date.now();
        jogo.sincronizarSala(salaAtual);

        if (salaAtual.status !== "jogando") {
          return { ok: true, ignorado: true };
        }

        salaAtual.rascunhos[sessao.id] = jogo.normalizarRespostas(
          req.body?.respostas,
        );
        return { ok: true };
      },
    );

    if (resultado.limparSessao) salvarSessao(req, res, sessao);

    if (!sala) {
      sessao.sala = null;
      salvarSessao(req, res, sessao);
      return res.json({ ok: true, ignorado: true });
    }

    if (resultado.erro) {
      return responderErro(res, resultado.erro, 400);
    }

    return res.json({ ok: true });
  } catch (erro) {
    if (erro.codigo === "LOCK") {
      return res.json({ ok: true, ignorado: true });
    }
    return next(erro);
  }
});

app.post(
  "/api/enviar-respostas",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.status !== "jogando") {
        return { erro: "A rodada não está mais aberta." };
      }

      if (sala.respostas[jogador.id]) {
        return { erro: "Você já enviou suas respostas." };
      }

      const respostas = jogo.normalizarRespostas(req.body?.respostas);
      const faltantes = jogo.categoriasFaltantes(respostas);

      if (faltantes.length > 0) {
        return {
          erro: `Ainda faltam itens: ${faltantes.join(", ")}.`,
          status: 422,
        };
      }

      sala.respostas[jogador.id] = respostas;
      jogo.finalizarRodada(sala, Date.now(), {
        motivo: "stop",
        stopPor: jogador,
      });

      return { ok: true };
    }),
);

app.post(
  "/api/encerrar-rodada",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.hostId !== jogador.id) {
        return { erro: "Apenas o anfitrião pode encerrar a rodada." };
      }

      if (sala.status !== "jogando") {
        return { erro: "Não há uma rodada em andamento." };
      }

      jogo.finalizarRodada(sala, Date.now(), { motivo: "host" });
      return { ok: true };
    }),
);

app.post(
  "/api/proxima-rodada",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.hostId !== jogador.id) {
        return { erro: "Apenas o anfitrião pode iniciar a próxima rodada." };
      }

      if (sala.status !== "revelando") {
        return { erro: "A rodada atual ainda não foi encerrada." };
      }

      if (sala.rodada >= jogo.TOTAL_RODADAS) {
        return { erro: "A partida já terminou." };
      }

      if (
        sala.jogadores.filter((item) => item.conectado).length <
        jogo.MIN_JOGADORES
      ) {
        return { erro: "É preciso ter pelo menos 2 jogadores conectados." };
      }

      jogo.iniciarRodada(sala);
      return { ok: true };
    }),
);

app.post(
  "/api/reiniciar-jogo",
  exigirLoginApi,
  (req, res, next) =>
    comSessaoSala(req, res, next, (sala, jogador) => {
      if (sala.hostId !== jogador.id) {
        return { erro: "Apenas o anfitrião pode reiniciar a partida." };
      }

      if (sala.status !== "finalizada") {
        return { erro: "A partida ainda não terminou." };
      }

      jogo.podarDesconectados(sala);
      jogo.reiniciarParaLobby(sala, jogador.id);

      if (!jogo.jogadorDaSala(sala, jogador.id)) {
        return { erro: "Sua vaga na sala não está mais ativa." };
      }

      return { ok: true };
    }),
);

app.use(
  express.static(path.join(__dirname, "public"), {
    index: false,
    maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
  }),
);

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res
      .status(404)
      .json({ ok: false, erro: "Rota não encontrada." });
  }

  return res
    .status(404)
    .send(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Página não encontrada</title><body style="font-family:sans-serif;padding:3rem"><h1>404</h1><p>Essa página não existe. <a href="/">Voltar ao jogo</a>.</p></body></html>',
    );
});

app.use((erro, req, res, next) => {
  console.error("[STOP] erro inesperado:", erro);
  if (res.headersSent) return next(erro);

  if (req.path.startsWith("/api/")) {
    return res
      .status(500)
      .json({ ok: false, erro: "Erro interno do servidor." });
  }

  return res
    .status(500)
    .send(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Erro interno</title><body style="font-family:sans-serif;padding:3rem"><h1>500</h1><p>Algo deu errado. <a href="/">Tentar novamente</a>.</p></body></html>',
    );
});

if (require.main === module) {
  app.listen(PORTA, () => {
    console.log(`STOP em rede rodando em http://localhost:${PORTA}`);
    console.log(
      `Rodadas: ${jogo.TOTAL_RODADAS} | Tempo por rodada: ${jogo.SEGUNDOS_RODADA}s | Jogadores: ${jogo.MIN_JOGADORES}-${jogo.MAX_JOGADORES}`,
    );
    console.log(`Armazenamento: ${store.tipo}`);
  });
}

module.exports = app;
