"use strict";

const crypto = require("node:crypto");

const NOME_COOKIE = "stop.sid";
const DURACAO_COOKIE_MS = 7 * 24 * 60 * 60 * 1000;
const SEGREDO =
  process.env.SESSION_SECRET || "stop-segredo-local-troque-em-producao";

function assinar(payload) {
  return crypto
    .createHmac("sha256", SEGREDO)
    .update(payload)
    .digest("base64url");
}

function serializar(dados) {
  const payload = Buffer.from(JSON.stringify(dados), "utf8").toString(
    "base64url",
  );
  return `${payload}.${assinar(payload)}`;
}

function desserializar(valor) {
  if (typeof valor !== "string") return null;

  const separador = valor.lastIndexOf(".");
  if (separador <= 0) return null;

  const payload = valor.slice(0, separador);
  const assinatura = valor.slice(separador + 1);
  const esperada = assinar(payload);
  const recebidaBuffer = Buffer.from(assinatura);
  const esperadaBuffer = Buffer.from(esperada);

  if (
    recebidaBuffer.length !== esperadaBuffer.length ||
    !crypto.timingSafeEqual(recebidaBuffer, esperadaBuffer)
  ) {
    return null;
  }

  try {
    const dados = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (!dados || typeof dados !== "object") return null;

    return {
      id: typeof dados.id === "string" ? dados.id : null,
      nome: typeof dados.nome === "string" ? dados.nome : null,
      sala: typeof dados.sala === "string" ? dados.sala : null,
    };
  } catch {
    return null;
  }
}

function lerCookies(req) {
  const bruto = req.headers.cookie;
  if (!bruto) return {};

  const cookies = {};
  for (const parte of bruto.split(";")) {
    const indice = parte.indexOf("=");
    if (indice < 0) continue;

    const chave = parte.slice(0, indice).trim();
    if (!chave) continue;

    try {
      cookies[chave] = decodeURIComponent(parte.slice(indice + 1).trim());
    } catch {
      cookies[chave] = parte.slice(indice + 1).trim();
    }
  }
  return cookies;
}

function lerSessao(req) {
  return desserializar(lerCookies(req)[NOME_COOKIE]);
}

function ehHttps(req) {
  return Boolean(req.secure) || req.headers["x-forwarded-proto"] === "https";
}

function salvarSessao(req, res, dados) {
  res.cookie(NOME_COOKIE, serializar(dados), {
    httpOnly: true,
    sameSite: "lax",
    secure: ehHttps(req),
    path: "/",
    maxAge: DURACAO_COOKIE_MS,
  });
}

function limparSessao(res) {
  res.clearCookie(NOME_COOKIE, { path: "/" });
}

module.exports = {
  NOME_COOKIE,
  lerSessao,
  salvarSessao,
  limparSessao,
};
