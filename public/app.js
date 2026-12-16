"use strict";

const CATEGORIAS = StopScoring.CATEGORIAS;
const TOTAL_COLUNAS = CATEGORIAS.length;
const VISOES = [
  "view-carregando",
  "view-lobby",
  "view-jogo",
  "view-revelacao",
];
const INTERVALO_POLL_MS = 1500;
const INTERVALO_POLL_JOGO_MS = 800;
const INTERVALO_POLL_ERRO_MS = 3000;

const estado = {
  meuId: null,
  nome: null,
  sala: null,
  offsetServidor: 0,
  timerInterval: null,
  formularioRodada: null,
  submetendo: false,
  revelacao: null,
  ultimoSegundoTimer: null,
  pollTimer: null,
  pollEmAndamento: false,
  acaoEmAndamento: false,
  falhasPoll: 0,
  sequencia: 0,
  rascunhoTimer: null,
  ultimoRascunhoEnviado: "",
  ultimoAvisoRodada: null,
  letrasSalvando: false,
  letraAviso: null,
};

const $ = (id) => document.getElementById(id);

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => {
    const mapa = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return mapa[caractere];
  });
}

function inicial(nome) {
  const texto = String(nome ?? "").trim();
  return texto ? Array.from(texto)[0].toUpperCase() : "?";
}

function mostrarToast(mensagem, tipo = "info") {
  const pilha = $("toasts");
  if (!pilha) return;

  const item = document.createElement("div");
  item.className = `toast toast--${tipo}`;
  item.setAttribute("role", tipo === "erro" ? "alert" : "status");

  const icone = document.createElement("span");
  icone.className = "toast__icon";
  icone.textContent = tipo === "erro" ? "!" : tipo === "sucesso" ? "✓" : "i";

  const texto = document.createElement("span");
  texto.textContent = mensagem;

  item.append(icone, texto);
  pilha.append(item);

  window.setTimeout(() => {
    item.classList.add("toast--out");
    window.setTimeout(() => item.remove(), 280);
  }, 4200);
}

function mostrarVista(id) {
  for (const vista of VISOES) {
    const elemento = $(vista);
    if (elemento) {
      elemento.classList.toggle("view--active", vista === id);
    }
  }
}

function pararTimer() {
  if (estado.timerInterval) {
    window.clearInterval(estado.timerInterval);
    estado.timerInterval = null;
  }
  estado.ultimoSegundoTimer = null;
}

function iniciarTimer() {
  atualizarTimer();
  if (!estado.timerInterval) {
    estado.timerInterval = window.setInterval(atualizarTimer, 250);
  }
}

function atualizarTimer() {
  const sala = estado.sala;
  if (!sala || sala.status !== "jogando" || !sala.fimRodadaEm) return;

  const agora = Date.now() + estado.offsetServidor;
  const restante = Math.max(0, sala.fimRodadaEm - agora);
  const segundos = Math.ceil(restante / 1000);
  const minutosTexto = String(Math.floor(segundos / 60)).padStart(2, "0");
  const segundosTexto = String(segundos % 60).padStart(2, "0");
  const duracao = Math.max(1, sala.duracaoRodadaMs || 90000);
  const progresso = Math.max(0, Math.min(100, (restante / duracao) * 100));

  const orb = $("timer-orb");
  const textoTimer = $("timer-texto");
  const statusTimer = $("timer-status");

  if (textoTimer) {
    textoTimer.textContent = `${minutosTexto}:${segundosTexto}`;
  }

  if (orb) {
    orb.style.setProperty("--progress", progresso.toFixed(2));
    orb.classList.toggle("timer-orb--danger", segundos <= 15);
  }

  if (statusTimer && estado.ultimoSegundoTimer !== segundos) {
    estado.ultimoSegundoTimer = segundos;
    statusTimer.textContent = `${segundos} ${
      segundos === 1 ? "segundo restante" : "segundos restantes"
    }`;
  }
}

function atualizarCabecalho(sala) {
  const eu = sala?.jogadores?.find((jogador) => jogador.id === estado.meuId);
  const nome = estado.nome || eu?.nome || "jogador";

  $("nome-usuario").textContent = nome;
  $("avatar-usuario").textContent = inicial(nome);
  $("avatar-usuario").style.background = eu?.cor || "#ffd43b";

  const chipSala = $("chip-sala");
  const chipRodada = $("chip-rodada");

  chipSala.hidden = !sala;
  if (sala) {
    $("chip-codigo").textContent = sala.codigo;
  }

  chipRodada.hidden = !sala || sala.status === "lobby";
  if (sala && sala.status !== "lobby") {
    const sufixoLetra = sala.letra ? ` · letra ${sala.letra}` : "";
    chipRodada.textContent =
      sala.status === "finalizada"
        ? "partida encerrada"
        : `rodada ${sala.rodada}/${sala.totalRodadas}${sufixoLetra}`;
  }

  if (!sala) {
    document.title = "STOP! · Sala de jogo";
  } else if (sala.status === "lobby") {
    document.title = `STOP! · sala ${sala.codigo} · sala de espera`;
  } else if (sala.status === "finalizada") {
    document.title = `STOP! · sala ${sala.codigo} · fim da partida`;
  } else {
    document.title = `STOP! · sala ${sala.codigo} · rodada ${sala.rodada}`;
  }
}

