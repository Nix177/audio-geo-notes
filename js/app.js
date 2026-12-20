"use strict";

const $ = id => document.getElementById(id);
const icons = {
  fold: "M6 9l6 6 6-6", menu: "M3 6h18M3 12h18M3 18h18",
  target: "M12 2v4m0 12v4M2 12h4m12 0h4M12 4a8 8 0 1 0 .01 16A8 8 0 0 0 12 4M12 10a2 2 0 1 0 .01 4A2 2 0 0 0 12 10",
  pin: "M19 10c0 4-7 12-7 12S5 14 5 10a7 7 0 0 1 14 0M12 8a2 2 0 1 0 .01 4A2 2 0 0 0 12 8",
  refresh: "M21 10a9 9 0 1 0-2 8m2-14v6h-6", list: "M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  radio: "M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M12 11a1 1 0 1 0 .01 2A1 1 0 0 0 12 11",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4m-3 0h6",
  add: "M5 12h14M12 5v14", minus: "M5 12h14", close: "M6 6l12 12M6 18L18 6",
  up: "M5 11l7-7 7 7M12 4v16", down: "M5 13l7 7 7-7M12 20V4",
  headphones: "M3 17v-5a9 9 0 0 1 18 0v5M3 13h4v7H5a2 2 0 0 1-2-2zM21 13h-4v7h2a2 2 0 0 0 2-2z",
  info: "M12 2a10 10 0 1 0 .01 20A10 10 0 0 0 12 2M12 11v6m0-10h.01",
  play: "M6 4l14 8-14 8z", pause: "M6 5h4v14H6zM14 5h4v14h-4z", stop: "M6 6h12v12H6z",
  share: "M12 15V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2",
  flag: "M5 21V4c6-4 8 4 15 0v10c-7 4-9-4-15 0",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", icons[name]);
  if (["play","pause","stop"].includes(name)) path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach(el => el.prepend(icon(el.dataset.icon)));
const seconds = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2,"0");
const pressed = (id, active) => $(id).setAttribute("aria-pressed", String(active));
const expanded = (id, active) => $(id).setAttribute("aria-expanded", String(active));
let toastTimer;
function notify(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 2200);
}
function confirmAction(title, action, run) {
  $("confirm-label").textContent = title;
  $("accept").textContent = action;
  const dialog = $("confirm");
  dialog.returnValue = "";
  dialog.onclose = () => { if (dialog.returnValue === "yes") run(); };
  dialog.showModal();
}

const demos = [
  ["quais", "Le long des quais", "Pont Louis-Philippe", "Pulsations douces", 18, 48.8552, 2.3547],
  ["verriere", "Sous la verrière", "Les Halles", "Cloches de verre", 16, 48.8621, 2.3467],
  ["aurore", "L’heure bleue", "Île de la Cité", "Nappes et piano", 19, 48.8546, 2.3478],
  ["pluie", "Après la pluie", "Hôtel de Ville", "Pluie synthétique", 14, 48.8568, 2.3521],
  ["minuit", "Minuit sur la Seine", "Pont Louis-Philippe", "Rythme nocturne", 21, 48.8552, 2.3547],
  ["passage", "Le passage", "Le Marais", "Clavier et basse", 15, 48.8602, 2.3573]
].map(([key,title,author,description,duration,lat,lng], tone) => ({
  id: "demo_" + key, demo: true, tone, title, author, description, duration, lat, lng,
  url: "assets/sounds/" + key + ".mp3", likes: 0, downvotes: 0, reports: 0
}));

