"use strict";

process.env.STOP_STORE = "memory";
process.env.ROUND_SECONDS = "5";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const StopScoring = require("../public/scoring.js");
const app = require("../server.js");

let servidor;
let url;

function criarCliente() {
  let cookie = "";

  async function pedir(caminho, opcoes = {}) {
    const headers = { ...(opcoes.headers || {}) };
    if (cookie) headers.Cookie = cookie;

    let body = opcoes.body;
    if (opcoes.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opcoes.json);
    }

    const resposta = await fetch(`${url}${caminho}`, {
      method: opcoes.method || (opcoes.json !== undefined ? "POST" : "GET"),
      headers,
      body,
      redirect: "manual",
    });

    const recebidos =
      typeof resposta.headers.getSetCookie === "function"
        ? resposta.headers.getSetCookie()
        : resposta.headers.get("set-cookie")
          ? [resposta.headers.get("set-cookie")]
          : [];

    if (recebidos.length > 0) {
      cookie = recebidos.map((item) => item.split(";")[0]).join("; ");
    }

    return resposta;
  }

  return { pedir };
}

async function entrar(cliente, nome) {
  const resposta = await cliente.pedir("/entrar", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ nome }).toString(),
  });

  assert.equal(resposta.status, 302);
  assert.equal(resposta.headers.get("location"), "/jogo");

  const sessao = await cliente.pedir("/api/sessao");
  assert.equal(sessao.status, 200);

  const dados = await sessao.json();
  assert.equal(dados.nome, nome);
  assert.match(dados.id, /^[0-9a-f-]{36}$/);

  return dados;
}

async function postar(cliente, caminho, corpo = {}, status = 200) {
  const resposta = await cliente.pedir(caminho, { json: corpo });
  const dados = await resposta.json();

  assert.equal(resposta.status, status, JSON.stringify(dados));
  assert.equal(dados.ok, true, JSON.stringify(dados));

  return dados;
}

function respostasUnicas(rodada) {
  return {
    nome: `Ana${rodada}`,
    objeto: `Abacaxi${rodada}`,
    animal: `Anta${rodada}`,
    marcas: `Adidas${rodada}`,
    filme: `Alien${rodada}`,
    fruta: `Abacate${rodada}`,
    sogra: `Amorosa${rodada}`,
    cep: `Angra${rodada}`,
  };
}

function excluidasExceto(letra) {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    .split("")
    .filter((item) => item !== letra);
}