function renderizarLobby(sala) {
  pararTimer();
  mostrarVista("view-lobby");

  const semSala = $("lobby-sem-sala");
  const naSala = $("lobby-na-sala");

  if (!sala) {
    semSala.hidden = false;
    naSala.hidden = true;
    document.title = "STOP! · Monte sua sala";
    return;
  }

  semSala.hidden = true;
  naSala.hidden = false;
  $("sala-codigo").textContent = sala.codigo;
  $("lobby-contador").textContent =
    `${sala.jogadores.length}/${sala.maxJogadores}`;

  const lista = $("lista-jogadores");
  lista.innerHTML = sala.jogadores
    .map((jogador) => {
      const souEu = jogador.id === estado.meuId;
      return `
        <li class="player-row ${jogador.conectado ? "" : "player-row--offline"}">
          <span class="avatar" style="background: ${jogador.cor}">${escaparHtml(
            inicial(jogador.nome),
          )}</span>
          <div class="player-row__info">
            <div class="player-row__name">
              <strong>${escaparHtml(jogador.nome)}</strong>
              ${souEu ? '<span class="you-badge">você</span>' : ""}
              ${jogador.host ? '<span class="host-badge">★ anfitrião</span>' : ""}
            </div>
            <span class="player-row__status">
              <i class="${jogador.conectado ? "online" : "offline"}"></i>
              ${jogador.conectado ? "conectado" : "desconectado"}
            </span>
          </div>
        </li>`;
    })
    .join("");

  const souHost = sala.hostId === estado.meuId;
  const conectados = sala.jogadores.filter((jogador) => jogador.conectado);
  const botaoIniciar = $("btn-iniciar-jogo");
  const espera = $("lobby-espera-host");

  const excluidas = new Set(sala.letrasExcluidas || []);
  const letrasDisponiveis = StopScoring.LETRAS.filter(
    (letra) => !excluidas.has(letra),
  );

  $("letras-resumo").textContent =
    `${letrasDisponiveis.length} de ${StopScoring.LETRAS.length} disponíveis`;
  $("letras-descricao").textContent = souHost
    ? "Clique em uma letra para excluí-la ou liberá-la. Uma letra é sorteada no início de cada rodada."
    : "O anfitrião escolhe as letras que podem ser sorteadas. Esta é a configuração atual.";

  $("letras-grid").innerHTML = StopScoring.LETRAS.map((letra) => {
    const ativa = !excluidas.has(letra);
    return `
      <button
        type="button"
        class="letter-chip ${ativa ? "is-active" : "is-excluded"}"
        data-letra="${letra}"
        aria-pressed="${ativa}"
        aria-label="Letra ${letra} ${ativa ? "disponível" : "excluída"}"
        ${souHost && !estado.letrasSalvando ? "" : "disabled"}
      >${letra}</button>`;
  }).join("");

  botaoIniciar.hidden = !souHost;
  espera.hidden = souHost;

  if (souHost) {
    const podeIniciar =
      conectados.length >= sala.minJogadores &&
      letrasDisponiveis.length > 0;
    botaoIniciar.disabled = !podeIniciar;
    botaoIniciar.classList.toggle("is-disabled", !podeIniciar);
    botaoIniciar.innerHTML = podeIniciar
      ? `Começar partida <span aria-hidden="true">→</span>`
      : letrasDisponiveis.length === 0
        ? "Escolha ao menos uma letra…"
        : "Aguardando mais jogadores…";
  } else {
    const host = sala.jogadores.find((jogador) => jogador.id === sala.hostId);
    espera.textContent = host?.conectado
      ? "Aguardando o anfitrião iniciar a partida…"
      : "O anfitrião está desconectado. Aguardando…";
  }
}

function montarFormulario() {
  const grid = $("categorias-grid");
  grid.innerHTML = CATEGORIAS.map(
    (categoria, indice) => `
      <label class="categoria-card" for="cat-${categoria.chave}" style="--delay: ${
        indice * 35
      }ms">
        <span class="categoria-card__num">${String(indice + 1).padStart(2, "0")}</span>
        <span class="categoria-card__icon" aria-hidden="true">${categoria.icone}</span>
        <span class="categoria-card__title">${escaparHtml(categoria.rotulo)}</span>
        <span class="categoria-card__hint">${escaparHtml(categoria.dica)}</span>
        <input
          id="cat-${categoria.chave}"
          name="${categoria.chave}"
          type="text"
          maxlength="80"
          placeholder="${escaparHtml(categoria.exemplo)}"
          autocomplete="off"
          autocapitalize="sentences"
          spellcheck="false"
          enterkeyhint="next"
        />
      </label>`,
  ).join("");
}

