// API do lily.mark — roda como Cloudflare Pages Function, com o banco D1 em env.DB.
//
// Grupos ("assistir junto"):
//   POST   /api/grupos          cria um grupo novo             (sem login)
//   POST   /api/entrar          entra num grupo pelo convite   (sem login)
//   POST   /api/sync            manda mudanças e recebe as dos outros
//   POST   /api/convite         gera um convite novo (o antigo para de valer)
//   DELETE /api/membros/:id     tira alguém do grupo (ou a própria pessoa sai)
//
// Capas e episódios (TMDB). A chave fica no servidor (env.TMDB_TOKEN):
//   GET /api/tmdb/busca?q=...
//   GET /api/tmdb/serie/:id
//   GET /api/tmdb/serie/:id/temporada/:n
//   GET /api/tmdb/filme/:id
//
// Quem está num grupo se identifica com "Authorization: Bearer <token>".
// O servidor guarda só o hash (SHA-256) do token de cada pessoa.

const TIPOS = new Set(["titulo", "progresso"]);
const MAX_CORPO = 256 * 1024;
const MAX_DADOS = 8 * 1024;
const MAX_MUDANCAS = 500;

export async function onRequest(contexto) {
  const { request, env, params } = contexto;
  const rota = (params.rota || []).join("/");
  try {
    if (rota.startsWith("tmdb/") && request.method === "GET") return await tmdb(contexto, rota.slice(5));
    if (request.method === "POST" && rota === "grupos") return await criarGrupo(request, env);
    if (request.method === "POST" && rota === "entrar") return await entrar(request, env);
    if (request.method === "POST" && rota === "sync") return await sync(request, env);
    if (request.method === "POST" && rota === "convite") return await novoConvite(request, env);
    if (request.method === "DELETE" && rota.startsWith("membros/")) return await removerMembro(request, env, rota.slice(8));
    return erro(404, "Endereço da API não existe.");
  } catch (e) {
    if (e instanceof ErroHttp) return erro(e.status, e.message);
    console.error(e);
    return erro(500, "Erro no servidor.");
  }
}

class ErroHttp extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

function json(dados, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache },
  });
}
const erro = (status, msg) => json({ erro: msg }, status);

async function lerCorpo(request) {
  const texto = await request.text();
  if (texto.length > MAX_CORPO) throw new ErroHttp(413, "Mudanças demais de uma vez.");
  try { return texto ? JSON.parse(texto) : {}; } catch { throw new ErroHttp(400, "Corpo inválido."); }
}

function aleatorio(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hash(texto) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Compara sem vazar pelo tempo quantos caracteres batem
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function nomeValido(nome, padrao) {
  const n = String(nome ?? "").trim().slice(0, 40);
  if (n) return n;
  if (padrao) return padrao;
  throw new ErroHttp(400, "Falta o nome.");
}

// ------------------------------------------------------------------ grupos

async function autenticar(request, env) {
  const m = /^Bearer\s+(\S+)$/.exec(request.headers.get("authorization") || "");
  if (!m) throw new ErroHttp(401, "Sem acesso.");
  const membro = await env.DB.prepare("SELECT id, grupo_id, nome FROM membros WHERE token_hash = ?")
    .bind(await hash(m[1])).first();
  if (!membro) throw new ErroHttp(401, "Você não está mais neste grupo.");
  return membro;
}

async function criarMembro(env, grupoId, nome) {
  const membro = { id: aleatorio(9), token: aleatorio(24), nome };
  return {
    membro,
    stmt: env.DB.prepare("INSERT INTO membros (id, grupo_id, nome, token_hash, entrou) VALUES (?, ?, ?, ?, ?)")
      .bind(membro.id, grupoId, nome, await hash(membro.token), Date.now()),
  };
}

async function criarGrupo(request, env) {
  const corpo = await lerCorpo(request);
  const nome = nomeValido(corpo.nome);
  const nomeGrupo = nomeValido(corpo.nomeGrupo, "Nós");
  const grupoId = aleatorio(9);
  const convite = aleatorio(18);
  const { membro, stmt } = await criarMembro(env, grupoId, nome);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO grupos (id, nome, convite, rev, criado) VALUES (?, ?, ?, 0, ?)")
      .bind(grupoId, nomeGrupo, convite, Date.now()),
    stmt,
  ]);
  return json({ grupoId, nomeGrupo, convite, membroId: membro.id, token: membro.token });
}

