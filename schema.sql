-- Banco do lily.mark (Cloudflare D1, que é um SQLite).
-- Só o que é DIVIDIDO com alguém vem pra cá. O que a pessoa assiste
-- sozinha, e o streaming onde assiste, ficam só no celular dela.

CREATE TABLE IF NOT EXISTS grupos (
  id       TEXT PRIMARY KEY,
  nome     TEXT NOT NULL,
  convite  TEXT NOT NULL,
  rev      INTEGER NOT NULL DEFAULT 0,
  criado   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS membros (
  id          TEXT PRIMARY KEY,
  grupo_id    TEXT NOT NULL,
  nome        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  entrou      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS membros_grupo ON membros(grupo_id);

-- As séries e filmes do grupo (tipo "titulo") e onde cada pessoa parou
-- (tipo "progresso"). Cada mudança ganha um número (rev) crescente, e cada
-- celular pergunta "o que mudou depois do número X?".
CREATE TABLE IF NOT EXISTS linhas (
  grupo_id    TEXT NOT NULL,
  tipo        TEXT NOT NULL,
  id          TEXT NOT NULL,
  dados       TEXT NOT NULL,
  atualizado  INTEGER NOT NULL,
  apagado     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (grupo_id, tipo, id)
);
CREATE INDEX IF NOT EXISTS linhas_rev ON linhas(grupo_id, rev);
