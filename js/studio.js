"use strict";

const studio = $("studio");
const take = $("take");
let mode = "audio", locationMode = "gps", pin, recording, pending = false, sending = false;
let privateOnly = false;
let draft, timer, gpsPoint, screen = 0, broadcast, busyStopping = false;
const tracksOff = mic => mic?.getTracks().forEach(track => track.stop());
function getRecorder(mic) {
  const supported = ["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus","audio/webm"]
    .find(type => MediaRecorder.isTypeSupported(type));
  return new MediaRecorder(mic, supported ? { mimeType: supported } : {});
}
function microphone() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error("Le micro nécessite un navigateur compatible et une connexion sécurisée.");
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}
function failure(e) {
  return e.name === "NotAllowedError" ? "Micro refusé. Autorise le micro pour ce site puis réessaie."
    : e.name === "NotFoundError" ? "Aucun microphone détecté." : e.message;
}
function extension(blob) {
  return blob.type.includes("mp4") ? ".m4a" : blob.type.includes("ogg") ? ".ogg" : ".webm";
}
function updateStudio() {
  const isLive = mode === "live";
  const locked = pending || sending || !!recording;
  if (!online && !isLive && (studio.open || draft || recording)) privateOnly = true;
  const canSend = online && !privateOnly;
  $("scope").textContent = isLive && !online ? "Connexion interrompue. Le direct est indisponible."
    : !canSend ? "Mode privé. Télécharge ton son ou épingle-le dans cet onglet."
    : local ? "Essai sur ce PC uniquement. Le son reste sur cet ordinateur."
    : isLive ? "Le micro sera diffusé publiquement. Arrête le direct depuis la carte."
    : "Seul le bouton Publier envoie le son et sa position.";
  $("capture").hidden = isLive;
  $("publish").textContent = sending ? "Un instant…" : isLive ? "Go live" : "Publier";
  $("publish").hidden = !canSend;
  $("publish").disabled = locked || (!isLive && !draft);
  $("studio-close").disabled = sending && !isLive;
  $("pin").hidden = !isLive && canSend;
  $("pin").textContent = locationMode === "pin" ? "Changer le lieu" : "Choisir sur la carte";
  $("gps").hidden = !canSend;
  for (const id of ["pin", "gps", "pin-private"]) $(id).disabled = locked;
  pressed("gps", locationMode === "gps");
  pressed("pin", locationMode === "pin");
  $("accuracy").textContent = locationMode === "pin" ? "Lieu choisi sur la carte. Ton GPS n’est pas envoyé."
    : !canSend ? "Sans sélection, ton épingle sera placée au centre de la carte."
    : gpsPoint ? "Position trouvée · précision " + Math.round(gpsPoint.accuracy) + " m"
    : "La publication utilise ton GPS. Une épingle privée utilise le centre de la carte.";
  $("record").disabled = sending || pending;
  $("record").replaceChildren(icon(recording ? "stop" : "mic"), recording ? "Terminer" : pending ? "Micro…" : draft ? "Réenregistrer" : "Enregistrer");
  $("preview").hidden = !draft || !!recording;
}
window.updateStudio = updateStudio;
function openStudio(next) {
  if (sending || broadcast || busyStopping || pending || recording) return;
  if (next === "live" && !online) return;
  if (next === "live" && draft) {
    confirmAction("Abandonner le brouillon audio pour lancer un live ?", "Abandonner", () => {
      clearFields(); openStudio("live");
    });
    return;
  }
  menus(); closePlayer(); panel(!small.matches);
  mode = next;
  privateOnly = next === "audio" && (!online || (privateOnly && !!draft));
  screen++; locationMode = "gps"; pin = gpsPoint = undefined;
  $("studio-mode").textContent = next === "live" ? "Diffusion" : "Enregistrement";
  $("studio-heading").textContent = next === "live" ? "Lancer un live" : "Nouvel audio";
  $("studio-error").textContent = "";
  updateStudio();
  studio.showModal();
}
$("new-audio").onclick = () => openStudio("audio");
$("new-live").onclick = () => openStudio("live");
function closeStudio() {
  if (sending && mode === "audio") return;
  ++screen;
  tracksOff(startingMic);
  if (recording) finishTake();
  take.pause();
  studio.close();
}
studio.oncancel = e => { e.preventDefault(); closeStudio(); };
$("studio-close").onclick = closeStudio;
$("gps").onclick = async () => {
  const session = screen;
  locationMode = "gps"; gpsPoint = null;
  $("studio-error").textContent = "";
  updateStudio();
  try {
    const p = await gps();
    if (session === screen) gpsPoint = p;
  } catch (e) { if (session === screen) $("studio-error").textContent = e.message; }
  updateStudio();
};
$("pin").onclick = () => {
  if (mode !== "live" && !privateOnly) return;
  $("choose-pin").querySelector("span").textContent = mode === "live" ? "Choisis le lieu du live." : "Touche la carte pour placer ton son.";
  studio.close();
  panel(false);
  document.body.classList.add("pin-mode");
  $("choose-pin").hidden = false;
  world.place(pin || world.center());
};
function doneChoosing(ok) {
  if (ok) { pin = pointChosen; locationMode = "pin"; }
  pointChosen = null; world.place(null);
  $("choose-pin").hidden = true;
  document.body.classList.remove("pin-mode");
  panel(!small.matches);
  updateStudio(); studio.showModal();
}
$("pin-done").onclick = () => doneChoosing(true);
$("pin-cancel").onclick = () => doneChoosing(false);

