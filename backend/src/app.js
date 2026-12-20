const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const cors = require("cors");
const multer = require("multer");

function scoreForNote(note) {
  return note.likes - note.downvotes - note.reports * 2;
}

function getDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // metres
  const phi1 = lat1 * Math.PI/180;
  const phi2 = lat2 * Math.PI/180;
  const deltaPhi = (lat2-lat1) * Math.PI/180;
  const deltaLambda = (lon2-lon1) * Math.PI/180;

  const a = Math.sin(deltaPhi/2) * Math.sin(deltaPhi/2) +
            Math.cos(phi1) * Math.cos(phi2) *
            Math.sin(deltaLambda/2) * Math.sin(deltaLambda/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

  return R * c; // in metres
}

function shouldHideNote(note) {
  const ONE_DAY = 24 * 60 * 60 * 1000;
  const noteAgeMs = note.createdAt ? (Date.now() - new Date(note.createdAt).getTime()) : 0;

  const negativeWeight = (note.downvotes || 0) + ((note.reports || 0) * 2);
  const positiveWeight = (note.likes || 0);
  const totalWeight = negativeWeight + positiveWeight;
  const negativeRatio = totalWeight > 0 ? (negativeWeight / totalWeight) : 0;

  // For streams
  if (note.isStream && note.streamActive) {
    if (negativeRatio >= 0.15) return true;
  }

  // For regular notes (archive)
  const isOlderThan3Days = noteAgeMs > (3 * ONE_DAY);
  if (isOlderThan3Days && negativeRatio >= 0.10) {
    return true;
  }

  return false;
}

function parseBoolean(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
  }
  return fallback;
}

function parseOptionalNumber(value) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return number;
}

function isInRange(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function toStringOrEmpty(value) {
  return typeof value === "string" ? value.trim() : "";
}

function buildAudioUrl(req, note) {
  if (!note.audioPath) return null;
  const filename = path.win32.basename(note.audioPath);
  const origin = req.app.locals.publicOrigin || `${req.protocol}://${req.get("host")}`;
  return `${origin}/uploads/${encodeURIComponent(filename)}`;
}

function serializeNote(note, req) {
  const safe = { ...note };
  delete safe.audioPath;
  delete safe.creatorKey;
  delete safe.reactions;
  delete safe.reportedBy;
  delete safe.broadcastAt;
  return {
    ...safe,
    audioUrl: buildAudioUrl(req, note),
    score: scoreForNote(note)
  };
}

function parseNotePayload(body = {}, file = null, options = {}) {
  const forceLive = Boolean(options.forceLive);
  const forceStream = Boolean(options.forceStream);

  const title = toStringOrEmpty(body.title);
  const author = toStringOrEmpty(body.author) || "Utilisateur";
  const description = toStringOrEmpty(body.description);

  if (!title) {
    return { error: "title is required" };
  }

  const duration = parseOptionalNumber(body.duration);
  const lat = parseOptionalNumber(body.lat);
  const lng = parseOptionalNumber(body.lng);
  const listeners = parseOptionalNumber(body.listeners);
  const geoAccuracy = parseOptionalNumber(body.geoAccuracy);
  const geoCapturedAtRaw = toStringOrEmpty(body.geoCapturedAt);

  const isLive = forceLive;
  const isStream = forceStream;
  if (!forceStream && body.geoSource === "pin") {
    return { error: "La position manuelle est réservée au live." };
  }

  if (lat === undefined || lng === undefined) {
    return { error: "lat and lng are required" };
  }
  if (!isInRange(lat, -90, 90) || !isInRange(lng, -180, 180)) {
    return { error: "lat or lng is out of range" };
  }

  if (geoCapturedAtRaw) {
    const capturedAt = Date.parse(geoCapturedAtRaw);
    if (!Number.isFinite(capturedAt)) {
      return { error: "geoCapturedAt must be an ISO date" };
    }
    const driftMs = Math.abs(Date.now() - capturedAt);
    if (driftMs > 5 * 60 * 1000) {
      return { error: "geolocation proof is too old" };
    }
  }

  if (
    geoAccuracy !== undefined &&
    (!Number.isFinite(geoAccuracy) || geoAccuracy < 0 || geoAccuracy > 1000)
  ) {
    return { error: "geoAccuracy is invalid" };
  }

  return {
    value: {
      title,
      description,
      author,
      category: toStringOrEmpty(body.category) || (isLive ? "Live" : "Communaute"),
      icon: toStringOrEmpty(body.icon) || (isLive ? "LIVE" : "AUDIO"),
      type: toStringOrEmpty(body.type) || (isLive ? "live" : "story"),
      duration: duration === undefined ? (isLive ? 180 : 120) : duration,
      isLive,
      isStream,
      streamActive: isStream ? true : parseBoolean(body.streamActive, false),
      lat,
      lng,
      baseHealth: 80,
      likes: 0,
      downvotes: 0,
      reports: 0,
      plays: 0,
      listeners: listeners === undefined ? (isLive ? 1 : 0) : listeners,
      audioPath: file?.path || null,
      audioMime: file?.mimetype || null
    }
  };
}

function createUploader(uploadsDir) {
  const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
      callback(null, uploadsDir);
    },
    filename: (_req, file, callback) => {
      const ext = audioExtensions[file.mimetype.split(";")[0].toLowerCase()];
      callback(null, `${Date.now()}_${crypto.randomUUID()}${ext}`);
    }
  });

  return multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024, files: 1, fields: 32, fieldSize: 8192 },
    fileFilter: (_req, file, callback) => {
      if (!Object.hasOwn(audioExtensions, file.mimetype?.split(";")[0].toLowerCase())) {
        callback(Object.assign(new Error("Format audio non reconnu"), { status: 415 }));
        return;
      }
      callback(null, true);
    }
  });
}

