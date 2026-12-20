const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

function nowIso() {
  return new Date().toISOString();
}

function toStringOrDefault(value, fallback = "") {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  return fallback;
}

function toSafeNumber(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return number;
}

function clampInteger(value, min = 0) {
  return Math.max(min, Math.round(value));
}

function normalizeNote(note, index) {
  const timestamp = nowIso();
  const isStream = Boolean(note.isStream);
  const isLive = Boolean(note.isLive);
  const streamActive = isStream ? Boolean(note.streamActive) : false;

  return {
    id: toStringOrDefault(note.id, `seed_${index}_${crypto.randomUUID().slice(0, 8)}`),
    title: toStringOrDefault(note.title, "Note audio"),
    description: toStringOrDefault(note.description, ""),
    category: toStringOrDefault(note.category, "Ambiance"),
    icon: toStringOrDefault(note.icon, "AUDIO"),
    type: toStringOrDefault(note.type, isLive ? "live" : "story"),
    author: toStringOrDefault(note.author, "Anonyme"),
    duration: clampInteger(toSafeNumber(note.duration, 120), 1),
    baseHealth: clampInteger(toSafeNumber(note.baseHealth, 80), 0),
    isLive,
    isStream,
    streamActive,
    streamStartedAt: note.streamStartedAt || (isStream ? timestamp : null),
    streamEndedAt: note.streamEndedAt || null,
    lat: toSafeNumber(note.lat, 48.8566),
    lng: toSafeNumber(note.lng, 2.3522),
    likes: clampInteger(toSafeNumber(note.likes, 0), 0),
    downvotes: clampInteger(toSafeNumber(note.downvotes, 0), 0),
    reports: clampInteger(toSafeNumber(note.reports, 0), 0),
    plays: clampInteger(toSafeNumber(note.plays, 0), 0),
    listeners: clampInteger(toSafeNumber(note.listeners, 0), 0),
    audioPath: typeof note.audioPath === "string" && note.audioPath ? note.audioPath : null,
    audioMime: typeof note.audioMime === "string" && note.audioMime ? note.audioMime : null,
    creatorKey: typeof note.creatorKey === "string" && note.creatorKey ? note.creatorKey : null,
    reactions: Object.fromEntries(Object.entries(note.reactions || {}).filter(
      ([key, value]) => /^[a-f0-9]{64}$/.test(key) && ["like", "dislike"].includes(value)
    )),
    reportedBy: Array.isArray(note.reportedBy) ? note.reportedBy.filter(key => /^[a-f0-9]{64}$/.test(key)) : [],
    broadcastAt: isStream ? note.broadcastAt || note.updatedAt || timestamp : null,
    createdAt: note.createdAt || timestamp,
    updatedAt: note.updatedAt || timestamp
  };
}

class NotesStore {
  constructor(filePath, seedNotes = []) {
    this.filePath = filePath;
    this.seedNotes = seedNotes;
    this.state = null;
    this.persistQueue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });

    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed?.notes)) throw new Error("Invalid notes database; startup cancelled");
      const notes = parsed.notes;
      this.state = {
        notes: notes.map((note, index) => normalizeNote(note, index))
      };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      this.state = {
        notes: this.seedNotes.map((note, index) => normalizeNote(note, index))
      };
      await this.persist();
    }
  }

  ensureReady() {
    if (!this.state) {
      throw new Error("Store not initialized");
    }
  }

  async persist() {
    const payload = JSON.stringify(this.state, null, 2);
    // Write beside the database so a failed or interrupted write leaves the last snapshot intact.
    const write = this.persistQueue.then(async () => {
      const temporary = this.filePath + "." + crypto.randomUUID() + ".tmp";
      await fs.writeFile(temporary, payload, { flag: "wx", mode: 0o600, flush: true });
      await fs.rename(temporary, this.filePath);
    });
    this.persistQueue = write.catch(() => {});
    return write;
  }

  listNotes(mode) {
    this.ensureReady();
    let notes = this.state.notes;

    if (mode === "archive") {
      notes = notes.filter((note) => !note.isLive);
    } else if (mode === "live") {
      notes = notes.filter((note) => note.isLive);
    }

    return notes
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  listStreams(activeOnly = true) {
    this.ensureReady();
    let notes = this.state.notes.filter((note) => note.isStream);
    if (activeOnly) {
      notes = notes.filter((note) => note.streamActive);
    }
    return notes
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  getNoteById(noteId) {
    this.ensureReady();
    return this.state.notes.find((note) => note.id === noteId) || null;
  }

  async removeNote(noteId) {
    this.ensureReady();
    const index = this.state.notes.findIndex((note) => note.id === noteId);
    if (index < 0) return null;

    const [removed] = this.state.notes.splice(index, 1);
    await this.persist();
    return removed;
  }

  async createNote(input) {
    this.ensureReady();
    const timestamp = nowIso();
    const note = normalizeNote(
      {
        ...input,
        id: `note_${crypto.randomUUID()}`,
        createdAt: timestamp,
        updatedAt: timestamp
      },
      this.state.notes.length
    );

    this.state.notes.push(note);
    await this.persist();
    return note;
  }

  async startStream(input) {
    this.ensureReady();
    const timestamp = nowIso();
    const note = normalizeNote(
      {
        ...input,
        id: `stream_${crypto.randomUUID()}`,
        isLive: true,
        isStream: true,
        streamActive: true,
        streamStartedAt: timestamp,
        streamEndedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp
      },
      this.state.notes.length
    );

    this.state.notes.push(note);
    await this.persist();
    return note;
  }

  async attachAudio(noteId, audioPayload) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note) return null;

    note.audioPath = audioPayload.audioPath || null;
    note.audioMime = audioPayload.audioMime || null;
    note.updatedAt = nowIso();
    note.broadcastAt = note.updatedAt;

    await this.persist();
    return note;
  }

  async updateStreamHeartbeat(noteId, listeners) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note || !note.isStream) return null;

    if (listeners !== undefined) {
      note.listeners = clampInteger(toSafeNumber(listeners, note.listeners), 0);
    }
    note.updatedAt = nowIso();
    note.broadcastAt = note.updatedAt;

    await this.persist();
    return note;
  }

  async stopStream(noteId) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note || !note.isStream) return null;

    note.streamActive = false;
    note.isLive = false;
    note.streamEndedAt = nowIso();
    note.updatedAt = note.streamEndedAt;

    await this.persist();
    return note;
  }

  async changeVote(noteId, identity, voteType) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note) return null;

    // Both counters and the per-device vote change in one snapshot.
    const previous = note.reactions[identity];
    if (previous === "like") note.likes = Math.max(0, note.likes - 1);
    if (previous === "dislike") note.downvotes = Math.max(0, note.downvotes - 1);
    if (voteType) {
      note.reactions[identity] = voteType;
      if (voteType === "like") note.likes++;
      else note.downvotes++;
    } else {
      delete note.reactions[identity];
    }

    note.updatedAt = nowIso();
    await this.persist();
    return note;
  }

  async reportNote(noteId, identity) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note) return null;

    note.reportedBy.push(identity);
    note.reports += 1;
    note.updatedAt = nowIso();
    await this.persist();
    return note;
  }

  async incrementPlay(noteId) {
    this.ensureReady();
    const note = this.getNoteById(noteId);
    if (!note) return null;

    note.plays += 1;
    note.updatedAt = nowIso();
    await this.persist();
    return note;
  }
}

module.exports = {
  NotesStore
};