function apiOrigin() {
  try {
    const url = new URL(window.VOCAL_WALLS_API_BASE);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return "";
    if (url.protocol === "https:" || (url.protocol === "http:" && url.origin === location.origin &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) return url.origin;
  } catch {}
  return "";
}
const api = apiOrigin();
const local = window.VW_LOCAL_PREVIEW && api === location.origin;
function browserId() {
  const fresh = crypto.randomUUID?.();
  try {
    const key = "vw-browser:" + api;
    const id = localStorage.getItem(key) || sessionStorage.getItem("vw-session") || fresh;
    if (id) localStorage.setItem(key, id);
    return id;
  } catch { return fresh; }
}
const clientId = api && browserId();
let online = false, privateNotes = [], notes = [], liveOnly = false, current = null;
let generation = 0, verifyNext = true, demosVisible = false;
function noteFromServer(raw) {
  let url = "";
  if (typeof raw.audioUrl === "string") {
    const path = new URL(raw.audioUrl, api).pathname;
    if (/^\/uploads\/[^/]+$/.test(path)) url = api + path;
  }
  return { ...raw, url, live: raw.isStream ? raw.streamActive : raw.isLive,
    likes: Number(raw.likes) || 0, downvotes: Number(raw.downvotes) || 0, reports: Number(raw.reports) || 0 };
}
async function request(path, { method = "GET", body, keepalive = false } = {}) {
  if (!api || !clientId) throw new Error("Connexion sécurisée indisponible.");
  const headers = { "x-client-id": clientId };
  const form = body instanceof FormData;
  if (body && !form) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), form ? 30000 : 9000);
  try {
    const res = await fetch(api + path, { method, body, headers, keepalive, credentials: "omit",
      cache: "no-store", redirect: "error", signal: controller.signal });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      const reason = { 429: "Trop de demandes, réessaie dans un instant.", 413: "Enregistrement trop volumineux.",
        404: "Ce son n’est plus disponible.", 403: "Action refusée.", 409: "Cette action est déjà enregistrée." };
      throw Object.assign(new Error(json?.error?.match(/[éèàç]/i) ? json.error : reason[res.status] || "Action impossible pour le moment."), { status: res.status });
    }
    return json.data;
  } catch (e) {
    if (e.status) throw e;
    throw new Error("Connexion interrompue. Réessaie dans un instant.");
  } finally { clearTimeout(abort); }
}
const soundPath = id => "/api/notes/" + encodeURIComponent(id);
function save(raw) {
  const note = noteFromServer(raw);
  notes = [note, ...notes.filter(n => n.id !== note.id)];
  if (current?.id === note.id) paintTrack(note);
  render();
  return note;
}

const small = matchMedia("(max-width:760px)");
function panel(open) {
  document.body.classList.toggle("list-open", open);
  expanded("collapse", open);
  expanded("mobile-list", open);
}
panel(!small.matches);
small.onchange = () => panel(!small.matches);
$("mobile-list").onclick = $("collapse").onclick = () => panel(!document.body.classList.contains("list-open"));