function discardDraft() {
  take.pause(); take.removeAttribute("src"); take.load();
  if (draft) URL.revokeObjectURL(draft.url);
  draft = null;
  $("download").removeAttribute("href");
  $("record-time").textContent = "0:00";
}
function clearFields() {
  discardDraft();
  $("title").value = $("description").value = "";
}
function finishTake() {
  if (recording?.state === "recording") recording.stop();
  tracksOff(recording?.stream);
  clearInterval(timer);
}
async function startTake() {
  if (pending || recording || sending) return;
  const session = screen;
  let mic;
  pending = true;
  take.pause(); updateStudio(); $("studio-error").textContent = "";
  try {
    mic = await microphone();
    if (session !== screen || !studio.open) { tracksOff(mic); return; }
    const recorder = getRecorder(mic), parts = [];
    recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    recorder.onerror = () => { $("studio-error").textContent = "Enregistrement interrompu."; finishTake(); };
    const start = performance.now();
    recorder.onstop = () => {
      clearInterval(timer);
      tracksOff(mic);
      recording = null;
      if (parts.length) {
        discardDraft();
        const blob = new Blob(parts, { type: recorder.mimeType || parts[0].type });
        const duration = Math.max(1, Math.round((performance.now() - start) / 1000));
        draft = { blob, duration, url: URL.createObjectURL(blob) };
        take.src = draft.url;
        $("download").href = draft.url;
        $("download").download = "vocal-walls-" + Date.now() + extension(blob);
        $("record-time").textContent = seconds(duration);
      } else $("studio-error").textContent = "Aucun son capté. Réessaie.";
      updateStudio();
    };
    recorder.start();
    recording = recorder;
    $("record-time").textContent = "0:00";
    timer = setInterval(() => {
      const elapsed = (performance.now() - start) / 1000;
      $("record-time").textContent = seconds(elapsed);
      if (elapsed >= 300) finishTake();
    }, 250);
  } catch (e) { tracksOff(mic); $("studio-error").textContent = failure(e); }
  finally { pending = false; updateStudio(); }
}
$("record").onclick = () => recording ? finishTake() : startTake();
$("pin-private").onclick = () => {
  if (!draft || recording) return;
  const {lat,lng} = locationMode === "pin" && pin ? pin.wrap() : world.center();
  const item = { id:"private_" + Date.now(), private:true, url: URL.createObjectURL(draft.blob),
    title: $("title").value.trim() || "Mon enregistrement", description: $("description").value.trim(),
    author: "Cet onglet", duration: draft.duration, lat,lng, likes:0,downvotes:0,reports:0 };
  privateNotes.unshift(item);
  clearFields(); closeStudio(); setFilter(false); select(item.id, false);
  notify("Épingle privée jusqu’au rechargement");
};

async function submit() {
  if (recording || sending || broadcast || !online || pending || privateOnly) return;
  const title = $("title").value.trim();
  if (!title) { $("studio-error").textContent = "Donne un titre à ton son."; $("title").focus(); return; }
  const session = screen, live = mode === "live";
  const manual = live && locationMode === "pin" && pin;
  if (!live && !draft) return;
  sending = true; take.pause(); updateStudio();
  $("studio-error").textContent = "";
  try {
    const point = manual || await gps();
    if (session !== screen) return;
    const form = new FormData();
    form.set("title", title);
    form.set("author", $("author").value.trim() || "Anonyme");
    form.set("description", $("description").value.trim());
    form.set("lat", point.lat); form.set("lng", point.lng);
    form.set("geoSource", manual ? "pin" : "gps");
    if (!manual) {
      if (point.accuracy > 1000) throw new Error("Position trop imprécise. Réessaie avec le GPS activé.");
      form.set("geoAccuracy", point.accuracy);
      form.set("geoCapturedAt", new Date(point.timestamp).toISOString());
    }
    if (live) {
      await startLive(form, session);
      return;
    }
    form.set("duration", draft.duration);
    form.set("audio", draft.blob, "son" + extension(draft.blob));
    const posted = await request("/api/notes", { method:"POST", body:form });
    generation++;
    const note = save(posted);
    clearFields(); studio.close(); setFilter(false);
    world.jump(note); select(note.id, false); notify(local ? "Son enregistré sur ce PC" : "Son publié");
  } catch (e) {
    if (session === screen) $("studio-error").textContent = failure(e);
  } finally { sending = false; updateStudio(); }
}
$("publish").onclick = submit;

