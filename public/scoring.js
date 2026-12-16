(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StopScoring = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORIAS = Object.freeze([
    {
      chave: "nome",
      rotulo: "Nome",
      dica: "Nome de uma pessoa",
      exemplo: "Ex.: Marina",
      icone: "👤",
    },
    {
      chave: "objeto",
      rotulo: "Objeto",
      dica: "Um objeto",
      exemplo: "Ex.: guarda-chuva",
      icone: "📦",
    },
    {
      chave: "animal",
      rotulo: "Animal",
      dica: "Um animal",
      exemplo: "Ex.: capivara",
      icone: "🐾",
    },
    {
      chave: "marcas",
      rotulo: "Marcas",
      dica: "Uma marca",
      exemplo: "Ex.: Adidas",
      icone: "🏷️",
    },
    {
      chave: "filme",
      rotulo: "Filme/Série/Desenho",
      dica: "Filme, série ou desenho",
      exemplo: "Ex.: Divertida Mente",
      icone: "🎬",
    },
    {
      chave: "fruta",
      rotulo: "Fruta/Legume/Verdura",
      dica: "Fruta, legume ou verdura",
      exemplo: "Ex.: abacaxi",
      icone: "🥕",
    },
    {
      chave: "sogra",
      rotulo: "Minha sogra é...",
      dica: "Complete a frase",
      exemplo: "Ex.: engraçada",
      icone: "👵",
    },
    {
      chave: "cep",
      rotulo: "CEP",
      dica: "Cidade, estado ou país",
      exemplo: "Ex.: Campinas",
      icone: "📍",
    },
  ]);

  const CHAVES = Object.freeze(CATEGORIAS.map((categoria) => categoria.chave));

  const LETRAS = Object.freeze("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));

  function limparEspacos(texto) {
    return String(texto ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizarLetra(valor) {
    const letra = String(valor ?? "")
      .trim()
      .toUpperCase();
    return /^[A-Z]$/.test(letra) ? letra : "";
  }

  function respostaComecaComLetra(normalizado, letra) {
    if (!letra) return true;
    if (!normalizado) return true;
    return normalizado.charAt(0).toUpperCase() === letra;
  }

  function normalizarResposta(chave, valor) {
    const texto = limparEspacos(valor);
    if (!texto) return "";

    // CEPs numéricos de partidas antigas continuam sendo comparados só pelos
    // dígitos. O campo CEP atual recebe cidade, estado ou país.
    if (chave === "cep" && (texto.match(/\d/g) || []).length >= 5) {
      return texto.replace(/\D/g, "");
    }

    return texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function calcularRodada(entrada) {
    const jogadores = Array.isArray(entrada?.jogadores)
      ? entrada.jogadores
      : [];
    const letra = normalizarLetra(entrada?.letra);
    const porJogador = {};

    for (const jogador of jogadores) {
      porJogador[jogador.id] = {
        total: 0,
        categorias: {},
      };
    }

    for (const categoria of CATEGORIAS) {
      const normalizados = new Map();
      const contagem = new Map();

      for (const jogador of jogadores) {
        const valorOriginal = limparEspacos(
          jogador.respostas?.[categoria.chave],
        );
        const normalizado = normalizarResposta(
          categoria.chave,
          valorOriginal,
        );
        const valida = respostaComecaComLetra(normalizado, letra);
        normalizados.set(jogador.id, { valorOriginal, normalizado, valida });

        if (normalizado && valida) {
          contagem.set(normalizado, (contagem.get(normalizado) || 0) + 1);
        }
      }

      for (const jogador of jogadores) {
        const dados = normalizados.get(jogador.id);
        let pontos = 0;

        if (dados.normalizado && dados.valida) {
          pontos = contagem.get(dados.normalizado) > 1 ? 5 : 10;
        }

        porJogador[jogador.id].categorias[categoria.chave] = {
          valor: dados.valorOriginal,
          pontos,
          valida: dados.valida,
          letra: letra || null,
        };
        porJogador[jogador.id].total += pontos;
      }
    }

    return {
      rodada: entrada?.rodada ?? null,
      letra: letra || null,
      jogadores,
      porJogador,
    };
  }

  function calcularTotais(historico) {
    const rodadas = Array.isArray(historico) ? historico : [];
    const acumulado = new Map();
    let ultimaRodada = null;

    for (const entrada of rodadas) {
      const calculo = calcularRodada(entrada);
      ultimaRodada = calculo;

      for (const jogador of entrada.jogadores || []) {
        if (!acumulado.has(jogador.id)) {
          acumulado.set(jogador.id, {
            id: jogador.id,
            nome: jogador.nome,
            cor: jogador.cor,
            total: 0,
            pontosUltimaRodada: 0,
          });
        }

        const registro = acumulado.get(jogador.id);
        registro.nome = jogador.nome;
        registro.cor = jogador.cor;
        registro.total += calculo.porJogador[jogador.id]?.total || 0;
      }
    }

    if (ultimaRodada) {
      for (const registro of acumulado.values()) {
        registro.pontosUltimaRodada =
          ultimaRodada.porJogador[registro.id]?.total || 0;
      }
    }

    const jogadores = Array.from(acumulado.values()).sort(
      (a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"),
    );

    const maiorTotal = jogadores.length ? jogadores[0].total : 0;
    const vencedores = jogadores
      .filter((jogador) => jogador.total === maiorTotal)
      .map((jogador) => jogador.id);

    return {
      jogadores,
      vencedores,
      maiorTotal,
    };
  }

  return {
    CATEGORIAS,
    CHAVES,
    LETRAS,
    limparEspacos,
    normalizarLetra,
    normalizarResposta,
    respostaComecaComLetra,
    calcularRodada,
    calcularTotais,
  };
});