function dormir(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("fluxo HTTP: STOP encerra a rodada na hora e preserva rascunhos", async () => {
  servidor = app.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  url = `http://127.0.0.1:${servidor.address().port}`;

  const ana = criarCliente();
  const bia = criarCliente();

  const dadosAna = await entrar(ana, "Ana");
  const dadosBia = await entrar(bia, "Bia");
  assert.notEqual(dadosAna.id, dadosBia.id);

  const saude = await ana.pedir("/api/saude");
  const dadosSaude = await saude.json();
  assert.equal(dadosSaude.armazenamento, "memoria");

  const criacao = await postar(ana, "/api/criar-sala", {}, 201);
  const codigo = criacao.sala.codigo;

  assert.equal(codigo.length, 4);
  assert.equal(criacao.sala.status, "lobby");
  assert.equal(criacao.sala.hostId, dadosAna.id);
  assert.equal(criacao.sala.jogadores.length, 1);

  const entradaBia = await postar(bia, "/api/entrar-sala", { codigo });
  assert.equal(entradaBia.sala.jogadores.length, 2);

  const tentativaBia = await bia.pedir("/api/letras", {
    json: { excluidas: ["A"] },
  });
  const dadosTentativaBia = await tentativaBia.json();
  assert.equal(tentativaBia.status, 400);
  assert.match(dadosTentativaBia.erro, /Apenas o anfitrião/);

  const semLetras = await ana.pedir("/api/letras", {
    json: { excluidas: excluidasExceto("") },
  });
  const dadosSemLetras = await semLetras.json();
  assert.equal(semLetras.status, 422);
  assert.match(dadosSemLetras.erro, /pelo menos uma letra/);

  const letras = await postar(ana, "/api/letras", {
    excluidas: excluidasExceto("A"),
  });
  assert.deepEqual(letras.sala.letrasDisponiveis, ["A"]);

  const inicio = await postar(ana, "/api/iniciar-jogo");
  assert.equal(inicio.sala.status, "jogando");
  assert.equal(inicio.sala.rodada, 1);
  assert.equal(inicio.sala.letra, "A");
  assert.equal(inicio.sala.historico.length, 0);
  assert.ok(inicio.sala.fimRodadaEm > Date.now());

  const letrasDurante = await ana.pedir("/api/letras", {
    json: { excluidas: [] },
  });
  const dadosLetrasDurante = await letrasDurante.json();
  assert.equal(letrasDurante.status, 400);
  assert.match(dadosLetrasDurante.erro, /antes da partida/);

  const respostasAna = {
    nome: "Ana",
    objeto: "Bola",
    animal: "Azul",
    marcas: "Nike",
    filme: "Matrix",
    fruta: "Maçã",
    sogra: "Engraçada",
    cep: "01001-000",
  };

  const incompletas = await ana.pedir("/api/enviar-respostas", {
    json: { respostas: { nome: "Ana" } },
  });
  const dadosIncompletas = await incompletas.json();
  assert.equal(incompletas.status, 422);
  assert.equal(dadosIncompletas.ok, false);
  assert.match(dadosIncompletas.erro, /Ainda faltam itens/);
  assert.match(dadosIncompletas.erro, /Objeto/);

  const estadoAposErro = await ana.pedir("/api/estado");
  const dadosAposErro = await estadoAposErro.json();
  assert.equal(dadosAposErro.sala.status, "jogando");
  assert.equal(dadosAposErro.sala.historico.length, 0);

  await postar(bia, "/api/rascunho", {
    respostas: { nome: "Ana" },
  });

  const resultado1 = await postar(ana, "/api/enviar-respostas", {
    respostas: respostasAna,
  });

  assert.equal(resultado1.sala.status, "revelando");
  assert.equal(resultado1.sala.historico.length, 1);
  assert.equal(resultado1.sala.historico[0].motivo, "stop");
  assert.equal(resultado1.sala.historico[0].stopPor.nome, "Ana");
  assert.equal(resultado1.sala.historico[0].letra, "A");

  const calculo1 = StopScoring.calcularRodada(resultado1.sala.historico[0]);
  assert.equal(calculo1.porJogador[dadosAna.id].categorias.nome.pontos, 5);
  assert.equal(calculo1.porJogador[dadosBia.id].categorias.nome.pontos, 5);
  assert.equal(calculo1.porJogador[dadosAna.id].categorias.objeto.pontos, 0);
  assert.equal(
    calculo1.porJogador[dadosAna.id].categorias.objeto.valida,
    false,
  );
  assert.equal(calculo1.porJogador[dadosAna.id].categorias.animal.pontos, 10);
  assert.equal(calculo1.porJogador[dadosBia.id].categorias.animal.pontos, 0);
  assert.equal(calculo1.porJogador[dadosAna.id].categorias.cep.pontos, 0);
  assert.equal(
    calculo1.porJogador[dadosAna.id].categorias.cep.valida,
    false,
  );
  assert.equal(calculo1.porJogador[dadosAna.id].total, 15);
  assert.equal(calculo1.porJogador[dadosBia.id].total, 5);

  let estadoFinal = resultado1.sala;

  for (let rodada = 2; rodada <= 10; rodada += 1) {
    const proxima = await postar(ana, "/api/proxima-rodada");
    assert.equal(proxima.sala.status, "jogando");
    assert.equal(proxima.sala.rodada, rodada);
    assert.equal(proxima.sala.letra, "A");

    const fim = await postar(ana, "/api/enviar-respostas", {
      respostas: respostasUnicas(rodada),
    });

    estadoFinal = fim.sala;
    assert.equal(estadoFinal.historico.length, rodada);
    assert.equal(estadoFinal.historico[rodada - 1].motivo, "stop");
    assert.equal(estadoFinal.historico[rodada - 1].letra, "A");

    const calculoRodada = StopScoring.calcularRodada(
      estadoFinal.historico[rodada - 1],
    );
    assert.equal(
      calculoRodada.porJogador[dadosAna.id].categorias.cep.pontos,
      10,
    );
  }

  assert.equal(estadoFinal.status, "finalizada");
  assert.equal(estadoFinal.historico.length, 10);

  const totais = StopScoring.calcularTotais(estadoFinal.historico);
  const totalAna = totais.jogadores.find(
    (jogador) => jogador.id === dadosAna.id,
  );
  const totalBia = totais.jogadores.find(
    (jogador) => jogador.id === dadosBia.id,
  );

  assert.equal(totalAna.total, 15 + 9 * 80);
  assert.equal(totalBia.total, 5);
  assert.deepEqual(totais.vencedores, [dadosAna.id]);

  const reinicio = await postar(ana, "/api/reiniciar-jogo");
  assert.equal(reinicio.sala.status, "lobby");
  assert.equal(reinicio.sala.historico.length, 0);
  assert.equal(reinicio.sala.rodada, 0);
  assert.equal(reinicio.sala.letra, null);
  assert.deepEqual(reinicio.sala.letrasDisponiveis, ["A"]);

  const estadoAna = await ana.pedir("/api/estado");
  const dadosEstadoAna = await estadoAna.json();
  assert.equal(dadosEstadoAna.sala.codigo, codigo);

  await postar(ana, "/api/sair-sala");
  await postar(bia, "/api/sair-sala");
});

test("a rodada encerra pelo tempo e conta os rascunhos digitados", async () => {
  const caio = criarCliente();
  const duda = criarCliente();

  const dadosCaio = await entrar(caio, "Caio");
  await entrar(duda, "Duda");

  const criacao = await postar(caio, "/api/criar-sala", {}, 201);
  const codigo = criacao.sala.codigo;
  await postar(duda, "/api/entrar-sala", { codigo });
  const letras = await postar(caio, "/api/letras", {
    excluidas: excluidasExceto("Z"),
  });
  assert.deepEqual(letras.sala.letrasDisponiveis, ["Z"]);

  const inicio = await postar(caio, "/api/iniciar-jogo");
  assert.equal(inicio.sala.letra, "Z");

  await postar(duda, "/api/rascunho", {
    respostas: { nome: "Zeca", animal: "Zebra" },
  });

  await dormir(5400);

  const estado = await caio.pedir("/api/estado");
  const dados = await estado.json();

  assert.equal(dados.sala.status, "revelando");
  assert.equal(dados.sala.historico.length, 1);
  assert.equal(dados.sala.historico[0].motivo, "tempo");
  assert.equal(dados.sala.historico[0].stopPor, null);
  assert.equal(dados.sala.historico[0].letra, "Z");

  const entrada = dados.sala.historico[0];
  const jogadoraDuda = entrada.jogadores.find(
    (jogador) => jogador.id !== dadosCaio.id,
  );

  assert.equal(jogadoraDuda.respostas.nome, "Zeca");
  assert.equal(jogadoraDuda.respostas.animal, "Zebra");

  const calculo = StopScoring.calcularRodada(entrada);
  assert.equal(calculo.porJogador[jogadoraDuda.id].categorias.nome.pontos, 10);
  assert.equal(
    calculo.porJogador[jogadoraDuda.id].categorias.animal.pontos,
    10,
  );
  assert.equal(calculo.porJogador[jogadoraDuda.id].total, 20);
});

test.after(async () => {
  if (servidor) {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
