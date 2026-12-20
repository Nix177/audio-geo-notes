const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { once } = require("node:events");

const { NotesStore } = require("../src/store");
const { createApp } = require("../src/app");
const { seedNotes } = require("../src/seed-data");
const { checkData } = require("../src/check-data");

async function startTestServer(options = {}) {
  const root = path.resolve(__dirname, "../../.local/tests");
  await fs.mkdir(root, { recursive: true });
  const tempDir = await fs.mkdtemp(path.join(root, "api-"));
  const dbPath = path.join(tempDir, "notes.json");
  const uploadsDir = path.join(tempDir, "uploads");
  await fs.mkdir(uploadsDir, { recursive: true });

  const store = new NotesStore(dbPath, seedNotes);
  await store.init();

  const app = createApp({ store, uploadsDir, ...options });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    dbPath,
    uploadsDir,
    store,
    server,
    cleanup: async () => {
      server.close();
      await once(server, "close");
      if (path.dirname(tempDir) === root && /^api-[a-zA-Z0-9]{6}$/.test(path.basename(tempDir))) {
        await fs.rm(tempDir, { recursive: true });
      }
    }
  };
}

async function jsonResponse(response) {
  const body = await response.json();
  return {
    status: response.status,
    body
  };
}

function buildAudioForm(fields = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.set(key, String(value));
  }
  form.set("audio", new Blob(["fake audio bytes"], { type: "audio/webm" }), "clip.webm");
  return form;
}

test("snapshot check reports missing, empty and unlinked audio without changing any data", async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const note = { id:"a", lat:46.8, lng:7.16, audioPath:"/old/uploads/a.mp3" };
  const notes = [note,{...note,id:"b",audioPath:"C:\\old\\b.mp3"},{...note,id:"c",audioPath:"missing.mp3"},
    {...note,id:"c",lat:135,streamActive:true,audioPath:null}];
  const original = JSON.stringify({notes});
  await fs.writeFile(ctx.dbPath,original);
  for (const name of ["a","b","spare"]) await fs.writeFile(path.join(ctx.uploadsDir,name+".mp3"),name==="a"?"":"example");
  const result = await checkData(ctx.dbPath, ctx.uploadsDir);
  assert.deepEqual(result,{notes:4,files:3,linked:2,missing:1,empty:1,noAudio:1,activeStreams:1,
    invalidNotes:1,duplicateIds:1,unlinked:1});
  assert.equal(await fs.readFile(ctx.dbPath,"utf8"),original);
  assert.deepEqual((await fs.readdir(ctx.uploadsDir)).sort(),["a.mp3","b.mp3","spare.mp3"]);
});

test("GET /api/health returns service status", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const { status, body } = await jsonResponse(await fetch(`${ctx.baseUrl}/api/health`));
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.status, "up");
});

test("rejected uploads leave no orphan audio and preserve accepted audio", async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const publish = (route, input) => fetch(ctx.baseUrl + route, {
    method:"POST", headers:{"x-client-id":"test-recorder"}, body:buildAudioForm(input)
  });
  const good = { title:"Exemple", lat:46.81, lng:7.16 };
  assert.equal((await publish("/api/notes", good)).status,201);
  const keep = await fs.readdir(ctx.uploadsDir);
  assert.equal(keep.length,1);
  assert.equal((await publish("/api/notes", {title:"Sans position"})).status,400);
  assert.equal((await publish("/api/notes", {...good,lat:48})).status,403);
  assert.equal((await publish("/api/streams/start", {...good,lng:200})).status,400);
  assert.deepEqual(await fs.readdir(ctx.uploadsDir),keep);
  assert.equal((await publish("/api/streams/start", good)).status,201);
  assert.equal((await publish("/api/streams/start", good)).status,409);
  assert.equal((await fs.readdir(ctx.uploadsDir)).length,2);
});