function dadosDoFormulario() {
  const respostas = {};
  for (const categoria of CATEGORIAS) {
    const campo = $(`cat-${categoria.chave}`);
    respostas[categoria.chave] = campo ? campo.value : "";
  }
  return respostas;
}

function categoriasFaltantes(respostas) {
  return CATEGORIAS.filter(
    (categoria) => !String(respostas?.[categoria.chave] ?? "").trim(),
  ).map((categoria) => categoria.rotulo);
}

function cancelarRascunho() {
  if (estado.rascunhoTimer) {
    window.clearTimeout(estado.rascunhoTimer);
    estado.rascunhoTimer = null;
  }
}

function agendarRascunho() {
  cancelarRascunho();
  estado.rascunhoTimer = window.setTimeout(() => {
    void enviarRascunho();
  }, 300);
}

async function enviarRascunho() {
  estado.rascunhoTimer = null;

  if (estado.sala?.status !== "jogando" || estado.submetendo) return;

  const respostas = dadosDoFormulario();
  const serializado = JSON.stringify(respostas);
  if (serializado === estado.ultimoRascunhoEnviado) return;

  estado.ultimoRascunhoEnviado = serializado;

  try {
    await api("/api/rascunho", { respostas });
  } catch {
    estado.ultimoRascunhoEnviado = "";
  }
}

function renderizarJogo(sala) {
  mostrarVista("view-jogo");

  if (estado.formularioRodada !== sala.rodada) {
    cancelarRascunho();
    montarFormulario();
    estado.formularioRodada = sala.rodada;
    estado.submetendo = false;
    estado.ultimoRascunhoEnviado = "";
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (window.matchMedia("(pointer: fine)").matches) {
      window.setTimeout(() => {
        const primeiroCampo = $("categorias-grid")?.querySelector("input");
        primeiroCampo?.focus({ preventScroll: true });
      }, 220);
    }
  }

  const letra = sala.letra || "";
  const bannerLetra = $("letra-rodada");
  bannerLetra.hidden = !letra;
  $("letra-rodada-valor").textContent = letra || "?";
  $("letra-rodada-nome").textContent = letra || "?";

  if (letra) {
    const chaveLetra = `${sala.rodada}:${letra}`;
    if (estado.letraAviso !== chaveLetra) {
      estado.letraAviso = chaveLetra;
      mostrarToast(`Letra sorteada: ${letra}`, "info");
      bannerLetra.classList.remove("letter-banner--draw");
      void bannerLetra.offsetWidth;
      bannerLetra.classList.add("letter-banner--draw");
    }
  }

  for (const categoria of CATEGORIAS) {
    const campo = $(`cat-${categoria.chave}`);
    if (!campo) continue;
    campo.placeholder = letra
      ? `Começa com ${letra}`
      : categoria.exemplo;
  }

  $("jogo-eyebrow").textContent = `Rodada ${sala.rodada} de ${sala.totalRodadas}`;
  $("jogo-titulo").textContent =
    sala.rodada === sala.totalRodadas
      ? "Última rodada. Vale tudo."
      : "Prepare as respostas.";

  const prontos = sala.jogadores.filter((jogador) => jogador.pronto).length;
  const total = sala.jogadores.length;
  const textoProntos = $("prontos-texto");
  if (textoProntos) {
    textoProntos.textContent = `${prontos} de ${total} enviaram`;
  }

  $("players-badge").innerHTML = sala.jogadores
    .map(
      (jogador) => `
        <span
          class="mini-player ${jogador.pronto ? "is-ready" : ""} ${
            jogador.conectado ? "" : "is-offline"
          }"
          title="${escaparHtml(jogador.nome)}${
            jogador.pronto ? " · pronto" : ""
          }${jogador.conectado ? "" : " · desconectado"}"
        >
          <i style="background: ${jogador.cor}">${escaparHtml(
            inicial(jogador.nome),
          )}</i>
          <span>${escaparHtml(jogador.nome)}</span>
          ${jogador.pronto ? '<b aria-hidden="true">✓</b>' : ""}
        </span>`,
    )
    .join("");

  const eu = sala.jogadores.find((jogador) => jogador.id === estado.meuId);
  const enviado = Boolean(eu?.pronto);
  const bloqueado = enviado || estado.submetendo;
  const form = $("form-respostas");
  const aguardando = $("aguardando-envio");
  const botaoEnviar = $("btn-enviar-respostas");

  form.hidden = enviado;
  aguardando.hidden = !enviado;

  if (enviado) {
    const faltam = sala.jogadores.filter((jogador) => !jogador.pronto).length;
    $("aguardando-texto").textContent =
      faltam > 0
        ? `Agora é só esperar: faltam ${faltam} ${
            faltam === 1 ? "jogador" : "jogadores"
          }.`
        : "Todo mundo enviou! Comparando as respostas…";
  }

  form.classList.toggle("is-locked", bloqueado);
  form.querySelectorAll("input").forEach((campo) => {
    campo.disabled = bloqueado;
  });
  botaoEnviar.disabled = bloqueado;
  botaoEnviar.innerHTML = estado.submetendo
    ? 'Enviando <span aria-hidden="true">···</span>'
    : 'Enviar respostas <span aria-hidden="true">→</span>';

  const souHost = sala.hostId === estado.meuId;
  $("btn-encerrar-rodada").hidden = !souHost;

  iniciarTimer();
}