function livePath(id, action) {
  return "/api/streams/" + encodeURIComponent(id) + "/" + action;
}
function onAir(active, stopping = false) {
  $("broadcast").hidden = !active;
  $("new").hidden = active;
  $("on-air").textContent = stopping ? "Fin du live…" : active?.mic ? "En direct" : "Live en cours";
  $("stop-live").disabled = stopping;
}
function segment(session) {
  const parts = [], recorder = session.rec = getRecorder(session.mic);
  recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  recorder.onerror = () => stopLive(session);
  session.finished = new Promise(done => {
    recorder.onstop = () => {
      clearTimeout(session.timer);
      if (parts.length && session.pending < 3) {
        const blob = new Blob(parts, { type:recorder.mimeType || parts[0].type });
        const body = new FormData();
        body.set("audio", blob, "direct" + extension(blob));
        session.pending++;
        session.queue = session.queue.then(async () => {
          if (session.failed) return;
          const n = await request(livePath(session.id,"audio"), {method:"POST", body});
          if (broadcast === session) save(n);
        }).catch(() => {
          session.failed = true; notify("Envoi interrompu. Arrêt du micro.");
          void stopLive(session);
        }).finally(() => session.pending--);
      } else if (session.pending >= 3) {
        notify("Réseau trop lent. Arrêt du micro.");
        session.failed = true;
        void stopLive(session);
      }
      done();
      if (broadcast === session && !busyStopping) {
        try { segment(session); } catch { void stopLive(session); }
      }
    };
  });
  try { recorder.start(); }
  catch (e) { session.finished = null; throw e; }
  session.timer = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 5000);
}
let startingMic;
async function startLive(body, token) {
  let session;
  try {
    const mic = startingMic = await microphone();
    if (screen !== token) return;
    const raw = await request("/api/streams/start", {method:"POST", body});
    generation++;
    session = broadcast = { id:raw.id, mic, pending:0, queue:Promise.resolve() };
    startingMic = null;
    if (screen !== token) { await stopLive(session); return; }
    segment(session);
    mic.getAudioTracks()[0].onended = () => stopLive(session);
    session.heartbeat = setInterval(async () => {
      try {
        const n = await request(livePath(session.id,"heartbeat"), { method:"POST" });
        if (!n.streamActive) void stopLive(session, true);
      } catch { void stopLive(session); }
    }, 8000);
    studio.close(); clearFields();
    const item = save(raw);
    world.jump(item); onAir(session);
    notify(local ? "Direct local démarré" : "Direct démarré");
  } catch (e) {
    if (session) await stopLive(session);
    throw e;
  } finally { tracksOff(startingMic); startingMic = null; }
}
async function stopLive(session, ended = false) {
  if (!session || broadcast !== session || busyStopping) return;
  busyStopping = true; onAir(session,true);
  clearInterval(session.heartbeat); clearTimeout(session.timer);
  if (session.rec?.state === "recording") session.rec.stop();
  tracksOff(session.mic);
  try {
    await session.finished;
    await session.queue;
    if (!ended) {
      const stopped = await request(livePath(session.id,"stop"), {method:"POST"});
      generation++;
      save(stopped);
    }
    notify(ended ? "Le direct a pris fin" : "Micro coupé · direct terminé");
  } catch {
    notify("Micro coupé. Arrêt à confirmer sur le serveur.");
  } finally {
    broadcast = null; busyStopping = false; onAir(null); void load();
  }
}
$("stop-live").onclick = () => stopLive(broadcast);
window.syncLive = function(items) {
  if (busyStopping || sending) return;
  const mine = items.find(n => n.live && n.isStream && n.canDelete);
  if (!broadcast && mine) {
    broadcast = { id:mine.id };
    onAir(broadcast);
  } else if (broadcast && !mine) void stopLive(broadcast,true);
};
window.addEventListener("pagehide", () => {
  screen++;
  tracksOff(startingMic);
  if (recording) finishTake();
  if (broadcast?.mic) {
    const session = broadcast;
    broadcast = null; onAir(null);
    clearInterval(session.heartbeat); clearTimeout(session.timer);
    tracksOff(session.mic);
    void request(livePath(session.id,"stop"), {method:"POST",keepalive:true}).catch(() => {});
  }
});