test("POST /api/notes accepts multipart audio and returns audioUrl", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const form = buildAudioForm({
    title: "Test Audio Note",
    description: "Description note test",
    author: "QA Bot",
    lat: "48.857",
    lng: "2.353"
  });

  const createdResponse = await fetch(`${ctx.baseUrl}/api/notes`, {
    method: "POST",
    body: form
  });
  const created = await jsonResponse(createdResponse);

  assert.equal(created.status, 201);
  assert.equal(created.body.ok, true);
  assert.equal(created.body.data.title, "Test Audio Note");
  assert.equal(created.body.data.description, "Description note test");
  assert.ok(typeof created.body.data.audioUrl === "string");
  assert.ok(created.body.data.audioUrl.includes("/uploads/"));
  const uploadedAudioResponse = await fetch(created.body.data.audioUrl);
  assert.equal(uploadedAudioResponse.status, 200);
  const uploadedContentType = (uploadedAudioResponse.headers.get("content-type") || "").toLowerCase();
  assert.ok(
    uploadedContentType.startsWith("audio/") ||
      uploadedContentType.startsWith("video/webm") ||
      uploadedContentType.startsWith("application/octet-stream")
  );

  const noteId = created.body.data.id;

  const likeResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/votes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "like" })
  });
  const liked = await jsonResponse(likeResponse);
  assert.equal(liked.status, 200);
  assert.equal(liked.body.data.likes, 1);

  const reportResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/report`, {
    method: "POST"
  });
  const reported = await jsonResponse(reportResponse);
  assert.equal(reported.status, 200);
  assert.equal(reported.body.data.reports, 1);

  const playResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/play`, {
    method: "POST"
  });
  const played = await jsonResponse(playResponse);
  assert.equal(played.status, 200);
  assert.equal(played.body.data.plays, 1);
});

test("stream lifecycle: start, upload chunks, heartbeat, stop", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const startForm = new FormData();
  startForm.set("title", "Live Test Session");
  startForm.set("description", "Session de test live");
  startForm.set("author", "Live QA");
  startForm.set("lat", "48.85");
  startForm.set("lng", "2.34");

  const startedResponse = await fetch(`${ctx.baseUrl}/api/streams/start`, {
    method: "POST",
    body: startForm
  });
  const started = await jsonResponse(startedResponse);

  assert.equal(started.status, 201);
  assert.equal(started.body.ok, true);
  assert.equal(started.body.data.isLive, true);
  assert.equal(started.body.data.isStream, true);
  assert.equal(started.body.data.streamActive, true);

  const streamId = started.body.data.id;
  assert.equal("creatorKey" in started.body.data, false);
  for(const action of ["stop","audio","heartbeat"]){
    const denied=await fetch(ctx.baseUrl+"/api/streams/"+streamId+"/"+action,{
      method:"POST",headers:{"x-client-id":"another-device"}
    });
    assert.equal(denied.status,403);
  }

  const chunkForm = buildAudioForm();
  const chunkResponse = await fetch(`${ctx.baseUrl}/api/streams/${streamId}/audio`, {
    method: "POST",
    body: chunkForm
  });
  const chunkUpdated = await jsonResponse(chunkResponse);
  assert.equal(chunkUpdated.status, 200);
  assert.ok(chunkUpdated.body.data.audioUrl);
  const proxied=await jsonResponse(await fetch(ctx.baseUrl+"/api/notes/"+streamId,{
    headers:{"x-forwarded-proto":"https",origin:"https://nix177.github.io"}
  }));
  assert.match(proxied.body.data.audioUrl,/^https:\/\//);
  assert.equal("creatorKey" in proxied.body.data,false);

  const heartbeatResponse = await fetch(`${ctx.baseUrl}/api/streams/${streamId}/heartbeat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ listeners: 17 })
  });
  const heartbeat = await jsonResponse(heartbeatResponse);
  assert.equal(heartbeat.status, 200);
  assert.equal(heartbeat.body.data.listeners, 17);

  const stopResponse = await fetch(`${ctx.baseUrl}/api/streams/${streamId}/stop`, {
    method: "POST"
  });
  const stopped = await jsonResponse(stopResponse);
  assert.equal(stopped.status, 200);
  assert.equal(stopped.body.data.streamActive, false);
  assert.equal(stopped.body.data.isLive, false);

  const lateChunkResponse = await fetch(`${ctx.baseUrl}/api/streams/${streamId}/audio`, {
    method: "POST",
    body: buildAudioForm()
  });
  const lateChunk = await jsonResponse(lateChunkResponse);
  assert.equal(lateChunk.status, 409);

  const liveList = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes?mode=live`));
  assert.equal(liveList.status, 200);
  assert.ok(liveList.body.data.every((note) => note.id !== streamId));

  const archiveList = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes?mode=archive`));
  assert.equal(archiveList.status, 200);
  assert.ok(archiveList.body.data.some((note) => note.id === streamId));
});

test("POST /api/notes/:id/votes rejects invalid vote type", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const notesData = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes`));
  const noteId = notesData.body.data[0].id;

  const invalidVoteResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/votes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "up" })
  });
  const invalidVote = await jsonResponse(invalidVoteResponse);
  assert.equal(invalidVote.status, 400);
  assert.equal(invalidVote.body.ok, false);
});