async function entrar(request, env) {
  const corpo = await lerCorpo(request);
  const nome = nomeValido(corpo.nome);
  const grupo = await env.DB.prepare("SELECT id, nome, convite FROM grupos WHERE id = ?")
    .bind(String(corpo.grupoId || "")).first();
  if (!grupo || !iguais(grupo.convite, String(corpo.convite || ""))) {
    throw new ErroHttp(403, "Este convite não vale mais. Peça um link novo pra quem te chamou.");
  }
  const { membro, stmt } = await criarMembro(env, grupo.id, nome);
  await stmt.run();
  return json({ grupoId: grupo.id, nomeGrupo: grupo.nome, convite: grupo.convite, membroId: membro.id, token: membro.token });
}

async function novoConvite(request, env) {
  const eu = await autenticar(request, env);
  const convite = aleatorio(18);
  await env.DB.prepare("UPDATE grupos SET convite = ? WHERE id = ?").bind(convite, eu.grupo_id).run();
  return json({ convite });
}

async function removerMembro(request, env, id) {
  const eu = await autenticar(request, env);
  const r = await env.DB.prepare("DELETE FROM membros WHERE id = ? AND grupo_id = ?").bind(id, eu.grupo_id).run();
  if (!r.meta.changes) throw new ErroHttp(404, "Essa pessoa já não está no grupo.");
  return json({ ok: true });
}

async function sync(request, env) {
  const eu = await autenticar(request, env);
  const corpo = await lerCorpo(request);
  const desde = Number.isSafeInteger(corpo.desde) && corpo.desde > 0 ? corpo.desde : 0;
  const mudancas = Array.isArray(corpo.mudancas) ? corpo.mudancas : [];
  if (mudancas.length > MAX_MUDANCAS) throw new ErroHttp(413, "Mudanças demais de uma vez.");

  const db = env.DB;
  const grupo = eu.grupo_id;
  const stmts = [];

  if (mudancas.length) {
    stmts.push(db.prepare("UPDATE grupos SET rev = rev + 1 WHERE id = ?").bind(grupo));
    const gravar = db.prepare(
      `INSERT INTO linhas (grupo_id, tipo, id, dados, atualizado, apagado, rev)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT rev FROM grupos WHERE id = ?1))
       ON CONFLICT (grupo_id, tipo, id) DO UPDATE SET
         dados = excluded.dados, atualizado = excluded.atualizado,
         apagado = excluded.apagado, rev = excluded.rev
       WHERE excluded.atualizado > linhas.atualizado`
    );
    for (const m of mudancas) {
      const tipo = String(m?.tipo);
      const id = String(m?.id ?? "");
      const atualizado = Number(m?.atualizado);
      const dados = JSON.stringify(m?.dados ?? {});
      if (!TIPOS.has(tipo) || !id || id.length > 80 || !Number.isFinite(atualizado) || dados.length > MAX_DADOS) {
        throw new ErroHttp(400, "Mudança inválida.");
      }
      // Cada pessoa só mexe no próprio progresso (id = "<titulo>:<membro>")
      if (tipo === "progresso" && !id.endsWith(`:${eu.id}`)) throw new ErroHttp(403, "Esse progresso não é seu.");
      stmts.push(gravar.bind(grupo, tipo, id, dados, Math.trunc(atualizado), m.apagado ? 1 : 0));
    }
  }

  stmts.push(
    db.prepare(
      `SELECT tipo, id, dados, atualizado, apagado FROM linhas
       WHERE grupo_id = ? AND rev > ? ${desde ? "" : "AND apagado = 0"}`
    ).bind(grupo, desde),
    db.prepare("SELECT nome, rev, convite FROM grupos WHERE id = ?").bind(grupo),
    db.prepare("SELECT id, nome FROM membros WHERE grupo_id = ? ORDER BY entrou").bind(grupo)
  );

  const res = await db.batch(stmts);
  const n = res.length;
  const linhas = res[n - 3].results.map((l) => ({
    tipo: l.tipo, id: l.id, dados: JSON.parse(l.dados), atualizado: l.atualizado, apagado: !!l.apagado,
  }));
  const info = res[n - 2].results[0];
  return json({ cursor: info.rev, nomeGrupo: info.nome, convite: info.convite, eu: eu.id, membros: res[n - 1].results, linhas });
}

