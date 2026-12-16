"use strict";

const crypto = require("node:crypto");

const TTL_SALA_SEGUNDOS = 4 * 60 * 60;

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class MemoryStore {
  constructor() {
    this.tipo = "memoria";
    this.dados = new Map();
    this.locks = new Map();
  }

  async get(chave) {
    const item = this.dados.get(chave);
    if (!item) return null;

    if (item.expiraEm && item.expiraEm <= Date.now()) {
      this.dados.delete(chave);
      return null;
    }
    return item.valor;
  }

  async set(chave, valor, ttlSegundos) {
    this.dados.set(chave, {
      valor,
      expiraEm: ttlSegundos ? Date.now() + ttlSegundos * 1000 : null,
    });
    return "OK";
  }

  async del(chave) {
    this.dados.delete(chave);
    return 1;
  }

  async adquirirLock(chave, ttlMs) {
    const agora = Date.now();
    const atual = this.locks.get(chave);
    if (atual && atual.expiraEm > agora) return null;

    const token = crypto.randomUUID();
    this.locks.set(chave, { token, expiraEm: agora + ttlMs });
    return token;
  }

  async liberarLock(chave, token) {
    const atual = this.locks.get(chave);
    if (atual?.token === token) this.locks.delete(chave);
    return 1;
  }
}

class RedisStore {
  constructor(url, token) {
    this.tipo = "redis";
    this.url = url.replace(/\/+$/, "");
    this.token = token;
  }

  async comando(...argumentos) {
    const resposta = await fetch(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(argumentos),
      cache: "no-store",
    });

    if (!resposta.ok) {
      throw new Error(`O Redis respondeu com status ${resposta.status}.`);
    }

    const dados = await resposta.json();
    if (dados.error) throw new Error(dados.error);
    return dados.result;
  }

  get(chave) {
    return this.comando("GET", chave);
  }

  set(chave, valor, ttlSegundos) {
    if (ttlSegundos) {
      return this.comando("SET", chave, valor, "EX", ttlSegundos);
    }
    return this.comando("SET", chave, valor);
  }

  del(chave) {
    return this.comando("DEL", chave);
  }

  async adquirirLock(chave, ttlMs) {
    const token = crypto.randomUUID();
    const resultado = await this.comando(
      "SET",
      chave,
      token,
      "NX",
      "PX",
      ttlMs,
    );
    return resultado === "OK" ? token : null;
  }

  async liberarLock(chave, token) {
    return this.comando(
      "EVAL",
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      chave,
      token,
    );
  }
}

function criarStore() {
  if (process.env.STOP_STORE === "memory") {
    if (process.env.VERCEL) {
      console.warn(
        "[STOP] STOP_STORE=memory na Vercel: as salas não serão compartilhadas entre instâncias.",
      );
    }
    return new MemoryStore();
  }

  const url =
    process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) return new RedisStore(url, token);

  if (process.env.VERCEL) {
    console.warn(
      "[STOP] Nenhum Redis configurado. Na Vercel, configure Upstash Redis para que as salas funcionem entre instâncias.",
    );
  }

  return new MemoryStore();
}

async function comLock(store, chave, acao) {
  const token = await store.adquirirLock(chave, 5000);
  if (!token) return null;

  try {
    return await acao();
  } finally {
    await store.liberarLock(chave, token).catch(() => {});
  }
}

module.exports = {
  TTL_SALA_SEGUNDOS,
  MemoryStore,
  RedisStore,
  criarStore,
  comLock,
  esperar,
  store: criarStore(),
};
