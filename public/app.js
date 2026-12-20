// lily.mark — marcador de episódio e minuto pra séries e filmes.
//
// Onde fica cada coisa:
//  - Séries e filmes que você vê sozinho: só no celular (localStorage).
//  - O streaming onde você assiste (inclusive o "Outro"): só no celular, sempre.
//  - Séries e filmes divididos com um grupo: no servidor, dentro do grupo, com
//    o progresso de cada pessoa. Funciona igual ao lily.cesta: tudo vale na hora
//    no celular, vai numa fila e é enviado quando tem internet.

const CHAVE = "lily.mark";
const CHAVE_CACHE = "lily.mark.tmdb";
const INTERVALO = 5000;
const INTERVALO_MAX = 30000;
const IMG = "https://image.tmdb.org/t/p/";

export const SERVICOS = [
  { id: "netflix", nome: "Netflix", cor: "#E50914" },
  { id: "prime", nome: "Prime Video", cor: "#1A98FF" },
  { id: "hbo", nome: "HBO Max", cor: "#7B2CF5" },
  { id: "disney", nome: "Disney+", cor: "#1F80E0" },
  { id: "globoplay", nome: "Globoplay", cor: "#FB4F14" },
  { id: "apple", nome: "Apple TV+", cor: "#A2AAAD" },
  { id: "paramount", nome: "Paramount+", cor: "#0064FF" },
  { id: "crunchyroll", nome: "Crunchyroll", cor: "#F47521" },
  { id: "youtube", nome: "YouTube", cor: "#FF0033" },
  { id: "outro", nome: "Outro", cor: "#8E8696" },
];
const servico = Object.fromEntries(SERVICOS.map((s) => [s.id, s]));

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const novoId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- estado

function vazio() {
  return { tema: "sistema", estilo: "cinema", nome: "", titulos: {}, progresso: {}, onde: {}, grupos: {} };
}
let E = carregar();
function carregar() {
  try { return { ...vazio(), ...JSON.parse(localStorage.getItem(CHAVE)) }; } catch { return vazio(); }
}
function salvar() {
  localStorage.setItem(CHAVE, JSON.stringify(E));
}

let CACHE = (() => { try { return JSON.parse(localStorage.getItem(CHAVE_CACHE)) || {}; } catch { return {}; } })();
function salvarCache() {
  try { localStorage.setItem(CHAVE_CACHE, JSON.stringify(CACHE)); }
  catch { CACHE = {}; localStorage.removeItem(CHAVE_CACHE); }
}

// ---------------------------------------------------------------- tempo

// "3210" vira 32:10, "11230" vira 1:12:30 (como no micro-ondas)
function digitosParaSegundos(d) {
  const n = d.padStart(6, "0").slice(-6);
  const h = +n.slice(0, 2), m = +n.slice(2, 4), s = +n.slice(4, 6);
  return h * 3600 + m * 60 + s;
}
function segundosParaDigitos(seg) {
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  return String(h * 10000 + m * 100 + s).replace(/^0+/, "");
}
function relogio(seg) {
  seg = Math.max(0, Math.round(seg || 0));
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
function haQuanto(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 2) return "agora há pouco";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "ontem";
  if (d < 30) return `há ${d} dias`;
  const meses = Math.round(d / 30);
  return meses === 1 ? "há 1 mês" : `há ${meses} meses`;
}
const dataCurta = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

// ---------------------------------------------------------------- títulos

// Junta os títulos pessoais e os dos grupos numa lista só
function todosTitulos() {
  const lista = [];
  for (const t of Object.values(E.titulos)) if (!t.apagado) lista.push({ ...t, grupo: null });
  for (const [gid, g] of Object.entries(E.grupos)) {
    for (const l of Object.values(g.linhas)) {
      if (l.tipo === "titulo" && !l.apagado) lista.push({ id: l.id, ...l.dados, grupo: gid });
    }
  }
  return lista;
}
const acharTitulo = (id) => todosTitulos().find((t) => t.id === id) || null;

function progressoDe(t, membroId) {
  if (!t.grupo) return E.progresso[t.id] || { t: 1, e: 1, s: 0, quando: t.criado };
  const g = E.grupos[t.grupo];
  const quem = membroId || g.conta.membroId;
  const l = g.linhas[`progresso:${t.id}:${quem}`];
  return l && !l.apagado ? l.dados : null;
}

function mudarProgresso(t, novo) {
  const p = { ...novo, quando: Date.now() };
  if (!t.grupo) {
    E.progresso[t.id] = p;
  } else {
    const g = E.grupos[t.grupo];
    mudarLinha(g, "progresso", `${t.id}:${g.conta.membroId}`, p);
  }
}

function salvarTitulo(t, dados, apagado = false) {
  if (!t.grupo) {
    E.titulos[t.id] = { ...E.titulos[t.id], ...dados, id: t.id, apagado };
  } else {
    const g = E.grupos[t.grupo];
    const l = g.linhas[`titulo:${t.id}`];
    mudarLinha(g, "titulo", t.id, { ...(l?.dados || {}), ...dados }, apagado);
  }
}

// Posição contada em episódios corridos (T2 E3 com T1 de 10 eps = 13)
function indiceEp(t, p) {
  if (!p) return 0;
  let n = 0;
  for (const temp of t.temporadas || []) if (temp.n < p.t) n += temp.eps;
  if (!(t.temporadas || []).length) n = (p.t - 1) * 100;
  return n + p.e;
}
function comparar(t, a, b) {
  if (t.tipo === "filme") return (a?.s || 0) - (b?.s || 0);
  return (indiceEp(t, a) - indiceEp(t, b)) || ((a?.s || 0) - (b?.s || 0));
}
const epsDaTemporada = (t, n) => (t.temporadas || []).find((x) => x.n === n)?.eps;

function rotuloPosicao(t, p) {
  if (!p) return "não começou";
  if (t.tipo === "filme") return p.s ? relogio(p.s) : "do começo";
  return `T${p.t} E${p.e}${p.s ? ` · ${relogio(p.s)}` : ""}`;
}

function nomeEpisodio(t, p) {
  if (t.tipo !== "serie" || !t.tmdb || !p) return null;
  const temp = CACHE[`serie/${t.tmdb}/temporada/${p.t}`];
  return temp?.dados?.eps?.find((e) => e.n === p.e) || null;
}

