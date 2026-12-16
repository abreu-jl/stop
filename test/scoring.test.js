"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const StopScoring = require("../public/scoring.js");

test("categorias na ordem solicitada", () => {
  assert.deepEqual(StopScoring.CHAVES, [
    "nome",
    "objeto",
    "animal",
    "marcas",
    "filme",
    "fruta",
    "sogra",
    "cep",
  ]);
});

test("normaliza maiúsculas, acentos, pontuação e CEP", () => {
  assert.equal(
    StopScoring.normalizarResposta("fruta", "  Mãçã  "),
    "maca",
  );
  assert.equal(
    StopScoring.normalizarResposta("cep", "01001-000"),
    StopScoring.normalizarResposta("cep", "01001000"),
  );
  assert.equal(
    StopScoring.normalizarResposta("cep", "São Paulo"),
    "sao paulo",
  );
  assert.equal(
    StopScoring.normalizarResposta("nome", "Ana-Maria"),
    StopScoring.normalizarResposta("nome", "ana maria"),
  );
  assert.equal(StopScoring.normalizarResposta("animal", "   "), "");
});

test("respostas repetidas valem 5 e respostas únicas valem 10", () => {
  const entrada = {
    rodada: 1,
    jogadores: [
      {
        id: "ana",
        nome: "Ana",
        cor: "#ff6b6b",
        respostas: {
          nome: "Ana",
          objeto: "Bola",
          animal: "Azul",
          marcas: "Nike",
          filme: "Matrix",
          fruta: "Maçã",
          sogra: "Engraçada",
          cep: "01001-000",
        },
      },
      {
        id: "bia",
        nome: "Bia",
        cor: "#2ec4a6",
        respostas: {
          nome: "Ana",
          objeto: "Carro",
          animal: "azul",
          marcas: "nike",
          filme: "Matrix",
          fruta: "Banana",
          sogra: "engraçada",
          cep: "01001000",
        },
      },
    ],
  };

  const calculo = StopScoring.calcularRodada(entrada);

  assert.equal(calculo.porJogador.ana.categorias.nome.pontos, 5);
  assert.equal(calculo.porJogador.bia.categorias.objeto.pontos, 10);
  assert.equal(calculo.porJogador.ana.categorias.filme.pontos, 5);
  assert.equal(calculo.porJogador.ana.categorias.fruta.pontos, 10);
  assert.equal(calculo.porJogador.bia.categorias.cep.pontos, 5);
  assert.equal(calculo.porJogador.ana.total, 50);
  assert.equal(calculo.porJogador.bia.total, 50);
});

test("resposta em branco vale zero e não entra na contagem de repetidas", () => {
  const calculo = StopScoring.calcularRodada({
    rodada: 1,
    jogadores: [
      {
        id: "a",
        nome: "A",
        cor: "#000",
        respostas: { animal: "" },
      },
      {
        id: "b",
        nome: "B",
        cor: "#fff",
        respostas: { animal: "Verde" },
      },
    ],
  });

  assert.equal(calculo.porJogador.a.categorias.animal.pontos, 0);
  assert.equal(calculo.porJogador.b.categorias.animal.pontos, 10);
});

test("letra sorteada: só palavras que começam com ela pontuam, inclusive o CEP", () => {
  const calculo = StopScoring.calcularRodada({
    rodada: 1,
    letra: "A",
    jogadores: [
      {
        id: "ana",
        nome: "Ana",
        cor: "#f00",
        respostas: {
          nome: "Ana",
          objeto: "Bola",
          animal: "Águia",
          fruta: "",
          cep: "Angra dos Reis",
        },
      },
      {
        id: "bia",
        nome: "Bia",
        cor: "#0f0",
        respostas: {
          nome: "ana",
          objeto: "Abacaxi",
          animal: "Anta",
          fruta: "Banana",
          cep: "Campinas",
        },
      },
    ],
  });

  assert.equal(calculo.letra, "A");
  assert.equal(calculo.porJogador.ana.categorias.nome.pontos, 5);
  assert.equal(calculo.porJogador.bia.categorias.nome.pontos, 5);
  assert.equal(calculo.porJogador.ana.categorias.objeto.pontos, 0);
  assert.equal(calculo.porJogador.ana.categorias.objeto.valida, false);
  assert.equal(calculo.porJogador.bia.categorias.objeto.pontos, 10);
  assert.equal(calculo.porJogador.ana.categorias.animal.pontos, 10);
  assert.equal(calculo.porJogador.bia.categorias.animal.pontos, 10);
  assert.equal(calculo.porJogador.bia.categorias.fruta.pontos, 0);
  assert.equal(calculo.porJogador.ana.categorias.cep.pontos, 10);
  assert.equal(calculo.porJogador.ana.categorias.cep.valida, true);
  assert.equal(calculo.porJogador.bia.categorias.cep.pontos, 0);
  assert.equal(calculo.porJogador.bia.categorias.cep.valida, false);
});

test("resposta fora da letra não entra na contagem de repetidas", () => {
  const calculo = StopScoring.calcularRodada({
    rodada: 1,
    letra: "A",
    jogadores: ["a", "b", "c", "d"].map((id) => ({
      id,
      nome: id,
      cor: "#000",
      respostas: {
        animal: id === "a" || id === "b" ? "Baleia" : id === "c" ? "Anta" : "anta",
      },
    })),
  });

  assert.equal(calculo.porJogador.a.categorias.animal.pontos, 0);
  assert.equal(calculo.porJogador.b.categorias.animal.pontos, 0);
  assert.equal(calculo.porJogador.c.categorias.animal.pontos, 5);
  assert.equal(calculo.porJogador.d.categorias.animal.pontos, 5);
});

test("soma os totais de todas as rodadas e encontra o vencedor", () => {
  const historico = [
    {
      rodada: 1,
      jogadores: [
        {
          id: "a",
          nome: "Ana",
          cor: "#f00",
          respostas: { nome: "Ana", animal: "Azul" },
        },
        {
          id: "b",
          nome: "Bia",
          cor: "#0f0",
          respostas: { nome: "Ana", animal: "Verde" },
        },
      ],
    },
    {
      rodada: 2,
      jogadores: [
        {
          id: "a",
          nome: "Ana",
          cor: "#f00",
          respostas: { nome: "Carlos", animal: "Roxo" },
        },
        {
          id: "b",
          nome: "Bia",
          cor: "#0f0",
          respostas: {},
        },
      ],
    },
  ];

  const totais = StopScoring.calcularTotais(historico);
  const ana = totais.jogadores.find((jogador) => jogador.id === "a");
  const bia = totais.jogadores.find((jogador) => jogador.id === "b");

  assert.equal(ana.total, 35);
  assert.equal(bia.total, 15);
  assert.deepEqual(totais.vencedores, ["a"]);
  assert.equal(ana.pontosUltimaRodada, 20);
});

test("uma resposta repetida entre mais de dois jogadores continua valendo 5", () => {
  const calculo = StopScoring.calcularRodada({
    rodada: 1,
    jogadores: ["a", "b", "c"].map((id) => ({
      id,
      nome: id,
      cor: "#000",
      respostas: { animal: "Azul" },
    })),
  });

  assert.equal(calculo.porJogador.a.categorias.animal.pontos, 5);
  assert.equal(calculo.porJogador.b.categorias.animal.pontos, 5);
  assert.equal(calculo.porJogador.c.categorias.animal.pontos, 5);
});
