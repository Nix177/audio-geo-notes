"use strict";
const { originFor } = require("./origin");

const origin = "https://nix177.github.io";
async function verify(value) {
  const base = originFor(value);
  if (!base) throw new Error("Indiquer une origine HTTPS ou un serveur local.");
  const check = async (path, method) => {
    const headers = { Origin: origin };
    if (method) {
      headers["Access-Control-Request-Method"] = method;
      headers["Access-Control-Request-Headers"] = "content-type,x-client-id";
    }
    const r = await fetch(base + path, {
      method: method ? "OPTIONS" : "GET", headers, redirect: "error", signal: AbortSignal.timeout(10000)
    });
    const label = (method ? "OPTIONS " + method : "GET") + " " + path;
    if (!r.ok) throw new Error(label + " : HTTP " + r.status);
    if (![origin, "*"].includes(r.headers.get("access-control-allow-origin"))) {
      throw new Error(label + " : origine GitHub Pages refusée");
    }
    if (method) {
      const has = (field, name) => (r.headers.get("access-control-allow-" + field) || "")
        .toLowerCase().split(",").some(item => [name.toLowerCase(), "*"].includes(item.trim()));
      if (!has("methods", method) || !has("headers", "x-client-id") || !has("headers", "content-type")) {
        throw new Error(label + " : prévol CORS incomplet");
      }
      await r.body?.cancel();
    } else {
      const payload = await r.json().catch(() => null);
      const data = payload?.data;
      if (payload?.ok !== true || (path.endsWith("health")
        ? data?.service !== "audio-geo-notes-api" || data?.status !== "up"
        : !Array.isArray(data))) {
        throw new Error(label + " : réponse inattendue");
      }
      if (Array.isArray(data) && data.some(note => note.audioUrl && new URL(note.audioUrl, base).origin !== base)) {
        throw new Error("Vérifier PUBLIC_ORIGIN : origine des sons différente de celle de l’API.");
      }
    }
    console.log(label, r.status, "CORS OK");
  };
  await check("/api/health");
  await check("/api/notes", "GET");
  await check("/api/notes");
  await check("/api/notes", "POST");
  await check("/api/streams/start", "POST");
  await check("/api/notes/verification/votes", "DELETE");
}

if (require.main === module) {
  verify(process.argv[2] || process.env.PUBLIC_ORIGIN).catch(error => {
    console.error("Vérification échouée :", error.cause?.code || error.message);
    process.exitCode = 1;
  });
}
module.exports = { verify };
