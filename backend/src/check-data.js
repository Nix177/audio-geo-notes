"use strict";

// Validate a snapshot without starting the service, rewriting paths or logging user data.
const fs = require("node:fs/promises");
const path = require("node:path");

async function checkData(database, uploadsDir) {
  if (!database || !uploadsDir) throw new Error("Indique le fichier notes.json et le dossier des sons de la copie.");
  const raw = JSON.parse(await fs.readFile(database, "utf8"));
  if (!Array.isArray(raw?.notes)) throw new Error("La liste de notes est absente ou illisible.");
  const files = await fs.readdir(uploadsDir, {withFileTypes:true});
  const names = new Set(files.filter(entry=>entry.isFile()).map(entry=>entry.name));
  const seen = new Set(), linked = new Set();
  const report = { notes:raw.notes.length, files:names.size, linked:0, missing:0, empty:0,
    noAudio:0, activeStreams:0, invalidNotes:0, duplicateIds:0, unlinked:0 };
  for (const note of raw.notes) {
    if (!note || typeof note.id!=="string" || !note.id.trim()) { report.invalidNotes++; continue; }
    if (seen.has(note.id)) report.duplicateIds++;
    seen.add(note.id);
    if (!Number.isFinite(note.lat) || !Number.isFinite(note.lng) ||
        Math.abs(note.lat)>90 || Math.abs(note.lng)>180) report.invalidNotes++;
    if (note.streamActive) report.activeStreams++;
    if (!note.audioPath) { report.noAudio++; continue; }
    if (typeof note.audioPath!=="string") { report.invalidNotes++; continue; }
    const name = path.win32.basename(note.audioPath);
    if (!names.has(name)) { report.missing++; continue; }
    if ((await fs.stat(path.join(uploadsDir,name))).size===0) report.empty++;
    linked.add(name);
  }
  report.linked = linked.size;
  report.unlinked = names.size - linked.size;
  return report;
}
if (require.main === module) {
  checkData(process.argv[2], process.argv[3]).then(report=>{
    console.log(JSON.stringify(report,null,2));
    if (report.missing || report.empty || report.invalidNotes || report.duplicateIds || report.activeStreams) {
      process.exitCode=2;
    }
  }).catch(error=>{
    console.error("Contrôle interrompu.",error.code || error.name);
    process.exitCode=1;
  });
}
module.exports = { checkData };