function maisUmEpisodio(t) {
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  const total = epsDaTemporada(t, p.t);
  let novo;
  if (!total || p.e < total) novo = { t: p.t, e: p.e + 1, s: 0 };
  else if ((t.temporadas || []).some((x) => x.n === p.t + 1)) novo = { t: p.t + 1, e: 1, s: 0 };
  else {
    avisar(`Esse era o último episódio de ${t.nome}.`, "Marcar como terminada", () => terminar(t, true));
    return;
  }
  mudarProgresso(t, { ...novo, terminado: false });
  confirmar();
  animarFita(t.id);
  buscarTemporada(t, novo.t);
}

function terminar(t, sim) {
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  mudarProgresso(t, { ...p, terminado: sim });
  if (sim && t.tmdb && t.tipo === "serie") salvarTitulo(t, { ultimoVisto: ultimoEpisodioConhecido(t) });
  confirmar();
  avisar(sim ? `${t.nome} foi pra Terminados.` : `${t.nome} voltou pra Assistindo.`);
}
function ultimoEpisodioConhecido(t) {
  const temps = t.temporadas || [];
  const ult = temps[temps.length - 1];
  return ult ? { t: ult.n, e: ult.eps } : null;
}

// ---------------------------------------------------------------- TMDB

class SemAcesso extends Error {}
let semTmdb = false;

async function api(caminho, corpo, metodo = "POST", token) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await fetch(`/api/${caminho}`, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401) throw new SemAcesso(dados.erro || "Sem acesso.");
  if (!r.ok) { const e = new Error(dados.erro || `Erro ${r.status}`); e.status = r.status; throw e; }
  return dados;
}

async function tmdb(caminho, validadeMs = 6 * 3600e3) {
  const c = CACHE[caminho];
  if (c && Date.now() - c.quando < validadeMs) return c.dados;
  try {
    const r = await fetch(`/api/tmdb/${caminho}`);
    if (r.status === 503) { semTmdb = true; throw new Error("sem-tmdb"); }
    if (!r.ok) throw new Error(`tmdb ${r.status}`);
    const dados = await r.json();
    if (!caminho.startsWith("busca")) { CACHE[caminho] = { quando: Date.now(), dados }; salvarCache(); }
    return dados;
  } catch (e) {
    if (c) return c.dados; // sem internet: usa o que tinha guardado
    throw e;
  }
}

async function buscarTemporada(t, n) {
  if (!t.tmdb || t.tipo !== "serie") return;
  try { await tmdb(`serie/${t.tmdb}/temporada/${n}`); desenhar(); } catch { /* sem nome de episódio, tudo bem */ }
}

// Confere, de vez em quando, se saiu episódio novo das séries que você acompanha
async function conferirNovidades() {
  for (const t of todosTitulos()) {
    if (t.tipo !== "serie" || !t.tmdb) continue;
    try {
      const s = await tmdb(`serie/${t.tmdb}`, 12 * 3600e3);
      const antes = JSON.stringify(t.temporadas || []);
      const depois = JSON.stringify(s.temporadas);
      const mud = {};
      if (antes !== depois) mud.temporadas = s.temporadas;
      if ((t.proximo?.data || null) !== (s.proximo?.data || null)) mud.proximo = s.proximo;
      if (Object.keys(mud).length) salvarTitulo(t, mud);
    } catch { break; }
  }
  salvar();
  desenhar();
}

function novidade(t) {
  const p = progressoDe(t);
  if (t.tipo !== "serie" || !p?.terminado || !t.ultimoVisto) return null;
  const ult = ultimoEpisodioConhecido(t);
  if (ult && (ult.t > t.ultimoVisto.t || (ult.t === t.ultimoVisto.t && ult.e > t.ultimoVisto.e))) return ult;
  return null;
}

// ---------------------------------------------------------------- grupos e sincronização

function mudarLinha(g, tipo, id, dados, apagado = false) {
  const chave = `${tipo}:${id}`;
  const antes = g.linhas[chave];
  const atualizado = Math.max(Date.now(), (antes?.atualizado ?? 0) + 1);
  g.linhas[chave] = { tipo, id, dados, atualizado, apagado };
  if (!g.pendentes.includes(chave)) g.pendentes.push(chave);
}

function confirmar() {
  salvar();
  desenhar();
  if (Object.keys(E.grupos).length) agendarSync(250);
}

let timerSync = 0;
let espera = INTERVALO;
let sincronizando = false;

function agendarSync(ms = espera) {
  clearTimeout(timerSync);
  if (!Object.keys(E.grupos).length) return;
  timerSync = setTimeout(sincronizar, ms);
}

async function sincronizar() {
  if (sincronizando) return agendarSync(500);
  sincronizando = true;
  let falhou = false;
  let mudou = false;
  for (const [gid, g] of Object.entries(E.grupos)) {
    const enviadas = g.pendentes.map((c) => g.linhas[c]).filter(Boolean).map((l) => ({ ...l }));
    try {
      const r = await api("sync", { desde: g.cursor || 0, mudancas: enviadas }, "POST", g.conta.token);
      for (const l of enviadas) {
        const c = `${l.tipo}:${l.id}`;
        if (g.linhas[c]?.atualizado === l.atualizado) g.pendentes = g.pendentes.filter((p) => p !== c);
      }
      for (const l of r.linhas) {
        const c = `${l.tipo}:${l.id}`;
        const local = g.linhas[c];
        if (local && local.atualizado >= l.atualizado) continue;
        g.linhas[c] = l;
        mudou = true;
      }
      const info = JSON.stringify([r.nomeGrupo, r.convite, r.membros]);
      if (info !== JSON.stringify([g.nomeGrupo, g.convite, g.membros])) mudou = true;
      Object.assign(g, { cursor: r.cursor, nomeGrupo: r.nomeGrupo, convite: r.convite, membros: r.membros });
    } catch (e) {
      if (e instanceof SemAcesso) {
        const nome = g.nomeGrupo;
        delete E.grupos[gid];
        mudou = true;
        avisar(`Você não está mais no grupo "${nome}".`);
      } else {
        falhou = true;
      }
    }
  }
  salvar();
  if (mudou) { desenhar(); atualizarFolhasAbertas(); }
  espera = falhou ? Math.min(espera * 2, INTERVALO_MAX) : INTERVALO;
  sincronizando = false;
  if (document.visibilityState === "visible") agendarSync();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { espera = INTERVALO; agendarSync(0); }
});
addEventListener("online", () => { espera = INTERVALO; agendarSync(0); });