// ------------------------------------------------------------------ TMDB

const TMDB = "https://api.themoviedb.org/3";
const ano = (d) => (d ? Number(String(d).slice(0, 4)) || null : null);

async function tmdb({ request, env, waitUntil }, rota) {
  if (!env.TMDB_TOKEN) return erro(503, "sem-tmdb");

  // Guarda as respostas no cache do Cloudflare: menos pedidos pro TMDB e mais rápido.
  const cache = caches.default;
  const chave = new Request(new URL(request.url).toString(), { method: "GET" });
  const guardado = await cache.match(chave);
  if (guardado) return guardado;

  const pedir = async (caminho, extra = {}) => {
    const u = new URL(TMDB + caminho);
    u.searchParams.set("language", "pt-BR");
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    const r = await fetch(u, { headers: { authorization: `Bearer ${env.TMDB_TOKEN}`, accept: "application/json" } });
    if (r.status === 404) throw new ErroHttp(404, "Não achei isso no TMDB.");
    if (!r.ok) throw new ErroHttp(502, "O TMDB não respondeu agora.");
    return r.json();
  };

  let dados;
  let validade = 86400;
  let m;
  if (rota === "busca") {
    const q = (new URL(request.url).searchParams.get("q") || "").trim().slice(0, 80);
    if (!q) return json({ resultados: [] });
    const r = await pedir("/search/multi", { query: q, include_adult: "false" });
    dados = {
      resultados: r.results
        .filter((x) => x.media_type === "tv" || x.media_type === "movie")
        .slice(0, 12)
        .map((x) => ({
          tmdb: x.id,
          tipo: x.media_type === "tv" ? "serie" : "filme",
          nome: x.name || x.title,
          original: x.original_name || x.original_title,
          ano: ano(x.first_air_date || x.release_date),
          poster: x.poster_path || null,
        })),
    };
  } else if ((m = /^serie\/(\d+)$/.exec(rota))) {
    const r = await pedir(`/tv/${m[1]}`);
    const ep = (e) => (e ? { t: e.season_number, e: e.episode_number, data: e.air_date || null } : null);
    dados = {
      tmdb: r.id, tipo: "serie", nome: r.name, ano: ano(r.first_air_date), poster: r.poster_path || null,
      temporadas: (r.seasons || []).filter((t) => t.season_number > 0 && t.episode_count > 0)
        .map((t) => ({ n: t.season_number, eps: t.episode_count })),
      emProducao: !!r.in_production, ultimo: ep(r.last_episode_to_air), proximo: ep(r.next_episode_to_air),
    };
    validade = 6 * 3600;
  } else if ((m = /^serie\/(\d+)\/temporada\/(\d+)$/.exec(rota))) {
    const r = await pedir(`/tv/${m[1]}/season/${m[2]}`);
    dados = {
      n: r.season_number,
      eps: (r.episodes || []).map((e) => ({ n: e.episode_number, nome: e.name, duracao: e.runtime || null, data: e.air_date || null })),
    };
    validade = 6 * 3600;
  } else if ((m = /^filme\/(\d+)$/.exec(rota))) {
    const r = await pedir(`/movie/${m[1]}`);
    dados = { tmdb: r.id, tipo: "filme", nome: r.title, ano: ano(r.release_date), poster: r.poster_path || null, duracao: r.runtime || null };
  } else {
    return erro(404, "Endereço da API não existe.");
  }

  const resposta = json(dados, 200, `public, max-age=${validade}`);
  waitUntil(cache.put(chave, resposta.clone()));
  return resposta;
}
