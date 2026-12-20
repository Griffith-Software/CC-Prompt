'use strict';
// Remembers each chat's name, so {{chat}} works where the desktop app has no
// record of the chat (a terminal, say). Claude Code gives a chat's name to the
// plugin's hooks; the panel and the command line aren't given it, so the hooks
// save it here and they read it back:
//
//   <home>/chat-names/<session ID>.txt     the name, nothing else
//
// Only chats with a name of their own (/rename, --name) have a file.

const fs = require('node:fs');
const path = require('node:path');

// A name not seen for this long is cleared out. Resuming the chat saves it again.
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.txt$/;

function cleanName(name) {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() || null : null;
}

function fileFor(home, sessionId) {
  return path.join(home, 'chat-names', `${sessionId}.txt`);
}

function readName(home, sessionId) {
  try {
    return cleanName(fs.readFileSync(fileFor(home, sessionId), 'utf8'));
  } catch {
    return null;
  }
}

// Saves the name a hook was given. No name means the chat has none (any more).
function saveName(home, sessionId, title) {
  const file = fileFor(home, sessionId);
  const name = cleanName(title);
  if (!name) {
    fs.rmSync(file, { force: true });
    return;
  }
  if (readName(home, sessionId) === name) {
    const now = new Date();
    fs.utimesSync(file, now, now);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, `${name}\n`);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function clearOld(home, now = Date.now()) {
  const dir = path.join(home, 'chat-names');
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return; // none saved yet
  }
  for (const name of names.filter((n) => FILE_RE.test(n))) {
    const file = path.join(dir, name);
    try {
      if (now - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true });
    } catch {
      // Another chat got to it first.
    }
  }
}

module.exports = { cleanName, readName, saveName, clearOld };
