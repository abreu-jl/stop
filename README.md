# STOP! em rede

Jogo de palavras multiplayer (Stop / Adedonha) feito com **Node.js, Express e polling HTTP**, pronto para rodar localmente e na **Vercel** com **Upstash Redis**.

> O pedido mencionou "jogo da velha", mas as categorias descritas (nome, objeto, animal, marcas etc.) são do **Stop / Adedonha**. Este projeto implementa essa versão em rede.

## Regras

- Salas privadas com código de 4 caracteres para **2 a 8 jogadores**.
- Partida de **10 rodadas**, cada uma com 8 categorias:
  - Nome
  - Objeto
  - Animal
  - Marcas
  - Filme/Série/Desenho
  - Fruta/Legume/Verdura
  - Minha sogra é...
  - CEP (Cidade, Estado ou País)
- **Sorteio de letra a cada rodada:** o servidor sorteia uma letra inicial e todas as respostas devem começar com ela, inclusive o CEP.
  - No campo **CEP**, vale o nome de uma **cidade, estado ou país** que comece com a letra sorteada.
  - O anfitrião pode excluir letras que não quer no sorteio, na sala de espera.
  - A letra sorteada aparece em destaque durante a rodada e na revelação.
  - Respostas que não começam com a letra valem **0 pontos**.
- **O primeiro jogador que enviar todas as categorias grita STOP e encerra a rodada na hora.**
  - Quem ainda não tinha enviado tem os pontos calculados com o que já havia digitado até aquele momento (rascunhos são sincronizados automaticamente).
  - O envio é bloqueado enquanto faltar qualquer categoria, com uma mensagem listando os itens pendentes.
  - É exibida a mensagem **"<nome> gritou STOP!"**.
- Se ninguém gritar STOP, a rodada termina quando o tempo acaba (90 segundos por padrão).
- O anfitrião também pode encerrar a rodada manualmente.
- Revelação das respostas **uma coluna por vez**, com a escolha de cada jogador.
- Pontuação:
  - resposta repetida: **5 pontos**;
  - resposta única: **10 pontos**;
  - resposta em branco: **0 pontos**.
- Placar acumulado após cada rodada e classificação final com vencedor (ou empate).
- Ao atualizar a página, o jogador volta para a sala e o placar é recalculado a partir do histórico.

## Como executar localmente

Requisitos: **Node.js 20 ou superior**.

```bash
npm install
npm start
```

Abra `http://localhost:3000`.

Para desenvolvimento com reinício automático:

```bash
npm run dev
```

No Windows, se o PowerShell bloquear `npm.ps1`, use:

```powershell
npm.cmd install
npm.cmd start
```

Sem Redis configurado, o jogo usa armazenamento em memória — suficiente para desenvolvimento local, mas as salas somem ao reiniciar o servidor.

## Deploy na Vercel

1. Importe este repositório na Vercel (o `vercel.json` já configura a rota `/jogo`).
2. Crie um banco **Upstash Redis** pelo Marketplace da Vercel e conecte ao projeto.
3. Configure as variáveis de ambiente na Vercel:

| Variável | Descrição |
| --- | --- |
| `SESSION_SECRET` | Chave longa e aleatória para assinar o cookie de sessão |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Preenchidas automaticamente pela integração Upstash |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Alternativa caso use as variáveis diretas do Upstash |
| `ROUND_SECONDS` | Opcional. Duração da rodada (5 a 600 segundos; padrão 90) |

Sem Redis na Vercel, cada instância da função teria seu próprio estado e as salas ficariam inconsistentes. O Redis compartilhado resolve isso.

## Configuração local

Copie `.env.example` para `.env` se quiser usar as variáveis. O servidor lê `process.env`; para carregar um `.env` automaticamente:

```bash
node --env-file=.env server.js
```

Variáveis:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP local |
| `SESSION_SECRET` | chave de desenvolvimento | Segredo do cookie `stop.sid` |
| `ROUND_SECONDS` | `90` | Duração da rodada (5 a 600 segundos) |
| `STOP_STORE` | automático | Use `memory` para forçar armazenamento local |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | — | Upstash Redis (integração Vercel) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | — | Upstash Redis (variáveis diretas) |

Defina `SESSION_SECRET` em produção para que as sessões sobrevivam a novos deploys.

## Como jogar

1. Entre com seu nome.
2. Crie uma sala e envie o código para os amigos, ou entre com um código existente.
3. O anfitrião inicia a partida.
4. A cada rodada, preencha as 8 categorias começando pela letra sorteada (inclusive o CEP, com cidade, estado ou país) e envie. O primeiro envio completo encerra a rodada para todos.
5. Navegue pelas colunas uma por uma e veja os pontos. Respostas fora da letra valem zero.
6. Após 10 rodadas, a classificação final mostra o vencedor.

Acentos, maiúsculas e pontuação não alteram a comparação. No campo CEP, vale o nome de uma cidade, estado ou país.

## Testes

```bash
npm test
```

Os testes cobrem:

- normalização e ordem das categorias;
- filtro pela letra sorteada (inclusive acentos e o campo CEP);
- regra de 5 pontos para respostas repetidas;
- regra de 10 pontos para respostas únicas;
- respostas em branco;
- soma de várias rodadas;
- fluxo HTTP completo: sessão, sala, validação de itens faltantes, STOP imediato, rascunhos preservados, 10 rodadas e vencedor;
- encerramento pelo tempo com rascunhos contabilizados.

## Estrutura

```text
server.js           API HTTP Express (sessão, salas, rodadas, ações)
lib/game.js         Regras e ciclo de vida das salas
lib/store.js        Armazenamento em memória ou Upstash Redis, com locks
lib/sessao.js       Cookie de sessão assinado (stop.sid)
public/index.html   Página inicial
public/jogo.html    Sala de espera, rodada, revelação e resultado final
public/app.js       Polling, formulários, rascunhos, revelação e placar
public/scoring.js   Categorias e cálculo de pontos compartilhado
public/styles.css   Estilos
public/login.js     Login e redirecionamento de sessão
test/               Testes unitários e de integração
vercel.json         Configuração de deploy
```

## Observações

- O cliente sincroniza o estado por polling (mais rápido durante a rodada).
- Os rascunhos são enviados enquanto o jogador digita para que o STOP consiga contabilizar o que já foi preenchido. Isso gera escritas no Redis; ajuste `INTERVALO_POLL_JOGO_MS` em `public/app.js` e o debounce de rascunho se o consumo do Upstash for uma preocupação.
- O estado da sala expira automaticamente no Redis (TTL) e é limpo quando todos saem.
