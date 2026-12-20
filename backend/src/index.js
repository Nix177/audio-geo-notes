const fs = require("node:fs/promises");
const path = require("node:path");
const { createApp } = require("./app");
const { NotesStore } = require("./store");
const { seedNotes } = require("./seed-data");

async function startServer() {
  const port = Number(process.env.PORT || 4000);
  const dbPath = process.env.DB_PATH || path.join(__dirname, "..", "data", "notes.json");
  const uploadsDir = process.env.UPLOADS_DIR || path.join(__dirname, "..", "uploads");

  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  await fs.mkdir(uploadsDir, { recursive: true });

  const store = new NotesStore(dbPath, seedNotes);
  await store.init();

  const app = createApp({ store, uploadsDir: path.resolve(uploadsDir) });
  const server = app.listen(port, () => {
    console.log(`[api] listening on http://localhost:${port}`);
    console.log(`[api] database: ${dbPath}`);
    console.log(`[api] uploads: ${uploadsDir}`);
  });

  // A page closed by the OS cannot always finish its last POST.
  const cleanup=setInterval(async()=>{
    try{
      for(const stream of store.listStreams(true)){
        if(Date.now()-Date.parse(stream.updatedAt)>90000) await store.stopStream(stream.id);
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