function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}
function art(el, n) {
  el.className = "cover tone-" + (n.live ? "air" : n.private ? "mine" : n.tone ?? 6);
  el.replaceChildren();
  for (let i=0;i<11;i++) {
    const bar = node("b", "");
    bar.style.height = (12 + 53 * Math.abs(Math.sin(i * 1.7 + n.title.length)) * Math.sin((i + .5) * Math.PI / 11)) + "%";
    el.append(bar);
  }
}
function updatePlayIcon(button, active) {
  button.replaceChildren(icon(active ? "pause" : "play"));
  button.setAttribute("aria-label", active ? "Pause" : "Écouter");
}
let listKey = "";
function list(items, grouped) {
  const rows = items.slice().sort((a,b) => Number(!!b.live) - Number(!!a.live) || (a.tone ?? -1) - (b.tone ?? -1)
    || String(b.createdAt).localeCompare(String(a.createdAt)));
  const signature = JSON.stringify([grouped, liveOnly, rows.map(n => [n.id,n.live,n.title,n.duration,n.author])]);
  if (listKey === signature) return;
  listKey = signature;
  $("list-title").textContent = grouped ? "À cet endroit" : liveOnly ? "En direct" : "Sur la carte";
  $("cluster-close").hidden = !grouped;
  $("count").textContent = rows.length;
  $("mobile-list").replaceChildren(icon("list"), rows.length + (rows.length > 1 ? " sons" : " son"));
  $("empty").hidden = !!rows.length;
  $("discover").textContent = liveOnly ? "Tous les sons" : "Explorer les extraits à Paris";
  $("context").textContent = rows.some(n => n.demo) ? "Paris · Extraits de démonstration" : "";
  $("results").replaceChildren();
  for (const n of rows) {
    const li = node("div", "result");
    li.setAttribute("role", "listitem");
    const button = node("button", "row");
    button.dataset.id = n.id;
    const cover = node("span", "cover");
    art(cover, n);
    const label = node("span", "identity");
    label.append(node("strong", "", n.title), node("small","",n.private ? "Épingle privée" : n.author));
    button.append(cover, label, node("span", n.live ? "duration red" : "duration", n.live ? "Live" : seconds(n.duration)));
    const play = node("span", "play-icon");
    play.append(icon("play"));
    button.append(play);
    button.onclick = () => select(n.id);
    li.append(button);
    $("results").append(li);
  }
  if (grouped) { $("results").scrollTop = 0; panel(!small.matches); }
  highlight();
}
function highlight() {
  document.querySelectorAll(".row").forEach(row => {
    const isCurrent = row.dataset.id === current?.id;
    row.setAttribute("aria-current", String(isCurrent));
    row.lastChild.replaceChildren(icon(isCurrent && !$("audio").paused ? "pause" : "play"));
  });
}
let pointChosen;
const world = createSoundMap({ select, filter: list,
  chosen: point => { pointChosen = point; },
  moved: () => { menus(); if (small.matches) panel(false); }
});
function allNotes() {
  const available = notes.filter(n => n.live || n.url);
  const showExamples = demosVisible || !available.length;
  return [...privateNotes, ...available, ...(showExamples ? demos : [])];
}
function render() {
  world.update(allNotes().filter(n => !liveOnly || n.live), current?.id);
}
function menus(name) {
  $("choices").hidden = name !== "choices";
  $("menu").hidden = name !== "menu";
  expanded("record-btn", name === "choices");
  expanded("menu-toggle", name === "menu");
}
$("menu-toggle").onclick = () => menus($("menu").hidden ? "menu" : null);
$("record-btn").onclick = () => {
  if (!online) return $("new-audio").click();
  menus($("choices").hidden ? "choices" : null);
};
document.addEventListener("pointerdown", e => {
  if (!e.target.closest("#menu,#menu-toggle,#new")) menus();
});
function setFilter(value) {
  liveOnly = value;
  pressed("live-filter", value);
  world.clearGroup();
  render();
}
$("live-filter").onclick = () => {
  if (!liveOnly && !notes.some(n => n.live)) { notify("Aucun live pour le moment"); return; }
  setFilter(!liveOnly);
  if (liveOnly && !$("empty").hidden) world.jump(notes.find(n => n.live));
};
$("example-toggle").onclick = $("discover").onclick = () => {
  menus();
  if (liveOnly) setFilter(false);
  if (small.matches) panel(false);
  demosVisible = true;
  world.showExamples();
  render();
};
$("fribourg").onclick = () => {
  menus(); setFilter(false);
  if (small.matches) panel(false);
  world.fribourg();
};
function openPresentation() {
  menus();
  if (!$("presentation").open) $("presentation").showModal();
  const target = location.hash === "#stats" ? $("stats") : $("project-title");
  $("presentation").scrollTop = target === $("stats") ? target.offsetTop : 0;
}
$("project").onclick = openPresentation;
$("project-back").onclick = () => $("presentation").close();
$("presentation").onclose = () => {
  if (["#features","#stats"].includes(location.hash)) history.replaceState(null, "", location.pathname + location.search);
};
$("walk").onclick = () => {
  $("presentation").close();
  $("example-toggle").click();
  if (current?.id !== "demo_quais") select("demo_quais", false);
  if (audio.paused) play();
};
function gps(recenter = false) {
  return new Promise((resolve,reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS indisponible sur cet appareil."));
    navigator.geolocation.getCurrentPosition(p => {
      const point = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, timestamp: p.timestamp };
      world.userPosition([point.lat, point.lng], recenter);
      resolve(point);
    }, e => reject(new Error(e.code === 1 ? "Position refusée. Autorise la localisation dans ton navigateur."
      : "Position indisponible. Vérifie la localisation et réessaie.")),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });
}
$("center").onclick = () => gps(true).catch(e => notify(e.message));
$("help").onclick = $("status").onclick = () => { menus(); $("about").showModal(); };
$("about").querySelector(".exit").onclick = () => $("about").close();
$("refresh-menu").onclick = $("refresh").onclick = $("retry").onclick = () => {
  menus(); $("about").close();
  if (!api || !$("map-status").hidden) world.retryTiles();
  if (api) { verifyNext = true; void load(true); }
};