test("POST /api/notes rejects note without lat/lng", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const form = buildAudioForm({
    title: "No geo",
    description: "missing coords",
    author: "QA Bot"
  });

  const response = await fetch(`${ctx.baseUrl}/api/notes`, {
    method: "POST",
    body: form
  });
  const payload = await jsonResponse(response);
  assert.equal(payload.status, 400);
  assert.equal(payload.body.ok, false);
  assert.match(payload.body.error, /lat and lng are required/i);
});

test("POST /api/notes/:id/votes blocks duplicate vote and allows switching type", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const notesData = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes`));
  const initialNote = notesData.body.data[0];
  const noteId = initialNote.id;
  const baseLikes = initialNote.likes;
  const baseDownvotes = initialNote.downvotes;

  const firstLikeResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/votes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-client-id": "tester-1"
    },
    body: JSON.stringify({ type: "like" })
  });
  const firstLike = await jsonResponse(firstLikeResponse);
  assert.equal(firstLike.status, 200);
  assert.equal(firstLike.body.data.likes, baseLikes + 1);

  const duplicateLikeResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/votes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-client-id": "tester-1"
    },
    body: JSON.stringify({ type: "like" })
  });
  const duplicateLike = await jsonResponse(duplicateLikeResponse);
  assert.equal(duplicateLike.status, 409);

  const switchVoteResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/votes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-client-id": "tester-1"
    },
    body: JSON.stringify({ type: "dislike" })
  });
  const switched = await jsonResponse(switchVoteResponse);
  assert.equal(switched.status, 200);
  assert.equal(switched.body.data.likes, baseLikes);
  assert.equal(switched.body.data.downvotes, baseDownvotes + 1);
});

test("POST /api/notes/:id/report blocks duplicate report from same client", async (t) => {
  const ctx = await startTestServer();
  t.after(async () => ctx.cleanup());

  const notesData = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes`));
  const noteId = notesData.body.data[0].id;

  const firstReportResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/report`, {
    method: "POST",
    headers: { "x-client-id": "reporter-1" }
  });
  const firstReport = await jsonResponse(firstReportResponse);
  assert.equal(firstReport.status, 200);
  assert.equal(firstReport.body.data.reports, 1);

  const duplicateReportResponse = await fetch(`${ctx.baseUrl}/api/notes/${noteId}/report`, {
    method: "POST",
    headers: { "x-client-id": "reporter-1" }
  });
  const duplicateReport = await jsonResponse(duplicateReportResponse);
  assert.equal(duplicateReport.status, 409);
});

test("write limiter returns 429 after configured threshold", async (t) => {
  const ctx = await startTestServer({
    abuseConfig: {
      windowMs: 10_000,
      maxWrites: 2
    }
  });
  t.after(async () => ctx.cleanup());

  const notesData = await jsonResponse(await fetch(`${ctx.baseUrl}/api/notes`));
  const noteId = notesData.body.data[0].id;

  const requestHeaders = { "x-client-id": "ratelimit-1" };

  const first = await jsonResponse(
    await fetch(`${ctx.baseUrl}/api/notes/${noteId}/play`, {
      method: "POST",
      headers: requestHeaders
    })
  );
  assert.equal(first.status, 200);

  const second = await jsonResponse(
    await fetch(`${ctx.baseUrl}/api/notes/${noteId}/play`, {
      method: "POST",
      headers: requestHeaders
    })
  );
  assert.equal(second.status, 200);

  const third = await jsonResponse(
    await fetch(`${ctx.baseUrl}/api/notes/${noteId}/play`, {
      method: "POST",
      headers: requestHeaders
    })
  );
  assert.equal(third.status, 429);
  assert.equal(third.body.ok, false);
});

test("GitHub Pages preflights, foreign origin rejection and no private caching", async t => {
  const origin = "https://nix177.github.io";
  const ctx = await startTestServer({ allowedOrigins: [origin] });
  t.after(ctx.cleanup);
  await require("../src/verify").verify(ctx.baseUrl);
  const denied = await fetch(ctx.baseUrl + "/api/notes", { headers: { origin: "https://other.example" } });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("access-control-allow-origin"), false);
  const notes = await fetch(ctx.baseUrl + "/api/notes", { headers: { origin } });
  assert.equal(notes.headers.get("cache-control"), "no-store");
});

test("public origin and byte-range audio responses behind a proxy", async t => {
  const publicOrigin = "https://voice.example.org";
  const ctx = await startTestServer({ publicOrigin });
  t.after(ctx.cleanup);
  const { data } = await (await fetch(ctx.baseUrl + "/api/notes", {
    method: "POST", body: buildAudioForm({ title: "Son", lat: 48, lng: 2 }),
    headers: { "x-client-id": "from-web", "x-forwarded-proto": "http" }
  })).json();
  const url = new URL(data.audioUrl);
  assert.equal(url.origin, publicOrigin);
  const chunk = await fetch(ctx.baseUrl + url.pathname, { headers: { range: "bytes=0-3" } });
  assert.equal(chunk.status, 206);
  assert.equal(await chunk.text(), "fake");
  const other = await fetch(ctx.baseUrl + "/api/notes/" + data.id, {
    method: "DELETE", headers: { "x-client-id": "not-owner" }
  });
  assert.equal(other.status, 403);
});

test("restarting restores reactions without exposing the private identifiers", async t => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const id = "note_marais_history", endpoint = "/api/notes/" + id;
  const headers = { "x-client-id": "my-browser", "content-type": "application/json" };
  const send = (base, route, type) => fetch(base + endpoint + route, {
    method: type === null ? "DELETE" : "POST", headers, body: type ? JSON.stringify({ type }) : undefined
  });
  const baseLikes = ctx.store.getNoteById(id).likes;
  const concurrent = await Promise.all([send(ctx.baseUrl,"/votes","like"), send(ctx.baseUrl,"/votes","like")]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200,409]);
  assert.equal((await send(ctx.baseUrl, "/report")).status, 200);
  const store = new NotesStore(ctx.dbPath);
  await store.init();
  const server = createApp({ store, uploadsDir:ctx.uploadsDir }).listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const { data } = await (await fetch(base + endpoint, { headers })).json();
  assert.equal(data.likes, baseLikes + 1);
  assert.equal(data.clientVote, "like");
  assert.equal(data.clientReported, true);
  for (const key of ["creatorKey", "reactions", "reportedBy", "audioPath"]) assert.equal(key in data, false);
  assert.equal((await send(base, "/report")).status, 409);
  assert.equal((await send(base, "/votes","like")).status, 409);
  const removed = await (await send(base,"/votes",null)).json();
  assert.equal(removed.data.clientVote,null);
  assert.equal(removed.data.likes,baseLikes);
  assert.equal((await (await send(base, "/votes", null)).json()).data.likes,baseLikes);
});

test("an active broadcast is unique and listener activity never renews its lease", async t => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const start = () => fetch(ctx.baseUrl + "/api/streams/start", {
    method: "POST", headers: { "x-client-id":"dj", "content-type":"application/json" },
    body: JSON.stringify({ title:"Radio",lat:48,lng:2 })
  });
  const first = await (await start()).json();
  assert.equal((await start()).status,409);
  const stream = ctx.store.getNoteById(first.data.id);
  const stamp = stream.broadcastAt;
  await ctx.store.incrementPlay(stream.id);
  assert.equal(stream.broadcastAt,stamp);
  await ctx.store.stopStream(stream.id);
  assert.equal((await start()).status,201);
});

test("invalid database shape stops startup without overwriting the original", async t => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const fixture = path.join(path.dirname(ctx.dbPath), "unknown.json");
  await fs.writeFile(fixture, '{"old_format":[]}', {flag:"wx"});
  await assert.rejects(new NotesStore(fixture).init(), /Invalid notes/);
  assert.equal(await fs.readFile(fixture, "utf8"), '{"old_format":[]}');
});

test("only raw HTTPS origins or loopback HTTP are valid deployment targets", () => {
  const { originFor } = require("../src/origin");
  assert.equal(originFor("https://voice.example.org/"), "https://voice.example.org");
  for (const bad of ["http://example.org", "https://example.org/api", "https://u@example.org", "https://example.org?q=1"]) {
    assert.throws(() => originFor(bad));
  }
});

test("GPS speed checks cover both routes without counting a live privacy pin as travel", async t => {
  const ctx = await startTestServer();
  t.after(ctx.cleanup);
  const post = (route, lat, geoSource) => fetch(ctx.baseUrl + route, {
    method: "POST", headers: { "content-type":"application/json", "x-client-id":"gps-test" },
    body:JSON.stringify({lat, lng:2, title:"Position",geoSource})
  });
  assert.equal((await post("/api/notes",48,"gps")).status,201);
  assert.equal((await post("/api/notes",50,"pin")).status,400);
  assert.equal((await post("/api/notes",50,"gps")).status,403);
  assert.equal((await post("/api/streams/start",50,"gps")).status,403);
  assert.equal((await post("/api/streams/start",50,"pin")).status,201);
  assert.equal((await post("/api/notes",48.0001,"gps")).status,201);
});
