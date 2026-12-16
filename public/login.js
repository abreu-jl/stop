"use strict";

fetch("/api/sessao", { credentials: "same-origin", cache: "no-store" })
  .then((resposta) => (resposta.ok ? resposta.json() : null))
  .then((dados) => {
    if (dados?.nome) window.location.replace("/jogo");
  })
  .catch(() => {});

const parametros = new URLSearchParams(window.location.search);
const erro = parametros.get("erro");
const caixaErro = document.getElementById("mensagem-erro");

if (erro && caixaErro) {
  caixaErro.textContent = erro;
  caixaErro.hidden = false;
}

const campoNome = document.getElementById("nome");
if (campoNome && !caixaErro?.hidden) {
  campoNome.setAttribute("aria-invalid", "true");
  campoNome.setAttribute("aria-describedby", "mensagem-erro");
  campoNome.focus();
}