function state(connected) {
  online = connected;
  const text = online ? (local ? "Session locale" : "Connecté") : api ? "Hors connexion" : "Écoute privée";
  $("status").textContent = text;
  $("status").classList.toggle("connected", online);
  $("connection").textContent = online ? (local ? "Ce serveur est sur ton PC. Les publications et lives restent locaux." : "API Vocal Walls connectée.")
    : "Publication et live indisponibles. Tu peux écouter les extraits et garder tes enregistrements en privé.";
  $("retry").hidden = !api;
  $("project-mode").textContent = online ? $("connection").textContent :
    "Tu peux déjà enregistrer, télécharger et placer ton propre son sur la carte. Il reste dans cet onglet. La publication et les directs nécessitent le serveur de partage.";
  $("live-filter").hidden = !online && !liveOnly;
  $("record-btn").setAttribute("aria-label", online ? "Créer un son ou un live" : "Enregistrer un son privé");
  $("record-btn").replaceChildren(icon(online ? "add" : "mic"));
  if (!online) menus();
  $("new-live").disabled = !online;
  $("new-live").title = online ? "" : "Le live nécessite un serveur connecté";
  window.updateStudio?.();
  if (current) controls(current);
}
let loading = false;
async function load(manual = false) {
  if (loading) return;
  if (!api) {
    state(false); render();
    if (manual) notify("Mode privé · aucune API configurée");
    return;
  }
  loading = true;
  const version = generation;
  try {
    if (verifyNext) {
      const data = await request("/api/health");
      if (data.service !== "audio-geo-notes-api" || data.status !== "up") throw new Error("Service inattendu");
      verifyNext = false;
    }
    const raw = await request("/api/notes");
    if (version !== generation) { setTimeout(() => load(manual), 150); return; }
    const result = raw.filter(n => typeof n.id === "string" && Number.isFinite(n.lat) && Number.isFinite(n.lng)).map(noteFromServer);
    const existing = new Map(notes.map(item => [item.id, item]));
    notes = result.map(n => {
      const recent = existing.get(n.id);
      return recent && recent.updatedAt > n.updatedAt ? recent : n;
    });
    state(true);
    if (current && !current.demo && !current.private) {
      const updated = notes.find(n => n.id === current.id);
      if (!updated) closePlayer();
      else if (!current.live || !updated.live) paintTrack(updated);
    }
    if (liveOnly && !notes.some(n => n.live)) setFilter(false);
    render();
    window.syncLive?.(notes);
    if (manual) notify("Carte actualisée");
  } catch {
    verifyNext = true;
    state(false); render();
    if (manual) notify("Connexion indisponible");
  } finally { loading = false; }
}