const audioExtensions = {
  "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/opus": ".opus",
  "audio/mp4": ".m4a", "audio/m4a": ".m4a", "audio/x-m4a": ".m4a",
  "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/aac": ".aac",
  "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/3gpp": ".3gp",
  "audio/flac": ".flac", "audio/x-caf": ".caf"
};

function getClientKey(req) {
  const explicitKey = toStringOrEmpty(req.get("x-client-id"));
  if (explicitKey) return explicitKey.slice(0, 120);

  return req.ip || req.socket?.remoteAddress || "unknown";
}

function createWriteLimiter({ windowMs = 60_000, maxWrites = 120 } = {}) {
  const historyByClient = new Map();

  return function writeLimiter(req, res, next) {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      return next();
    }

    const key = getClientKey(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const history = historyByClient.get(key) || [];
    const freshHistory = history.filter((entryTs) => entryTs > cutoff);

    if (freshHistory.length >= maxWrites) {
      return res.status(429).json({
        ok: false,
        error: "rate limit exceeded"
      });
    }

    freshHistory.push(now);
    historyByClient.set(key, freshHistory);
    return next();
  };
}

function reactionId(req, note) {
  return crypto.createHash("sha256").update(note.id + ":" + getClientKey(req)).digest("hex");
}

function createApp({ store, uploadsDir, abuseConfig = {}, publicOrigin, allowedOrigins }) {
  const app = express();
  app.locals.publicOrigin = publicOrigin;
  app.disable("x-powered-by");
  // Behind the local reverse proxy only. It must overwrite the forwarding headers.
  app.set("trust proxy", "loopback");
  const upload = createUploader(uploadsDir);
  // A multipart file reaches the disk before the form can be validated.
  // Remove only this request's unaccepted upload, never a pre-existing recording.
  async function rejectUpload(req, res, status, error) {
    if (req.file && path.dirname(path.resolve(req.file.path)) === path.resolve(uploadsDir)) {
      await fs.unlink(req.file.path).catch(err => {
        if (err.code !== "ENOENT") console.warn("[api] rejected upload cleanup", err.code);
      });
    }
    return res.status(status).json({ ok: false, error });
  }
  const writeLimiter = createWriteLimiter({
    windowMs: abuseConfig.windowMs,
    maxWrites: abuseConfig.maxWrites
  });
  const lastPostByClient = new Map();
  function acceptLocation(clientKey, { lat, lng, isStream }, source) {
    // A privacy pin describes the broadcast, never the publisher's physical travel.
    if (isStream && source === "pin") return true;
    const now = Date.now();
    const previous = lastPostByClient.get(clientKey);
    if (previous) {
      const distance = getDistanceInMeters(previous.lat, previous.lng, lat, lng);
      const seconds = Math.max(0, (now - previous.timestamp) / 1000);
      if (distance > 200 && distance > seconds * 83) return false;
    }
    lastPostByClient.set(clientKey, { lat, lng, timestamp: now });
    return true;
  }
  const serializeForClient = (note, req) => {
    const payload = serializeNote(note, req);
    const clientKey = getClientKey(req);
    return {
      ...payload,
      clientVote: note.reactions[reactionId(req, note)] || null,
      clientReported: note.reportedBy.includes(reactionId(req, note)),
      canDelete: Boolean(note.creatorKey && note.creatorKey === clientKey)
    };
  };

  if (allowedOrigins) {
    app.use((req, res, next) => {
      const origin = req.get("Origin");
      if (origin && !allowedOrigins.includes(origin)) {
        return res.status(403).json({ ok: false, error: "Origin not allowed" });
      }
      next();
    });
  }
  app.use(cors({ origin: allowedOrigins || "*", maxAge: 600 }));
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  }, writeLimiter);
  app.use("/uploads", express.static(uploadsDir, {
    index: false, redirect: false,
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    }
  }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      data: {
        service: "audio-geo-notes-api",
        status: "up",
        timestamp: new Date().toISOString()
      }
    });
  });

  app.get("/api/notes", (req, res) => {
    const mode = req.query.mode;
    if (mode && mode !== "archive" && mode !== "live") {
      return res.status(400).json({
        ok: false,
        error: "mode must be archive or live"
      });
    }

    const notes = store.listNotes(mode)
      .filter((note) => !shouldHideNote(note))
      .map((note) => serializeForClient(note, req));
    return res.json({ ok: true, data: notes });
  });

  app.get("/api/notes/:id", (req, res) => {
    const note = store.getNoteById(req.params.id);
    if (!note) {
      return res.status(404).json({ ok: false, error: "note not found" });
    }
    return res.json({ ok: true, data: serializeForClient(note, req) });
  });

  app.post("/api/notes", upload.single("audio"), async (req, res, next) => {
    try {
      const parsed = parseNotePayload(req.body, req.file, {
        forceLive: false,
        forceStream: false
      });
      if (parsed.error) {
        return rejectUpload(req, res, 400, parsed.error);
      }

      const clientKey = getClientKey(req);
      if (!acceptLocation(clientKey, parsed.value, req.body.geoSource)) {
        return rejectUpload(req, res, 403, "Déplacement trop rapide. Vérifie ta position.");
      }

      const created = await store.createNote({ ...parsed.value, creatorKey: clientKey });
      return res.status(201).json({ ok: true, data: serializeForClient(created, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/streams", (req, res) => {
    const activeOnly = parseBoolean(req.query.active, true);
    const streams = store.listStreams(activeOnly)
      .filter((note) => !shouldHideNote(note))
      .map((note) => serializeForClient(note, req));
    return res.json({ ok: true, data: streams });
  });

  app.post("/api/streams/start", upload.single("audio"), async (req, res, next) => {
    try {
      const parsed = parseNotePayload(req.body, req.file, {
        forceLive: true,
        forceStream: true
      });
      if (parsed.error) {
        return rejectUpload(req, res, 400, parsed.error);
      }

      const clientKey = getClientKey(req);
      if (store.listStreams(true).some(stream => stream.creatorKey === clientKey)) {
        return rejectUpload(req, res, 409, "Un direct est déjà en cours sur cet appareil.");
      }
      if (!acceptLocation(clientKey, parsed.value, req.body.geoSource)) {
        return rejectUpload(req, res, 403, "Déplacement trop rapide. Vérifie ta position.");
      }

      const stream = await store.startStream({ ...parsed.value, creatorKey: clientKey });
      return res.status(201).json({ ok: true, data: serializeForClient(stream, req) });
    } catch (error) {
      return next(error);
    }
  });

  function publisher(req,res,next) {
    const note=store.getNoteById(req.params.id);
    if(!note?.isStream)return res.status(404).json({ok:false,error:"stream not found"});
    if(!note.creatorKey || note.creatorKey!==getClientKey(req))return res.status(403).json({ok:false,error:"publisher required"});
    if(!note.streamActive)return res.status(409).json({ok:false,error:"stream is not active"});
    next();
  }

  app.post("/api/streams/:id/audio", publisher, upload.single("audio"), async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ ok: false, error: "audio file is required" });
      }

      const existing = store.getNoteById(req.params.id);
      if (!existing || !existing.isStream) {
        return rejectUpload(req, res, 404, "stream not found");
      }
      if (!existing.streamActive) {
        return rejectUpload(req, res, 409, "stream is not active");
      }

      const previousPath = existing.audioPath;
      const updated = await store.attachAudio(req.params.id, {
        audioPath: req.file.path,
        audioMime: req.file.mimetype
      });

      if (
        previousPath &&
        previousPath !== updated.audioPath &&
        path.dirname(previousPath) === path.resolve(uploadsDir)
      ) {
        await fs.unlink(previousPath).catch(() => {});
      }

      return res.json({ ok: true, data: serializeForClient(updated, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/streams/:id/heartbeat", publisher, async (req, res, next) => {
    try {
      const listeners = parseOptionalNumber(req.body?.listeners);
      const updated = await store.updateStreamHeartbeat(req.params.id, listeners);
      if (!updated) {
        return res.status(404).json({ ok: false, error: "stream not found" });
      }
      return res.json({ ok: true, data: serializeForClient(updated, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/streams/:id/stop", publisher, async (req, res, next) => {
    try {
      const stopped = await store.stopStream(req.params.id);
      if (!stopped) {
        return res.status(404).json({ ok: false, error: "stream not found" });
      }
      return res.json({ ok: true, data: serializeForClient(stopped, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/notes/:id", async (req, res, next) => {
    try {
      const note = store.getNoteById(req.params.id);
      if (!note) {
        return res.status(404).json({ ok: false, error: "note not found" });
      }

      const clientKey = getClientKey(req);
      if (!note.creatorKey || note.creatorKey !== clientKey) {
        return res.status(403).json({ ok: false, error: "not allowed to delete this note" });
      }

      const removed = await store.removeNote(req.params.id);
      if (!removed) {
        return res.status(404).json({ ok: false, error: "note not found" });
      }

      if (removed.audioPath && path.dirname(removed.audioPath) === path.resolve(uploadsDir)) {
        await fs.unlink(removed.audioPath).catch(() => {});
      }

      return res.json({ ok: true, data: { id: removed.id } });
    } catch (error) {
      return next(error);
    }
  });

  async function vote(req, res, next) {
    try {
      const voteType = req.method === "DELETE" ? null : req.body?.type;
      if (req.method === "POST" && voteType !== "like" && voteType !== "dislike") {
        return res.status(400).json({ ok: false, error: "type must be like or dislike" });
      }

      const targetNote = store.getNoteById(req.params.id);
      if (!targetNote) {
        return res.status(404).json({ ok: false, error: "note not found" });
      }

      const identity = reactionId(req, targetNote);
      const previousVote = targetNote.reactions[identity];

      if (previousVote === voteType) {
        return res.status(409).json({ok:false,error:"vote already recorded"});
      }

      let finalNote = await store.changeVote(req.params.id, identity, voteType);

      // Auto-stop stream if 15% negative ratio reached
      if (finalNote.isStream && finalNote.streamActive && shouldHideNote(finalNote)) {
        finalNote = await store.stopStream(finalNote.id) || finalNote;
      }

      return res.json({ ok: true, data: serializeForClient(finalNote, req) });
    } catch (error) {
      return next(error);
    }
  }
  app.post("/api/notes/:id/votes", vote);
  app.delete("/api/notes/:id/votes", vote);

  app.post("/api/notes/:id/report", async (req, res, next) => {
    try {
      const note = store.getNoteById(req.params.id);
      if (!note) {
        return res.status(404).json({ ok: false, error: "note not found" });
      }

      const identity = reactionId(req, note);
      if (note.reportedBy.includes(identity)) {
        return res.status(409).json({
          ok: false,
          error: "report already submitted"
        });
      }

      let reported = await store.reportNote(req.params.id, identity);

      // Auto-stop stream if 15% negative ratio reached
      if (reported.isStream && reported.streamActive && shouldHideNote(reported)) {
        reported = await store.stopStream(reported.id) || reported;
      }

      return res.json({ ok: true, data: serializeForClient(reported, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/notes/:id/play", async (req, res, next) => {
    try {
      const note = await store.incrementPlay(req.params.id);
      if (!note) {
        return res.status(404).json({ ok: false, error: "note not found" });
      }
      return res.json({ ok: true, data: serializeForClient(note, req) });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stats", (_req, res) => {
    const notes = store.listNotes();
    const total = notes.length;
    const live = notes.filter((note) => note.isLive).length;
    const streams = notes.filter((note) => note.isStream).length;
    const activeStreams = notes.filter((note) => note.isStream && note.streamActive).length;
    const totalReports = notes.reduce((sum, note) => sum + note.reports, 0);

    res.json({
      ok: true,
      data: {
        total,
        live,
        streams,
        activeStreams,
        archive: total - live,
        totalReports
      }
    });
  });

  app.use((error, _req, res, _next) => {
    const status = error instanceof multer.MulterError ? 413 : error.status || 500;
    if (status >= 500) console.error("[api:error]", error.code || error.name);
    res.status(status).json({ ok: false, error: status >= 500 ? "Erreur de stockage ou du serveur."
      : status === 413 ? "Envoi trop volumineux." : "Requête ou format non accepté." });
  });

  return app;
}

module.exports = {
  createApp
};
