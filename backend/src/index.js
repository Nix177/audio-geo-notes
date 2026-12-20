const fs = require("node:fs/promises");
const path = require("node:path");
const { createApp } = require("./app");
const { NotesStore } = require("./store");
const { once } = require("node:events");
const { originFor } = require("./origin");

async function startServer(env = process.env) {
  const port = Number(env.PORT || 4000);
  const host = env.HOST || "127.0.0.1";
  const dbPath = env.DB_PATH || path.join(__dirname, "..", "data", "notes.json");
  const uploadsDir = env.UPLOADS_DIR || path.join(__dirname, "..", "uploads");
  const publicOrigin = originFor(env.PUBLIC_ORIGIN);
  const allowedOrigins = (env.WEB_ORIGINS || "https://nix177.github.io,http://localhost:8080,http://127.0.0.1:8080")
    .split(",").map(value => originFor(value.trim())).filter(Boolean);
  if (publicOrigin) allowedOrigins.push(publicOrigin);

  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  await fs.mkdir(uploadsDir, { recursive: true });

  const store = new NotesStore(dbPath);
  await store.init();

  const app = createApp({ store, uploadsDir: path.resolve(uploadsDir), publicOrigin, allowedOrigins });
  const server = app.listen(port, host);
  await once(server, "listening");
  console.log(`[api] http://${host}:${server.address().port}`);

  // A page closed by the OS cannot always finish its last POST.
  const cleanup=setInterval(async()=>{
    try{
      for(const stream of store.listStreams(true)){
        if(Date.now()-Date.parse(stream.broadcastAt)>90000) await store.stopStream(stream.id);
      }
    }catch(error){console.warn("[api] stream cleanup failed",error.message);}
  },30000);
  cleanup.unref();
  server.once("close",()=>clearInterval(cleanup));
  return { app, server, store };
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error("[api] failed to start", error);
    process.exitCode = 1;
  });
}

module.exports = {
  startServer
};