const linkConvite = (gid) => `${location.origin}/#entrar=${gid}.${E.grupos[gid].convite}`;
const membrosOutros = (g) => (g.membros || []).filter((m) => m.id !== g.conta.membroId);

// Compara você com o resto do grupo naquele título
function situacaoJunto(t) {
  if (!t.grupo) return null;
  const g = E.grupos[t.grupo];
  const eu = progressoDe(t);
  const outros = membrosOutros(g).map((m) => ({ ...m, p: progressoDe(t, m.id) }));
  if (!outros.length) return { outros, texto: "Esperando alguém entrar no grupo", tom: "neutro" };
  const naFrente = outros.filter((o) => o.p && comparar(t, o.p, eu) > 0);
  const atras = outros.filter((o) => !o.p || comparar(t, o.p, eu) < 0);
  const unidade = t.tipo === "filme" ? null : (o) => Math.abs(indiceEp(t, eu) - indiceEp(t, o.p || { t: 1, e: 1 }));
  const nomes = (l) => l.map((o) => o.nome).join(" e ");
  if (atras.length && !naFrente.length) {
    const d = unidade ? unidade(atras[0]) : 0;
    return { outros, tom: "alerta", texto: d > 0 ? `Você está ${d === 1 ? "1 episódio" : `${d} episódios`} na frente. Não assiste sem ${nomes(atras)}!` : `Você está na frente. Não assiste sem ${nomes(atras)}!` };
  }
  if (naFrente.length && !atras.length) {
    return { outros, tom: "alerta", texto: `${nomes(naFrente)} ${naFrente.length > 1 ? "estão" : "está"} na sua frente.` };
  }
  if (naFrente.length) return { outros, tom: "alerta", texto: `${nomes(naFrente)} na frente, ${nomes(atras)} atrás.` };
  return { outros, tom: "ok", texto: "Vocês estão no mesmo ponto." };
}

// ---------------------------------------------------------------- desenho

let aba = "assistindo";
const iniciais = (nome) => (nome || "?").trim().charAt(0).toUpperCase();
const corPessoa = (i) => ["#F2C14E", "#7FD1B9", "#F28F8F", "#9DB4FF", "#E6A5F2"][i % 5];

