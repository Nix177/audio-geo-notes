"use strict";
const path = require("node:path");
const express = require("express");
const { startServer } = require("./index");

async function preview({ port = 4173, data = ".local/preview", testOrigin } = {}) {
  const root = path.resolve(__dirname, "../..");
  const origin = "http://127.0.0.1:" + port;
  const state = await startServer({
    PORT: port,
    HOST: "127.0.0.1",
    DB_PATH: path.resolve(root, data, "notes.json"),
    UPLOADS_DIR: path.resolve(root, data, "uploads"),
    PUBLIC_ORIGIN: origin,
    WEB_ORIGINS: testOrigin ? origin + "," + testOrigin : origin
  });
  const { app } = state;
  // Never serve the repository root, user data or deployment files.
  app.get("/", (_req, res) => res.sendFile(path.join(root, "index.html")));
  app.get("/index.html", (_req, res) => res.redirect("/"));
  app.get("/manifest.json", (_req, res) => res.sendFile(path.join(root, "manifest.json")));
  app.get("/config.js", (_req, res) => {
    res.type("js").set("Cache-Control", "no-store").send(
      "window.VOCAL_WALLS_API_BASE = location.origin; window.VW_LOCAL_PREVIEW = true;"
    );
  });
  for (const dir of ["assets", "css", "js", "vendor"]) {
    app.use("/" + dir, express.static(path.join(root, dir), { index: false, redirect: false }));
  }
  return state;
}

if (require.main === module) {
  preview().then(() => {
    if (process.argv.includes("--open") && process.platform === "win32") {
      require("node:child_process").execFile("explorer.exe", ["http://127.0.0.1:4173/"]);
    }
  }).catch(e => {
    console.error("Vocal Walls ne peut pas démarrer.", e.code || e.name);
    process.exitCode = 1;
  });
}
module.exports = { preview };