const audio = $("audio");
new ResizeObserver(() => {
  document.body.style.setProperty("--player-offset", ($("player").offsetHeight + 18) + "px");
}).observe($("player"));
let counted = false, following = false, queued = "", switching = false, lastLive = "";
let retryAudio, attemptedRetry = false, playRequested = false;
const busy = new Set();
function controls(n) {
  $("social").hidden = !!n.demo && !!local;
  for (const id of ["like","likes","dislike","report"]) $(id).hidden = !!(n.private || n.demo);
  $("like").disabled = $("dislike").disabled = busy.has(n.id) || !online;
  $("report").disabled = busy.has(n.id) || !online || n.clientReported;
  $("report").title = n.clientReported ? "Déjà signalé" : "Signaler";
  $("likes").textContent = n.likes + (n.likes > 1 ? " likes" : " like");
  $("delete").hidden = !n.private && (!n.canDelete || n.live);
  $("delete").disabled = !n.private && !online;
  $("share").hidden = !!local || !!n.private;
  $("share").replaceChildren(icon("share"), n.demo ? "Copier le lien" : "");
  $("share").classList.toggle("share-demo", !!n.demo);
  $("private-download").hidden = !n.private;
  if (n.private) $("private-download").href = n.url;
  else $("private-download").removeAttribute("href");
  pressed("like", n.clientVote === "like");
  pressed("dislike", n.clientVote === "dislike");
}
function timeUI() {
  const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : current?.duration || 0;
  const at = Math.min(audio.currentTime / (length || 1), 1);
  $("elapsed").textContent = current?.live ? "Live" : seconds(audio.currentTime) + " / " + seconds(length);
  $("seek").value = at * 1000;
  $("seek").disabled = !!current?.live || !length || !current?.url;
  const bars = $("wave").children;
  for (let i=0; i<bars.length; i++) {
    bars[i].classList.toggle("played", i < at * bars.length);
  }
}
$("seek").oninput = () => {
  if (current?.url) audio.currentTime = Number($("seek").value) / 1000 *
    (Number.isFinite(audio.duration) ? audio.duration : current.duration);
};
function resetAudio() {
  clearTimeout(retryAudio);
  attemptedRetry = playRequested = false;
  following = switching = false;
  lastLive = queued = "";
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}
function play() {
  const id = current?.id;
  following = !!current?.live;
  if (!current?.url) return;
  playRequested = true;
  audio.play().catch(e => {
    if (id !== current?.id || e.name === "AbortError") return;
    if (audio.error && current?.demo) return; // handled by the media error event
    playRequested = false;
    following = switching = false;
    notify(e.name === "NotAllowedError" ? "Appuie sur lecture pour écouter." : "Lecture impossible pour ce format.");
  });
}
function playSource(url, start) {
  switching = true;
  audio.src = url;
  lastLive = url;
  queued = "";
  audio.load();
  if (start) play();
}
function progressBars(n) {
  const bars = [];
  for (let i = 0; i < 60; i++) {
    const bar = node("i", "");
    const phase = (n.tone ?? n.title.length) + i;
    bar.style.height = (15 + 77 * Math.abs(Math.sin(phase * 1.7) * Math.cos(phase * .18))) + "%";
    bars.push(bar);
  }
  $("wave").replaceChildren(...bars);
}
function paintTrack(n, initial = false) {
  const wasLive = current?.live;
  current = n;
  $("player").hidden = false;
  $("track").textContent = n.title;
  $("credit").textContent = [n.live ? "En direct" : n.demo ? "Extrait" : n.private ? "Privé" : "Audio", n.author].join(" · ");
  $("track-info").textContent = !n.url && n.live ? "En attente du premier segment…" : n.description || "";
  $("play").disabled = !n.url;
  if (initial) { art($("art"), n); progressBars(n); }
  if (wasLive && !n.live) {
    following = false;
    queued = "";
    notify("Le direct est terminé");
  }
  if (n.url && n.url !== lastLive) {
    if (following && n.live && !audio.paused && !audio.ended) queued = n.url;
    else playSource(n.url, initial || following);
  } else if (initial && n.live && !n.url) following = true;
  timeUI();
  controls(n);
  highlight();
}
function togglePlay() {
  if (audio.error && current?.url && !current.live) {
    clearTimeout(retryAudio);
    attemptedRetry = true;
    $("track-info").textContent = current.description || "";
    playSource(current.url, true);
  } else if (audio.paused) play();
  else { following = playRequested = false; audio.pause(); }
}
$("play").onclick = togglePlay;
audio.ontimeupdate = audio.ondurationchange = timeUI;
audio.onloadedmetadata = () => { switching = false; timeUI(); };
audio.onplaying = async () => {
  switching = false;
  if (current?.demo) $("track-info").textContent = current.description || "";
  updatePlayIcon($("play"), true); highlight();
  if (counted || !current || current.demo || current.private) return;
  counted = true;
  try { await request(soundPath(current.id) + "/play", { method: "POST" }); } catch {}
};
audio.onpause = () => {
  updatePlayIcon($("play"), false); highlight();
  if (audio.paused && !audio.ended && !switching) following = false;
};
audio.onended = () => { playRequested = false; if (following && queued) playSource(queued, true); };
audio.onerror = () => {
  if (!current || !audio.hasAttribute("src") || !audio.error) return;
  if (current.live) { lastLive = ""; return; }
  if (current.demo && playRequested && !attemptedRetry && audio.currentTime < .1) {
    const item = current;
    attemptedRetry = true;
    $("track-info").textContent = "Nouvel essai de lecture…";
    retryAudio = setTimeout(() => {
      if (item !== current || !playRequested || !audio.error) return;
      playSource(item.url, true);
    }, 600);
    return;
  }
  playRequested = false;
  updatePlayIcon($("play"), false);
  $("track-info").textContent = "Son indisponible. Appuie sur lecture pour réessayer.";
};
let checking = false;
setInterval(async () => {
  if (!current?.live || checking || !online) return;
  const id = current.id, version = generation;
  checking = true;
  try {
    const updated = await request(soundPath(id));
    if (current?.id === id && current.live && version === generation && updated.updatedAt >= current.updatedAt) save(updated);
  } catch (e) {
    if (e.status === 404 && current?.id === id && version === generation) closePlayer();
  } finally { checking = false; }
}, 1450);
function select(id, autoplay = true) {
  const n = allNotes().find(item => item.id === id);
  if (!n) return;
  menus();
  if (small.matches) panel(false);
  if (current?.id === n.id) { togglePlay(); return; }
  if (location.hash.startsWith("#note=") && new URLSearchParams(location.hash.slice(1)).get("note") !== id) {
    history.replaceState(null, "", location.pathname + location.search);
  }
  current = null;
  resetAudio();
  counted = false;
  paintTrack(n, autoplay);
  if (!autoplay) { art($("art"), n); progressBars(n); }
  world.frame(n);
  render();
}
function closePlayer() {
  current = null; resetAudio();
  $("player").hidden = true; highlight(); render();
  if (location.hash.startsWith("#note=")) history.replaceState(null, "", location.pathname + location.search);
}
$("player-close").onclick = closePlayer;
async function react(kind) {
  if (!current || current.demo || current.private || busy.has(current.id)) return;
  const { id, clientVote } = current;
  busy.add(id); controls(current);
  const report = kind === "report";
  try {
    const action = report ? { method: "POST" } : clientVote === kind ? { method:"DELETE" } :
      { method: "POST", body: { type: kind } };
    const updated = await request(soundPath(id) + (report ? "/report" : "/votes"), action);
    generation++;
    save(updated);
    if (report) notify("Signalement envoyé");
  } catch (e) {
    notify(e.message);
    if (e.status === 409) void load();
  } finally {
    busy.delete(id);
    if (current?.id === id) controls(current);
  }
}
$("like").onclick = () => react("like");
$("dislike").onclick = () => react("dislike");
$("report").onclick = () => confirmAction("Signaler ce son ?", "Signaler", () => react("report"));
$("delete").onclick = () => {
  const item = current;
  confirmAction("Supprimer ce son de la carte ?", "Supprimer", async () => {
    try {
      if (item.private) {
        privateNotes = privateNotes.filter(n => n.id !== item.id);
        URL.revokeObjectURL(item.url);
      } else {
        await request(soundPath(item.id), { method: "DELETE" });
        generation++;
        notes = notes.filter(n => n.id !== item.id);
      }
      if (current?.id === item.id) closePlayer();
      else render();
      notify("Son supprimé");
    } catch (e) { notify(e.message); }
  });
};
$("share").onclick = async () => {
  const url = new URL(location.pathname, location.origin);
  url.hash = "note=" + encodeURIComponent(current.id);
  try { await navigator.clipboard.writeText(url.href); notify("Lien copié"); }
  catch { window.prompt("Lien du son", url.href); }
};
function openLink() {
  if (["#features","#stats"].includes(location.hash)) return openPresentation();
  const id = new URLSearchParams(location.hash.slice(1)).get("note");
  if (!id) return;
  if (demos.some(n => n.id === id)) { demosVisible = true; render(); }
  const n = allNotes().find(n => n.id === id);
  if (!n) { notify("Ce son est indisponible"); return; }
  if (liveOnly && !n.live) setFilter(false);
  if (n.demo) world.showExamples();
  else world.jump(n);
  if (current?.id !== id) select(id, false);
}
window.addEventListener("hashchange", openLink);
document.addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]")) return;
  if (e.key === "Escape") {
    if (pointChosen) $("pin-cancel").click();
    else if (!$("choices").hidden || !$("menu").hidden) menus();
    else if (current) closePlayer();
    else { world.clearGroup(); if (small.matches) panel(false); }
  }
  if (e.code === "Space" && current && e.target === document.body) { e.preventDefault(); togglePlay(); }
});
window.addEventListener("online", () => { verifyNext = true; void load(); });
window.addEventListener("offline", () => { verifyNext = true; state(false); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) void load(); });
setInterval(() => { if (!document.hidden && api) void load(); }, 15000);
document.addEventListener("DOMContentLoaded", async () => {
  demosVisible = !!local;
  state(false); render();
  await load();
  if (!location.hash && !local && notes.length && $("empty").hidden === false) {
    const latest = notes.find(n => n.live || n.url);
    if (latest) world.jump(latest);
  }
  openLink();
});