function renderizarRevelacao(sala) {
  pararTimer();
  mostrarVista("view-revelacao");

  const entrada =
    sala.historico.find((item) => item.rodada === sala.rodada) ||
    sala.historico[sala.historico.length - 1];

  if (!entrada) {
    mostrarToast("Aguardando o resultado da rodada…", "info");
    return;
  }

  if (!estado.revelacao || estado.revelacao.rodada !== sala.rodada) {
    estado.revelacao = {
      rodada: sala.rodada,
      indice: 0,
      concluida: false,
    };
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const revelacao = estado.revelacao;
  const calculo = StopScoring.calcularRodada(entrada);
  const totais = StopScoring.calcularTotais(sala.historico);
  const finalizada = sala.status === "finalizada";
  const indice = Math.min(revelacao.indice, TOTAL_COLUNAS - 1);
  const categoria = CATEGORIAS[indice];
  const letra = entrada.letra || sala.letra || "";
  const chipLetra = $("reveal-letra");

  chipLetra.hidden = !letra;
  chipLetra.textContent = letra ? `letra ${letra}` : "";

  $("reveal-eyebrow").textContent = finalizada
    ? `Rodada ${sala.rodada} de ${sala.totalRodadas} encerrada`
    : `Rodada ${sala.rodada} encerrada`;
  $("reveal-titulo").textContent = finalizada
    ? "Última comparação."
    : "Hora de comparar.";

  const motivo = entrada.motivo || (finalizada ? null : "tempo");
  const stopPor = entrada.stopPor || sala.stopPor;
  const motivoEl = $("reveal-motivo");

  if (motivo === "stop" && stopPor) {
    motivoEl.textContent = `🛑 ${stopPor.nome} gritou STOP!`;
    motivoEl.hidden = false;
  } else if (motivo === "tempo") {
    motivoEl.textContent = "⏱️ O tempo acabou!";
    motivoEl.hidden = false;
  } else if (motivo === "host") {
    motivoEl.textContent = "✋ O anfitrião encerrou a rodada.";
    motivoEl.hidden = false;
  } else {
    motivoEl.hidden = true;
    motivoEl.textContent = "";
  }

  if (
    motivo === "stop" &&
    stopPor.id !== estado.meuId &&
    estado.ultimoAvisoRodada !== `${sala.rodada}:stop`
  ) {
    estado.ultimoAvisoRodada = `${sala.rodada}:stop`;
    mostrarToast(`${stopPor.nome} gritou STOP!`, "sucesso");
  }

  $("reveal-contador").textContent = `coluna ${indice + 1} de ${TOTAL_COLUNAS}`;
  $("reveal-icone").textContent = categoria.icone;
  $("reveal-categoria").textContent = categoria.rotulo;
  $("reveal-dica").textContent = letra
    ? `Comece com ${letra} · ${categoria.dica}`
    : categoria.dica;

  const progresso = $("reveal-progresso");
  progresso.innerHTML = CATEGORIAS.map(
    (item, posicao) => `
      <span
        class="reveal-progress__step ${
          posicao === indice && !revelacao.concluida ? "is-current" : ""
        } ${posicao < indice || revelacao.concluida ? "is-done" : ""}"
        title="${escaparHtml(item.rotulo)}"
      ></span>`,
  ).join("");
  progresso.setAttribute("aria-valuenow", String(indice + 1));
  progresso.setAttribute(
    "aria-valuetext",
    `Coluna ${indice + 1} de ${TOTAL_COLUNAS}: ${categoria.rotulo}`,
  );

  const lista = $("reveal-respostas");
  lista.innerHTML = entrada.jogadores
    .map((jogador) => {
      const resposta =
        calculo.porJogador[jogador.id]?.categorias[categoria.chave] || {
          valor: "",
          pontos: 0,
          valida: true,
        };
      const souEu = jogador.id === estado.meuId;
      const foraDaLetra = resposta.valida === false && Boolean(resposta.valor);
      const classePontos =
        resposta.pontos === 10
          ? "points-pill--unique"
          : resposta.pontos === 5
            ? "points-pill--equal"
            : "points-pill--zero";

      return `
        <li class="answer-row ${souEu ? "answer-row--me" : ""} ${
          foraDaLetra ? "answer-row--letter-miss" : ""
        }">
          <span class="avatar avatar--small" style="background: ${
            jogador.cor
          }">${escaparHtml(inicial(jogador.nome))}</span>
          <div class="answer-row__info">
            <span class="answer-row__name">
              ${escaparHtml(jogador.nome)}
              ${souEu ? '<span class="you-badge">você</span>' : ""}
            </span>
            ${
              resposta.valor
                ? `<span class="answer-row__text">${escaparHtml(
                    resposta.valor,
                  )}</span>`
                : '<span class="answer-row__text answer-row__text--empty">— em branco</span>'
            }
            ${
              foraDaLetra
                ? `<span class="answer-row__flag">não é ${escaparHtml(
                    letra,
                  )}</span>`
                : ""
            }
          </div>
          <span class="points-pill ${classePontos}" title="${
            foraDaLetra
              ? `Não começa com a letra ${letra}`
              : resposta.pontos === 10
                ? "Resposta única"
                : resposta.pontos === 5
                  ? "Resposta repetida"
                  : "Sem resposta"
          }">
            ${resposta.pontos ? `+${resposta.pontos}` : "0"}
          </span>
        </li>`;
    })
    .join("");

  $("btn-reveal-anterior").disabled = indice === 0;
  $("reveal-dica-navegacao").textContent = revelacao.concluida
    ? ""
    : `${indice + 1} de ${TOTAL_COLUNAS}`;

  const botaoProximo = $("btn-reveal-proximo");
  if (indice >= TOTAL_COLUNAS - 1) {
    botaoProximo.innerHTML = finalizada
      ? 'Ver vencedor <span aria-hidden="true">🏆</span>'
      : 'Ver placar da rodada <span aria-hidden="true">→</span>';
  } else {
    botaoProximo.innerHTML =
      'Próxima coluna <span aria-hidden="true">→</span>';
  }

  $("reveal-conteudo").hidden = revelacao.concluida;
  $("resumo-rodada").hidden = !revelacao.concluida;

  if (revelacao.concluida) {
    renderizarResumo(sala, totais, finalizada);
  }
}

function renderizarResumo(sala, totais, finalizada) {
  $("titulo-placar").textContent = finalizada
    ? "Classificação final"
    : `Resultado da rodada ${sala.rodada}`;

  $("corpo-placar").innerHTML = totais.jogadores
    .map((jogador) => {
      const souEu = jogador.id === estado.meuId;
      const posicao =
        totais.jogadores.filter((outro) => outro.total > jogador.total)
          .length + 1;
      const medalha =
        posicao === 1
          ? "🥇"
          : posicao === 2
            ? "🥈"
            : posicao === 3
              ? "🥉"
              : String(posicao);
      return `
        <tr class="${souEu ? "score-row--me" : ""}">
          <td class="score-rank">${medalha}</td>
          <td>
            <span class="score-player">
              <span class="avatar avatar--tiny" style="background: ${
                jogador.cor
              }">${escaparHtml(inicial(jogador.nome))}</span>
              <strong>${escaparHtml(jogador.nome)}</strong>
              ${souEu ? '<span class="you-badge">você</span>' : ""}
            </span>
          </td>
          <td class="score-round">+${jogador.pontosUltimaRodada}</td>
          <td class="score-total">${jogador.total}</td>
        </tr>`;
    })
    .join("");

  const vencedorCard = $("vencedor-final");
  vencedorCard.hidden = !finalizada;

  if (finalizada) {
    const vencedores = totais.jogadores.filter(
      (jogador) => jogador.total === totais.maiorTotal,
    );
    const nomes = vencedores.map((jogador) => jogador.nome);

    if (nomes.length > 1) {
      $("vencedor-titulo").textContent = "Empate no topo!";
      $("vencedor-detalhe").textContent = `${formatarLista(
        nomes,
      )} terminaram com ${totais.maiorTotal} pontos.`;
    } else if (nomes.length === 1) {
      $("vencedor-titulo").textContent = `${nomes[0]} venceu!`;
      $("vencedor-detalhe").textContent = `${nomes[0]} terminou com ${totais.maiorTotal} pontos.`;
    } else {
      $("vencedor-titulo").textContent = "Fim da partida!";
      $("vencedor-detalhe").textContent = "Não houve pontuação nesta partida.";
    }

    $("podio-final").innerHTML = totais.jogadores
      .slice(0, 3)
      .map(
        (jogador, posicao) => `
          <span class="podium__item">
            <span>${["🥇", "🥈", "🥉"][posicao]}</span>
            <strong>${escaparHtml(jogador.nome)}</strong>
            <em>${jogador.total} pts</em>
          </span>`,
      )
      .join("");
  }

  const souHost = sala.hostId === estado.meuId;
  const botaoProxima = $("btn-proxima-rodada");
  const botaoNova = $("btn-nova-partida");
  const espera = $("aguardando-host");

  botaoProxima.hidden = finalizada || !souHost;
  botaoNova.hidden = !finalizada || !souHost;
  espera.hidden = souHost;

  if (!souHost) {
    espera.textContent = finalizada
      ? "Aguardando o anfitrião iniciar uma nova partida…"
      : "Aguardando o anfitrião liberar a próxima rodada…";
  }
}

function formatarLista(itens) {
  if (itens.length === 1) return itens[0];
  if (itens.length === 2) return `${itens[0]} e ${itens[1]}`;
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

function aplicarEstado(sala) {
  if (!sala) return;

  if (
    estado.sala &&
    estado.sala.codigo === sala.codigo &&
    Number(sala.versao || 0) < Number(estado.sala.versao || 0)
  ) {
    return;
  }

  const anterior = estado.sala;
  estado.offsetServidor = sala.servidorAgora - Date.now();
  estado.sala = sala;
  atualizarCabecalho(sala);

  if (sala.status === "lobby") {
    estado.formularioRodada = null;
    estado.revelacao = null;
    estado.submetendo = false;
    renderizarLobby(sala);
    return;
  }

  if (sala.status === "jogando") {
    if (anterior?.status !== "jogando" || anterior.rodada !== sala.rodada) {
      estado.formularioRodada = null;
      estado.revelacao = null;
      estado.submetendo = false;
    }
    renderizarJogo(sala);
    return;
  }

  renderizarRevelacao(sala);
}

function entrarSemSala() {
  estado.sala = null;
  estado.formularioRodada = null;
  estado.revelacao = null;
  estado.submetendo = false;
  atualizarCabecalho(null);
  renderizarLobby(null);
}

async function api(caminho, corpo) {
  let resposta;

  try {
    resposta = await fetch(caminho, {
      method: corpo === undefined ? "GET" : "POST",
      headers:
        corpo === undefined
          ? undefined
          : { "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    const erro = new Error("Sem conexão com o servidor.");
    erro.rede = true;
    throw erro;
  }

  let dados = null;
  try {
    dados = await resposta.json();
  } catch {
    dados = null;
  }

  if (resposta.status === 401) {
    window.location.assign("/");
    const erro = new Error("Sua sessão expirou. Entre novamente.");
    erro.status = 401;
    throw erro;
  }

  if (!resposta.ok || dados?.ok === false) {
    const erro = new Error(
      dados?.erro || "Não foi possível concluir a ação.",
    );
    erro.status = resposta.status;
    throw erro;
  }

  return dados || { ok: true };
}

async function carregarEstado() {
  if (estado.pollEmAndamento || estado.acaoEmAndamento) return;

  estado.pollEmAndamento = true;
  const sequencia = estado.sequencia;

  try {
    const dados = await api("/api/estado");
    if (sequencia !== estado.sequencia) return;

    estado.falhasPoll = 0;
    $("banner-conexao").hidden = true;

    if (dados.sala) {
      aplicarEstado(dados.sala);
    } else {
      entrarSemSala();
    }
  } catch (erro) {
    if (erro.status === 401) return;
    estado.falhasPoll += 1;
    $("banner-conexao").textContent =
      "Conexão instável. Tentando sincronizar…";
    $("banner-conexao").hidden = false;
  } finally {
    estado.pollEmAndamento = false;
    agendarPoll();
  }
}

function agendarPoll() {
  if (estado.pollTimer) {
    window.clearTimeout(estado.pollTimer);
    estado.pollTimer = null;
  }
  if (estado.acaoEmAndamento) return;

  const atraso =
    estado.falhasPoll > 0
      ? INTERVALO_POLL_ERRO_MS
      : estado.sala?.status === "jogando"
        ? INTERVALO_POLL_JOGO_MS
        : INTERVALO_POLL_MS;
  estado.pollTimer = window.setTimeout(carregarEstado, atraso);
}

async function executar(caminho, corpo = {}) {
  estado.acaoEmAndamento = true;
  estado.sequencia += 1;
  const sequencia = estado.sequencia;

  try {
    const dados = await api(caminho, corpo);
    if (sequencia !== estado.sequencia) return dados;

    if (dados.semSala) {
      entrarSemSala();
    } else if (dados.sala) {
      aplicarEstado(dados.sala);
    }

    return dados;
  } finally {
    estado.acaoEmAndamento = false;
    agendarPoll();
  }
}

function comBotao(btn, acao) {
  return async (...args) => {
    if (btn?.disabled) return;
    const estavaDesabilitado = btn?.disabled || false;
    if (btn) btn.disabled = true;

    try {
      await acao(...args);
    } catch (erro) {
      mostrarToast(erro.message, "erro");
    } finally {
      if (btn && document.body.contains(btn) && !estavaDesabilitado) {
        btn.disabled = false;
      }
    }
  };
}

async function copiarTexto(texto) {
  if (!texto) return;

  try {
    await navigator.clipboard.writeText(texto);
    mostrarToast(`Código ${texto} copiado!`, "sucesso");
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();

    try {
      document.execCommand("copy");
      mostrarToast(`Código ${texto} copiado!`, "sucesso");
    } catch {
      mostrarToast(`Compartilhe o código: ${texto}`, "info");
    } finally {
      area.remove();
    }
  }
}

function ligarEventos() {
  $("btn-criar-sala").addEventListener(
    "click",
    comBotao($("btn-criar-sala"), async () => {
      await executar("/api/criar-sala");
    }),
  );

  $("form-entrar-sala").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const botao = evento.currentTarget.querySelector("button");
    const codigo = $("input-codigo-sala").value.trim().toUpperCase();

    if (codigo.length !== 4) {
      mostrarToast("Digite o código de 4 caracteres da sala.", "erro");
      $("input-codigo-sala").focus();
      return;
    }

    botao.disabled = true;
    try {
      await executar("/api/entrar-sala", { codigo });
      $("input-codigo-sala").value = "";
    } catch (erro) {
      mostrarToast(erro.message, "erro");
    } finally {
      botao.disabled = false;
    }
  });

  $("input-codigo-sala").addEventListener("input", (evento) => {
    evento.target.value = evento.target.value
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 4);
  });

  $("btn-copiar-codigo").addEventListener("click", () =>
    copiarTexto(estado.sala?.codigo),
  );

  $("chip-sala").addEventListener("click", () =>
    copiarTexto(estado.sala?.codigo),
  );

  $("btn-iniciar-jogo").addEventListener(
    "click",
    comBotao($("btn-iniciar-jogo"), async () => {
      await executar("/api/iniciar-jogo");
    }),
  );

  $("btn-sair-sala").addEventListener(
    "click",
    comBotao($("btn-sair-sala"), async () => {
      if (!window.confirm("Sair desta sala?")) return;
      await executar("/api/sair-sala");
    }),
  );

  $("letras-grid").addEventListener("click", async (evento) => {
    const botao = evento.target.closest("[data-letra]");
    if (!botao || estado.letrasSalvando) return;

    const sala = estado.sala;
    if (!sala || sala.status !== "lobby" || sala.hostId !== estado.meuId) {
      return;
    }

    const letra = botao.dataset.letra;
    const excluidas = new Set(sala.letrasExcluidas || []);

    if (excluidas.has(letra)) {
      excluidas.delete(letra);
    } else {
      excluidas.add(letra);
    }

    const disponiveis = StopScoring.LETRAS.filter(
      (item) => !excluidas.has(item),
    );

    if (disponiveis.length === 0) {
      mostrarToast(
        "Deixe pelo menos uma letra disponível para o sorteio.",
        "erro",
      );
      return;
    }

    estado.letrasSalvando = true;
    $("letras-grid")
      .querySelectorAll("button")
      .forEach((item) => {
        item.disabled = true;
      });

    try {
      await executar("/api/letras", {
        excluidas: Array.from(excluidas).sort(),
      });
    } catch (erro) {
      mostrarToast(erro.message, "erro");
    } finally {
      estado.letrasSalvando = false;
      if (estado.sala?.status === "lobby") renderizarLobby(estado.sala);
    }
  });

  $("categorias-grid").addEventListener("input", () => {
    if (estado.sala?.status !== "jogando" || estado.submetendo) return;
    agendarRascunho();
  });

  $("form-respostas").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (estado.submetendo) return;

    const respostas = dadosDoFormulario();
    const faltantes = categoriasFaltantes(respostas);

    if (faltantes.length > 0) {
      const lista =
        faltantes.length === 1
          ? faltantes[0]
          : `${faltantes.slice(0, -1).join(", ")} e ${
              faltantes[faltantes.length - 1]
            }`;
      mostrarToast(
        `Ainda faltam itens: ${lista}. Preencha todas as categorias para gritar STOP!`,
        "erro",
      );

      const primeiroFaltante = CATEGORIAS.find(
        (categoria) => categoria.rotulo === faltantes[0],
      );
      $(`cat-${primeiroFaltante.chave}`)?.focus();
      return;
    }

    const letra = estado.sala?.letra;
    if (letra) {
      const foraDaLetra = CATEGORIAS.filter((categoria) => {
        const valor = String(respostas[categoria.chave] ?? "").trim();
        if (!valor) return false;
        const normalizado = StopScoring.normalizarResposta(
          categoria.chave,
          valor,
        );
        return !StopScoring.respostaComecaComLetra(normalizado, letra);
      });

      if (foraDaLetra.length > 0) {
        const lista = foraDaLetra
          .map((categoria) => categoria.rotulo)
          .join(", ");
        const continuar = window.confirm(
          `Estas respostas não começam com a letra ${letra} e valerão 0 pontos: ${lista}. Enviar mesmo assim?`,
        );

        if (!continuar) {
          $(`cat-${foraDaLetra[0].chave}`)?.focus();
          return;
        }
      }
    }

    cancelarRascunho();
    estado.submetendo = true;
    const form = $("form-respostas");
    form.classList.add("is-locked");
    form.querySelectorAll("input").forEach((campo) => {
      campo.disabled = true;
    });
    $("btn-enviar-respostas").disabled = true;
    $("btn-enviar-respostas").innerHTML =
      'Gritando STOP <span aria-hidden="true">···</span>';

    try {
      await executar("/api/enviar-respostas", { respostas });
      const eu = estado.sala?.jogadores?.find(
        (jogador) => jogador.id === estado.meuId,
      );
      mostrarToast(`${eu?.nome || estado.nome || "Você"} gritou STOP!`, "sucesso");
    } catch (erro) {
      estado.submetendo = false;
      form.classList.remove("is-locked");
      form.querySelectorAll("input").forEach((campo) => {
        campo.disabled = false;
      });
      $("btn-enviar-respostas").disabled = false;
      $("btn-enviar-respostas").innerHTML =
        'Enviar respostas <span aria-hidden="true">→</span>';
      mostrarToast(erro.message, "erro");
    }
  });

  $("btn-encerrar-rodada").addEventListener(
    "click",
    comBotao($("btn-encerrar-rodada"), async () => {
      if (
        !window.confirm(
          "Encerrar a rodada agora? Quem não enviou ficará sem pontos nesta rodada.",
        )
      ) {
        return;
      }
      await executar("/api/encerrar-rodada");
    }),
  );

  $("btn-reveal-anterior").addEventListener("click", () => {
    if (!estado.revelacao || estado.revelacao.indice === 0) return;
    estado.revelacao.indice -= 1;
    renderizarRevelacao(estado.sala);
  });

  $("btn-reveal-proximo").addEventListener("click", () => {
    if (!estado.revelacao || !estado.sala) return;

    if (estado.revelacao.indice < TOTAL_COLUNAS - 1) {
      estado.revelacao.indice += 1;
      renderizarRevelacao(estado.sala);
      return;
    }

    estado.revelacao.concluida = true;
    renderizarRevelacao(estado.sala);
    window.setTimeout(() => {
      $("resumo-rodada")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
  });

  $("btn-proxima-rodada").addEventListener(
    "click",
    comBotao($("btn-proxima-rodada"), async () => {
      await executar("/api/proxima-rodada");
    }),
  );

  $("btn-nova-partida").addEventListener(
    "click",
    comBotao($("btn-nova-partida"), async () => {
      if (!window.confirm("Jogar novamente? O placar será zerado.")) return;
      await executar("/api/reiniciar-jogo");
    }),
  );

  $("form-sair").addEventListener("submit", (evento) => {
    const mensagem =
      estado.sala && estado.sala.status !== "lobby"
        ? "Sair do jogo? A partida em andamento continuará sem você."
        : "Sair do jogo?";
    if (!window.confirm(mensagem)) {
      evento.preventDefault();
    }
  });
}

async function iniciar() {
  ligarEventos();
  atualizarCabecalho(null);

  try {
    const sessao = await api("/api/sessao");
    estado.meuId = sessao.id;
    estado.nome = sessao.nome;
    atualizarCabecalho(estado.sala);
    await carregarEstado();
  } catch (erro) {
    if (erro.status !== 401) {
      $("banner-conexao").textContent =
        "Não foi possível carregar sua sessão. Recarregue a página.";
      $("banner-conexao").hidden = false;
    }
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (estado.pollTimer) {
    window.clearTimeout(estado.pollTimer);
    estado.pollTimer = null;
  }
  carregarEstado();
});

window.addEventListener("online", () => {
  if (estado.pollTimer) {
    window.clearTimeout(estado.pollTimer);
    estado.pollTimer = null;
  }
  carregarEstado();
});

iniciar();