function capa(t, tam = "w342") {
  if (t.poster) return `<img src="${IMG}${tam}${esc(t.poster)}" alt="" loading="lazy" decoding="async">`;
  let h = 0;
  for (const c of t.nome) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<span class="capa-texto" style="--h:${h}">${esc(t.nome)}</span>`;
}

function fita(t, p) {
  if (t.tipo === "filme") {
    const total = t.duracao ? `<small>de ${relogio(t.duracao * 60)}</small>` : "";
    return `<span class="fita fita-filme" data-fita="${esc(t.id)}"><b>${p?.s ? relogio(p.s) : "0:00"}</b>${total}</span>`;
  }
  const pp = p || { t: 1, e: 1, s: 0 };
  return `<span class="fita" data-fita="${esc(t.id)}"><small>T${pp.t}</small><b>E${pp.e}</b>${pp.s ? `<small>${relogio(pp.s)}</small>` : ""}</span>`;
}

function cartao(t) {
  const p = progressoDe(t);
  const ep = nomeEpisodio(t, p);
  const onde = E.onde[t.id];
  const sv = onde && servico[onde.servico];
  const junto = situacaoJunto(t);
  const nov = novidade(t);
  const ultimo = p?.quando || t.criado;
  let linha2 = "";
  if (t.tipo === "serie" && ep?.nome) linha2 = `E${p.e} · ${esc(ep.nome)}`;
  else if (t.tipo === "filme") linha2 = t.ano ? `Filme · ${t.ano}` : "Filme";
  else linha2 = t.ano ? `Série · ${t.ano}` : "Série";

  const pessoas = junto ? `<div class="pessoas">${junto.outros.map((o, i) =>
      `<span class="pessoa" style="--cor:${corPessoa(i)}" title="${esc(o.nome)}: ${esc(rotuloPosicao(t, o.p))}"><i>${esc(iniciais(o.nome))}</i>${esc(rotuloPosicao(t, o.p))}</span>`).join("")}</div>
      <p class="junto junto-${junto.tom}">${esc(junto.texto)}</p>` : "";

  const acoes = t.tipo === "serie"
    ? `<button class="acao" data-acao="mais1" aria-label="Mais um episódio de ${esc(t.nome)}">+1 ep</button>
       <button class="acao" data-acao="minuto" aria-label="Marcar o minuto em ${esc(t.nome)}">Minuto</button>`
    : `<button class="acao acao-larga" data-acao="minuto" aria-label="Marcar o minuto em ${esc(t.nome)}">Marcar minuto</button>`;

  return `<article class="cartao" data-id="${esc(t.id)}">
    <button class="cartao-capa" data-acao="abrir" aria-label="Abrir ${esc(t.nome)}">
      ${capa(t)}${p?.terminado ? "" : fita(t, p)}
      ${nov ? `<span class="selo">Episódio novo</span>` : ""}
    </button>
    <div class="cartao-texto">
      <h2>${esc(t.nome)}</h2>
      <p class="cartao-ep">${linha2}</p>
      <p class="cartao-meta">${sv ? `<span class="servico-ponto" style="--cor:${sv.cor}"></span>${esc(onde.servico === "outro" ? (onde.nome || "Outro") : sv.nome)} · ` : ""}${haQuanto(ultimo)}${t.grupo ? ` · <span class="grupo-nome">${esc(E.grupos[t.grupo]?.nomeGrupo || "")}</span>` : ""}</p>
      ${pessoas}
    </div>
    ${p?.terminado ? "" : `<div class="cartao-acoes">${acoes}</div>`}
  </article>`;
}

function desenhar() {
  aplicarTema();
  const todos = todosTitulos();
  const terminado = (t) => !!progressoDe(t)?.terminado;
  const lista = todos
    .filter((t) => (aba === "terminados" ? terminado(t) : !terminado(t)))
    .sort((a, b) => ((progressoDe(b)?.quando || b.criado || 0) - (progressoDe(a)?.quando || a.criado || 0)));
  const est = $("#estante");
  if (!lista.length) {
    est.innerHTML = aba === "terminados"
      ? `<div class="vazio"><h2>Nada terminado ainda.</h2><p>Quando acabar uma série ou um filme, ele vem pra cá. Se sair episódio novo, o app avisa.</p></div>`
      : `<div class="vazio"><h2>Onde você parou?</h2><p>Adicione a série ou o filme que está vendo. Depois é só tocar em <b>+1 ep</b> ou marcar o minuto, em 3 segundos.</p><button class="botao botao-cheio" data-acao="adicionar">Adicionar o primeiro</button></div>`;
  } else {
    est.innerHTML = lista.map(cartao).join("");
  }
  document.querySelectorAll(".abas [role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.aba === aba)));
  const novas = todos.filter((t) => novidade(t)).length;
  $("#aba-terminados").innerHTML = `Terminados${novas ? ` <span class="contador">${novas}</span>` : ""}`;
}

function animarFita(id) {
  if (calmo()) return;
  const f = document.querySelector(`[data-fita="${CSS.escape(id)}"]`);
  f?.classList.add("mexeu");
}

// Bilheteria só existe clara; Locadora e Madrugada só escuras. O Cinema segue a escolha.
const MODO_FIXO = { bilheteria: "claro", locadora: "escuro", madrugada: "escuro" };
const ESTILOS = ["cinema", "locadora", "bilheteria", "madrugada"];

function aplicarTema() {
  const estilo = ESTILOS.includes(E.estilo) ? E.estilo : "cinema";
  let t = MODO_FIXO[estilo] || E.tema;
  if (t === "sistema") t = matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "escuro";
  document.documentElement.dataset.estilo = estilo;
  document.documentElement.dataset.modo = t;
  $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--fundo").trim();
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", aplicarTema);

// ---------------------------------------------------------------- aviso

let timerAviso = 0;
let acaoAviso = null;
function avisar(texto, rotulo, acao) {
  $("#aviso-texto").textContent = texto;
  acaoAviso = acao || null;
  $("#aviso-acao").hidden = !acao;
  $("#aviso-acao").textContent = rotulo || "";
  $("#aviso").hidden = false;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => ($("#aviso").hidden = true), acao ? 6000 : 2800);
}
$("#aviso-acao").addEventListener("click", () => {
  $("#aviso").hidden = true;
  const a = acaoAviso;
  acaoAviso = null;
  a?.();
});

// ---------------------------------------------------------------- estante

$("#estante").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-acao]");
  if (!b) return;
  const acao = b.dataset.acao;
  if (acao === "adicionar") return abrirAdicionar();
  const t = acharTitulo(b.closest(".cartao")?.dataset.id);
  if (!t) return;
  if (acao === "mais1") maisUmEpisodio(t);
  else if (acao === "minuto") abrirMinuto(t);
  else if (acao === "abrir") abrirTitulo(t);
});
document.querySelectorAll(".abas [role=tab]").forEach((b) => b.addEventListener("click", () => { aba = b.dataset.aba; desenhar(); }));
$("#btn-adicionar").addEventListener("click", () => abrirAdicionar());

// ---------------------------------------------------------------- adicionar

let timerBusca = 0;
let buscaAtual = 0;
function abrirAdicionar() {
  $("#busca").value = "";
  $("#resultados").innerHTML = "";
  $("#busca-status").textContent = "";
  $("#form-manual").hidden = true;
  $("#form-manual").nome.value = "";
  $("#dlg-adicionar").showModal();
  if (semTmdb) mostrarManual("A busca de capas ainda não está ligada. Adicione só com o nome.");
}
function mostrarManual(msg) {
  $("#form-manual").hidden = false;
  if (msg) $("#busca-status").textContent = msg;
  if ($("#busca").value) $("#form-manual").nome.value = $("#busca").value;
}
$("#busca").addEventListener("input", () => {
  clearTimeout(timerBusca);
  timerBusca = setTimeout(buscar, 350);
});
$("#form-busca").addEventListener("submit", (ev) => { ev.preventDefault(); clearTimeout(timerBusca); buscar(); });

async function buscar() {
  const q = $("#busca").value.trim();
  const minha = ++buscaAtual;
  if (q.length < 2) { $("#resultados").innerHTML = ""; $("#busca-status").textContent = ""; return; }
  $("#busca-status").textContent = "Procurando…";
  try {
    const r = await tmdb(`busca?q=${encodeURIComponent(q)}`);
    if (minha !== buscaAtual) return;
    $("#resultados").innerHTML = r.resultados.map((x, i) => `<li><button class="resultado" data-i="${i}">
        <span class="resultado-capa">${x.poster ? `<img src="${IMG}w92${esc(x.poster)}" alt="" loading="lazy">` : ""}</span>
        <span><b>${esc(x.nome)}</b><small>${x.tipo === "serie" ? "Série" : "Filme"}${x.ano ? ` · ${x.ano}` : ""}${x.original && x.original !== x.nome ? ` · ${esc(x.original)}` : ""}</small></span>
      </button></li>`).join("");
    $("#resultados").dataset.dados = JSON.stringify(r.resultados);
    $("#busca-status").textContent = r.resultados.length ? "" : "Não achei nada com esse nome.";
    mostrarManual();
  } catch (e) {
    if (minha !== buscaAtual) return;
    $("#resultados").innerHTML = "";
    mostrarManual(e.message === "sem-tmdb" ? "A busca de capas ainda não está ligada. Adicione só com o nome."
      : navigator.onLine === false || e instanceof TypeError ? "Sem internet pra buscar a capa. Dá pra adicionar só com o nome."
      : "A busca de capas não respondeu agora. Dá pra adicionar só com o nome.");
  }
}

$("#resultados").addEventListener("click", async (ev) => {
  const b = ev.target.closest(".resultado");
  if (!b) return;
  const x = JSON.parse($("#resultados").dataset.dados)[+b.dataset.i];
  const ja = todosTitulos().find((t) => t.tmdb === x.tmdb && t.tipo === x.tipo);
  if (ja) { $("#dlg-adicionar").close(); avisar(`${ja.nome} já está aqui.`); return; }
  b.disabled = true;
  let det = {};
  try { det = await tmdb(`${x.tipo}/${x.tmdb}`); } catch { /* fica só com o que veio da busca */ }
  const t = {
    id: novoId(), tmdb: x.tmdb, tipo: x.tipo, nome: x.nome, ano: x.ano, poster: x.poster,
    temporadas: det.temporadas || null, duracao: det.duracao || null, proximo: det.proximo || null, criado: Date.now(),
  };
  criarTitulo(t);
});

$("#form-manual").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.target;
  let nome = f.nome.value.trim();
  if (!nome) return;
  nome = nome.charAt(0).toUpperCase() + nome.slice(1);
  criarTitulo({ id: novoId(), tmdb: null, tipo: f.tipo.value, nome, ano: null, poster: null, temporadas: null, duracao: null, criado: Date.now() });
});

function criarTitulo(t) {
  E.titulos[t.id] = t;
  E.progresso[t.id] = { t: 1, e: 1, s: 0, quando: Date.now() };
  aba = "assistindo";
  salvar();
  desenhar();
  $("#dlg-adicionar").close();
  buscarTemporada(t, 1);
  abrirOnde(t, true);
}

// ---------------------------------------------------------------- onde assiste

let ondeDe = null;
function abrirOnde(t, primeiraVez = false) {
  ondeDe = t.id;
  const atual = E.onde[t.id];
  $("#onde-titulo").textContent = `Onde você assiste ${t.nome}?`;
  $("#servicos").innerHTML = SERVICOS.map((s) => `<label class="servico" style="--cor:${s.cor}">
      <input type="radio" name="servico" value="${s.id}" ${atual?.servico === s.id ? "checked" : ""}><span>${s.nome}</span></label>`).join("");
  $("#form-onde").outro.value = atual?.servico === "outro" ? atual.nome || "" : "";
  $("#campo-outro").hidden = atual?.servico !== "outro";
  $("#form-onde").querySelector('[value="pular"]').textContent = primeiraVez ? "Pular" : "Cancelar";
  $("#dlg-onde").showModal();
}
$("#servicos").addEventListener("change", () => {
  const outro = $("#form-onde").servico.value === "outro";
  $("#campo-outro").hidden = !outro;
  if (outro) $("#form-onde").outro.focus();
});
$("#dlg-onde").addEventListener("close", () => {
  const d = $("#dlg-onde");
  if (d.returnValue === "guardar" && ondeDe) {
    const f = $("#form-onde");
    const s = f.servico.value;
    if (s) E.onde[ondeDe] = s === "outro" ? { servico: "outro", nome: f.outro.value.trim().slice(0, 40) } : { servico: s };
    salvar();
    desenhar();
    if ($("#dlg-titulo").open) desenharTitulo();
  }
  d.returnValue = "";
});

// ---------------------------------------------------------------- minuto

let minutoDe = null;
let digitos = "";
function abrirMinuto(t) {
  minutoDe = t.id;
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  digitos = p.s ? segundosParaDigitos(p.s) : "";
  const onde = t.tipo === "serie" ? ` no T${p.t} E${p.e}` : "";
  $("#minuto-titulo").textContent = `Em que minuto parou${onde}?`;
  mostrarVisor(t);
  $("#dlg-minuto").showModal();
}
function mostrarVisor(t = acharTitulo(minutoDe)) {
  const seg = digitosParaSegundos(digitos);
  $("#minuto-visor").textContent = relogio(seg);
  const dur = t?.tipo === "filme" ? t.duracao : nomeEpisodio(t, progressoDe(t))?.duracao;
  $("#minuto-dica").textContent = dur ? `de ${relogio(dur * 60)}. Digite só os números: 3210 vira 32:10.` : "Digite só os números: 3210 vira 32:10.";
}
$("#teclado").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-tecla]");
  if (!b) return;
  const k = b.dataset.tecla;
  if (k === "apagar") digitos = digitos.slice(0, -1);
  else if (k === "zerar") digitos = "";
  else if (digitos.length < 6 && !(digitos === "" && k === "0")) digitos += k;
  mostrarVisor();
});
$("#dlg-minuto").addEventListener("keydown", (ev) => {
  if (/^\d$/.test(ev.key)) { $(`[data-tecla="${ev.key}"]`).click(); ev.preventDefault(); }
  else if (ev.key === "Backspace") { $('[data-tecla="apagar"]').click(); ev.preventDefault(); }
  else if (ev.key === "Enter") { $("#minuto-guardar").click(); ev.preventDefault(); }
});
$("#minuto-cancelar").addEventListener("click", () => $("#dlg-minuto").close());
$("#minuto-guardar").addEventListener("click", () => {
  const t = acharTitulo(minutoDe);
  $("#dlg-minuto").close();
  if (!t) return;
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  mudarProgresso(t, { ...p, s: digitosParaSegundos(digitos), terminado: false });
  confirmar();
  animarFita(t.id);
  if ($("#dlg-titulo").open) desenharTitulo();
});

// ---------------------------------------------------------------- detalhes

let tituloAberto = null;
function abrirTitulo(t) {
  tituloAberto = t.id;
  desenharTitulo();
  $("#dlg-titulo").showModal();
  if (t.tipo === "serie") buscarTemporada(t, (progressoDe(t) || { t: 1 }).t).then(() => $("#dlg-titulo").open && desenharTitulo());
}

function desenharTitulo() {
  const t = acharTitulo(tituloAberto);
  const corpo = $("#titulo-corpo");
  if (!t) { $("#dlg-titulo").close(); return; }
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  const onde = E.onde[t.id];
  const sv = onde && servico[onde.servico];
  const ep = nomeEpisodio(t, p);
  const total = epsDaTemporada(t, p.t);
  const junto = situacaoJunto(t);
  const temporadas = t.temporadas?.length ? t.temporadas : [{ n: p.t, eps: null }];

  const marcarSerie = t.tipo === "serie" ? `
    <div class="bloco">
      <h3>Temporada</h3>
      <div class="chips" role="radiogroup" aria-label="Temporada">${temporadas.map((x) =>
        `<button class="chip" role="radio" aria-checked="${x.n === p.t}" data-temporada="${x.n}">T${x.n}</button>`).join("")}
        ${t.temporadas?.length ? "" : `<button class="chip" data-temporada="${p.t + 1}">+</button>`}</div>
      <h3>Episódio</h3>
      <div class="passo">
        <button class="passo-botao" data-ep="-1" aria-label="Episódio anterior" ${p.e <= 1 ? "disabled" : ""}>−</button>
        <div class="passo-valor"><b>E${p.e}</b>${total ? `<small>de ${total}</small>` : ""}</div>
        <button class="passo-botao" data-ep="1" aria-label="Próximo episódio" ${total && p.e >= total ? "disabled" : ""}>+</button>
      </div>
      ${ep?.nome ? `<p class="ep-nome">${esc(ep.nome)}${ep.duracao ? ` · ${ep.duracao} min` : ""}</p>` : ""}
    </div>` : "";

  corpo.innerHTML = `
    <div class="det-topo">
      <div class="det-capa">${capa(t, "w342")}</div>
      <div>
        <h2>${esc(t.nome)}</h2>
        <p class="folha-nota">${t.tipo === "serie" ? "Série" : "Filme"}${t.ano ? ` · ${t.ano}` : ""}${t.tipo === "filme" && t.duracao ? ` · ${relogio(t.duracao * 60)}` : ""}</p>
        ${t.proximo?.data ? `<p class="det-proximo">Próximo episódio: T${t.proximo.t} E${t.proximo.e} em ${dataCurta(t.proximo.data)}</p>` : ""}
      </div>
    </div>
    ${marcarSerie}
    <div class="bloco">
      <h3>Minuto</h3>
      <button class="linha-botao" data-det="minuto"><b>${p.s ? relogio(p.s) : "Do começo"}</b><span>Mudar</span></button>
      <h3>Onde você assiste</h3>
      <button class="linha-botao" data-det="onde">${sv ? `<b><span class="servico-ponto" style="--cor:${sv.cor}"></span>${esc(onde.servico === "outro" ? (onde.nome || "Outro") : sv.nome)}</b>` : "<b>Escolher</b>"}<span>${onde?.servico === "outro" ? "Só neste celular" : "Mudar"}</span></button>
    </div>
    <div class="bloco">
      <h3>Assistir junto</h3>
      ${t.grupo ? `<p class="folha-nota">Dividido com <b>${esc(E.grupos[t.grupo].nomeGrupo)}</b>.</p>
        ${junto ? `<ul class="placar">${[{ nome: "Você", p }, ...junto.outros].map((o, i) => `<li><span class="pessoa" style="--cor:${i ? corPessoa(i - 1) : "var(--fita)"}"><i>${esc(iniciais(o.nome))}</i>${esc(o.nome)}</span><b>${esc(rotuloPosicao(t, o.p))}</b></li>`).join("")}</ul>
        <p class="junto junto-${junto.tom}">${esc(junto.texto)}</p>` : ""}
        <button class="linha-botao" data-det="convite"><b>Chamar mais gente</b><span>Link ou QR</span></button>`
      : `<p class="folha-nota">Divida com quem assiste com você e vejam onde cada um parou.</p>
        <button class="botao botao-borda" data-det="junto">Assistir junto</button>`}
    </div>
    <div class="folha-acoes det-acoes">
      <button class="botao botao-perigo" data-det="apagar">${t.grupo ? "Tirar do grupo" : "Tirar da lista"}</button>
      <button class="botao botao-borda" data-det="terminar">${p.terminado ? "Voltar pra Assistindo" : "Terminei"}</button>
    </div>
    <form method="dialog" class="folha-fechar"><button class="botao botao-texto">Fechar</button></form>`;
}

$("#titulo-corpo").addEventListener("click", (ev) => {
  const t = acharTitulo(tituloAberto);
  if (!t) return;
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.dataset.temporada) {
    const n = +b.dataset.temporada;
    mudarProgresso(t, { ...p, t: n, e: n === p.t ? p.e : 1, s: n === p.t ? p.s : 0, terminado: false });
    confirmar(); buscarTemporada(t, n); desenharTitulo();
  } else if (b.dataset.ep) {
    const e = Math.max(1, p.e + +b.dataset.ep);
    mudarProgresso(t, { ...p, e, s: 0, terminado: false });
    confirmar(); desenharTitulo();
  } else if (b.dataset.det === "minuto") abrirMinuto(t);
  else if (b.dataset.det === "onde") abrirOnde(t);
  else if (b.dataset.det === "junto") abrirJunto(t);
  else if (b.dataset.det === "convite") abrirConvite(t.grupo);
  else if (b.dataset.det === "terminar") { terminar(t, !p.terminado); $("#dlg-titulo").close(); }
  else if (b.dataset.det === "apagar") {
    const msg = t.grupo ? `Tirar ${t.nome} do grupo? Some pra todo mundo de "${E.grupos[t.grupo].nomeGrupo}".` : `Tirar ${t.nome} da sua lista?`;
    if (!confirm(msg)) return;
    salvarTitulo(t, {}, true);
    if (!t.grupo) { delete E.progresso[t.id]; }
    delete E.onde[t.id];
    $("#dlg-titulo").close();
    confirmar();
    avisar(`${t.nome} saiu da lista.`);
  }
});

// ---------------------------------------------------------------- assistir junto

let juntoDe = null;
function abrirJunto(t) {
  juntoDe = t.id;
  const grupos = Object.entries(E.grupos);
  $("#junto-corpo").innerHTML = `
    <h2>Assistir ${esc(t.nome)} junto</h2>
    ${grupos.length ? `<p class="folha-nota">Dividir com um grupo que você já tem:</p>
      <ul class="grupos-escolha">${grupos.map(([gid, g]) => `<li><button class="linha-botao" data-grupo="${esc(gid)}"><b>${esc(g.nomeGrupo)}</b><span>${esc((g.membros || []).map((m) => m.nome).join(", "))}</span></button></li>`).join("")}</ul>
      <h3>Ou crie um grupo novo</h3>` : `<p class="folha-nota">Crie um grupo e mande o link pra quem assiste com você. Ninguém precisa criar conta.</p>`}
    <form id="form-grupo" class="form-grupo">
      <label class="campo">Seu nome<input name="nome" maxlength="40" required autocomplete="given-name" value="${esc(E.nome)}" placeholder="Como te chamam"></label>
      <label class="campo">Nome do grupo<input name="nomeGrupo" maxlength="40" placeholder="Ex.: Eu e a Ana"></label>
      <p class="erro" id="grupo-erro" role="alert" hidden></p>
      <button class="botao botao-cheio" type="submit">Criar grupo e dividir</button>
    </form>
    <form method="dialog" class="folha-fechar"><button class="botao botao-texto">Fechar</button></form>`;
  $("#dlg-junto").showModal();
}

// Leva um título pessoal pra dentro de um grupo (com o seu progresso)
function dividir(t, gid) {
  const g = E.grupos[gid];
  const p = progressoDe(t) || { t: 1, e: 1, s: 0 };
  const { grupo, apagado, ...dados } = t;
  mudarLinha(g, "titulo", t.id, { ...dados, criadoPor: g.conta.membroId });
  mudarLinha(g, "progresso", `${t.id}:${g.conta.membroId}`, { ...p, quando: Date.now() });
  delete E.titulos[t.id];
  delete E.progresso[t.id];
  confirmar();
}

$("#junto-corpo").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-grupo]");
  if (!b) return;
  const t = acharTitulo(juntoDe);
  if (!t || t.grupo) return;
  dividir(t, b.dataset.grupo);
  $("#dlg-junto").close();
  if ($("#dlg-titulo").open) desenharTitulo();
  avisar(`${t.nome} agora é dividido com ${E.grupos[b.dataset.grupo].nomeGrupo}.`);
});

$("#junto-corpo").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const botao = f.querySelector("button[type=submit]");
  botao.disabled = true;
  $("#grupo-erro").hidden = true;
  try {
    const nome = f.nome.value.trim();
    const r = await api("grupos", { nome, nomeGrupo: f.nomeGrupo.value.trim() || `${nome} e companhia` });
    E.nome = nome;
    E.grupos[r.grupoId] = novoGrupo(r, nome);
    const t = acharTitulo(juntoDe);
    if (t && !t.grupo) dividir(t, r.grupoId);
    salvar();
    $("#dlg-junto").close();
    if ($("#dlg-titulo").open) desenharTitulo();
    abrirConvite(r.grupoId, true);
  } catch (e) {
    $("#grupo-erro").textContent = e instanceof TypeError ? "Precisa de internet pra criar o grupo." : e.message;
    $("#grupo-erro").hidden = false;
  } finally {
    botao.disabled = false;
  }
});

function novoGrupo(r, nome) {
  return { conta: { membroId: r.membroId, token: r.token, nome }, nomeGrupo: r.nomeGrupo, convite: r.convite, membros: [{ id: r.membroId, nome }], cursor: 0, linhas: {}, pendentes: [] };
}

let conviteDe = null;
function abrirConvite(gid, recemCriado = false) {
  conviteDe = gid;
  desenharConvite(recemCriado);
  if (!$("#dlg-junto").open) $("#dlg-junto").showModal();
  agendarSync(0);
}
function desenharConvite(recemCriado = false) {
  const g = E.grupos[conviteDe];
  if (!g) { $("#dlg-junto").close(); return; }
  let qr = "";
  if (window.qrcode && g.convite) {
    const q = qrcode(0, "M");
    q.addData(linkConvite(conviteDe));
    q.make();
    qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  $("#junto-corpo").innerHTML = `
    <h2>${recemCriado ? "Grupo criado! Agora chame quem assiste com você" : `Chamar pra ${esc(g.nomeGrupo)}`}</h2>
    <p class="folha-nota">Quem abrir este link ou ler o QR code entra no grupo, sem criar conta.</p>
    <div class="qr" role="img" aria-label="QR code do convite">${qr}</div>
    <div class="folha-acoes centro">
      <button class="botao botao-borda" type="button" data-conv="copiar">Copiar link</button>
      <button class="botao botao-cheio" type="button" data-conv="mandar">Mandar o link</button>
    </div>
    <h3>Quem está no grupo</h3>
    <ul class="membros">${(g.membros || []).map((m) => m.id === g.conta.membroId
      ? `<li><span>${esc(m.nome)} <small>(você)</small></span></li>`
      : `<li><span>${esc(m.nome)}</span><button class="botao botao-perigo pequeno" data-tirar="${esc(m.id)}" data-nome="${esc(m.nome)}">Tirar</button></li>`).join("")}</ul>
    <h3>Link vazou?</h3>
    <p class="folha-nota">Gere um link novo e o antigo para de funcionar. Quem já está no grupo continua.</p>
    <button class="botao botao-borda" type="button" data-conv="novo">Gerar link novo</button>
    <button class="botao botao-perigo" type="button" data-conv="sair">Sair deste grupo</button>
    <form method="dialog" class="folha-fechar"><button class="botao botao-texto">Fechar</button></form>`;
}

$("#junto-corpo").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-conv], [data-tirar]");
  if (!b || !conviteDe) return;
  const g = E.grupos[conviteDe];
  if (!g) return;
  const acao = b.dataset.conv;
  try {
    if (acao === "copiar") {
      try { await navigator.clipboard.writeText(linkConvite(conviteDe)); avisar("Link copiado."); }
      catch { prompt("Copie o link:", linkConvite(conviteDe)); }
    } else if (acao === "mandar") {
      const dados = { title: "lily.mark", text: `Bora assistir junto? Entra no meu grupo "${g.nomeGrupo}" no lily.mark:`, url: linkConvite(conviteDe) };
      if (navigator.share) { try { await navigator.share(dados); } catch { /* desistiu */ } }
      else { await navigator.clipboard.writeText(linkConvite(conviteDe)).catch(() => {}); avisar("Link copiado."); }
    } else if (acao === "novo") {
      if (!confirm("Gerar um link novo? O link e o QR code antigos param de funcionar.")) return;
      const r = await api("convite", null, "POST", g.conta.token);
      g.convite = r.convite; salvar(); desenharConvite();
      avisar("Link novo pronto. O antigo não funciona mais.");
    } else if (acao === "sair") {
      if (!confirm(`Sair de "${g.nomeGrupo}"? As séries do grupo somem deste celular.`)) return;
      try { await api(`membros/${encodeURIComponent(g.conta.membroId)}`, null, "DELETE", g.conta.token); } catch { /* sem internet: sai só daqui */ }
      delete E.grupos[conviteDe];
      confirmar();
      $("#dlg-junto").close();
      if ($("#dlg-titulo").open) $("#dlg-titulo").close();
      if ($("#dlg-menu").open) desenharMenu();
    } else if (b.dataset.tirar) {
      if (!confirm(`Tirar ${b.dataset.nome} do grupo? Pra voltar, a pessoa vai precisar de um link novo.`)) return;
      await api(`membros/${encodeURIComponent(b.dataset.tirar)}`, null, "DELETE", g.conta.token);
      g.membros = g.membros.filter((m) => m.id !== b.dataset.tirar);
      salvar(); desenharConvite(); desenhar();
      if (confirm(`${b.dataset.nome} saiu. Gerar um link novo também, pra essa pessoa não voltar pelo link antigo?`)) {
        const r = await api("convite", null, "POST", g.conta.token);
        g.convite = r.convite; salvar(); desenharConvite();
      }
    }
  } catch (e) {
    avisar(e instanceof TypeError ? "Precisa de internet pra isso." : e.message);
  }
});

function atualizarFolhasAbertas() {
  if ($("#dlg-titulo").open) desenharTitulo();
  if ($("#dlg-junto").open && conviteDe && $("#junto-corpo .qr")) desenharConvite();
  if ($("#dlg-menu").open) desenharMenu();
}

// ---------------------------------------------------------------- menu

function desenharMenu() {
  const grupos = Object.entries(E.grupos);
  $("#lista-grupos").innerHTML = grupos.length
    ? `<ul class="grupos-escolha">${grupos.map(([gid, g]) => {
        const n = Object.values(g.linhas).filter((l) => l.tipo === "titulo" && !l.apagado).length;
        return `<li><button class="linha-botao" data-abrir-grupo="${esc(gid)}"><b>${esc(g.nomeGrupo)}</b><span>${esc((g.membros || []).map((m) => m.nome).join(", "))} · ${n === 1 ? "1 título" : `${n} títulos`}</span></button></li>`;
      }).join("")}</ul>`
    : `<p class="folha-nota">Nenhum grupo ainda. Abra uma série e toque em <b>Assistir junto</b> pra dividir com alguém.</p>`;
  document.querySelectorAll('input[name="tema"]').forEach((r) => (r.checked = r.value === E.tema));
  document.querySelectorAll('input[name="estilo"]').forEach((r) => (r.checked = r.value === (E.estilo || "cinema")));
  mostrarCampoModo();
}
function mostrarCampoModo() {
  const fixo = MODO_FIXO[E.estilo];
  $("#campo-modo").hidden = !!fixo;
  $("#modo-nota").hidden = !fixo;
  $("#modo-nota").textContent = { bilheteria: "A Bilheteria é sempre clara, como papel de ingresso.",
    locadora: "A Locadora é sempre escura.", madrugada: "A Madrugada é sempre escura, pra não acender a tela na cara de ninguém." }[E.estilo] || "";
}
$("#btn-menu").addEventListener("click", () => { desenharMenu(); $("#dlg-menu").showModal(); });
$("#lista-grupos").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-abrir-grupo]");
  if (!b) return;
  $("#dlg-menu").close();
  abrirConvite(b.dataset.abrirGrupo);
});
document.querySelectorAll('input[name="tema"]').forEach((r) => r.addEventListener("change", () => {
  E.tema = r.value; salvar(); aplicarTema();
}));
document.querySelectorAll('input[name="estilo"]').forEach((r) => r.addEventListener("change", () => {
  E.estilo = r.value; salvar(); aplicarTema(); mostrarCampoModo();
}));

// fechar folhas tocando fora
document.querySelectorAll("dialog.folha").forEach((d) => d.addEventListener("click", (ev) => {
  if (ev.target === d) d.close();
}));

// ---------------------------------------------------------------- entrar pelo link

function convitePeloLink() {
  const m = /^#entrar=([\w-]+)\.([\w-]+)$/.exec(location.hash);
  return m ? { grupoId: m[1], convite: m[2] } : null;
}
function verConvite() {
  const c = convitePeloLink();
  if (!c) return;
  if (E.grupos[c.grupoId]) {
    history.replaceState(null, "", location.pathname);
    avisar(`Você já está no grupo "${E.grupos[c.grupoId].nomeGrupo}".`);
    return;
  }
  $("#form-entrar").nome.value = E.nome || "";
  $("#entrar-erro").hidden = true;
  $("#dlg-entrar").showModal();
}
$("#form-entrar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const c = convitePeloLink();
  const f = ev.target;
  const botao = f.querySelector("button[type=submit]");
  if (!c) return $("#dlg-entrar").close();
  botao.disabled = true;
  try {
    const nome = f.nome.value.trim();
    const r = await api("entrar", { nome, ...c });
    E.nome = nome;
    E.grupos[r.grupoId] = novoGrupo(r, nome);
    salvar();
    history.replaceState(null, "", location.pathname);
    $("#dlg-entrar").close();
    avisar(`Você entrou em "${r.nomeGrupo}".`);
    agendarSync(0);
  } catch (e) {
    $("#entrar-erro").textContent = e instanceof TypeError ? "Precisa de internet só agora, pra entrar no grupo." : e.message;
    $("#entrar-erro").hidden = false;
  } finally {
    botao.disabled = false;
  }
});
$("#entrar-cancelar").addEventListener("click", () => {
  history.replaceState(null, "", location.pathname);
  $("#dlg-entrar").close();
});
addEventListener("hashchange", verConvite);

// ---------------------------------------------------------------- início

// ---------------------------------------------------------------- apoio
// Depois de umas 15 aberturas, um aviso só, uma única vez, convidando a apoiar.
const APOIO = "https://lily-ecosystem.pages.dev/apoiar";
function talvezLembrarApoio() {
  try {
    if (localStorage.getItem("lily-apoio-lembrado")) return;
    const n = Number(localStorage.getItem("lily-aberturas") || 0) + 1;
    localStorage.setItem("lily-aberturas", String(n));
    if (n < 15) return;
    localStorage.setItem("lily-apoio-lembrado", "1");
    setTimeout(() => avisar("O mark é feito por uma pessoa só. Curtiu?", "☕ Apoiar", () => open(APOIO, "_blank", "noopener")), 4000);
  } catch { /* sem localStorage: deixa quieto */ }
}

desenhar();
verConvite();
talvezLembrarApoio();
agendarSync(0);
setTimeout(conferirNovidades, 1500);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
