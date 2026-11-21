'use strict';
// Works out which prompt folders apply to a chat:
//
//   global   <home>/prompts/                  every chat
//   project  <home>/projects/<group id>/      chats filed in a desktop sidebar group
//            <folder>/.claude/cc-prompt/      chats in no group, by the folder they run in
//
// <home> is ~/.claude/cc-prompt ($CC_PROMPT_HOME overrides it). A group's
// folder is named by the group's ID, so its prompts follow a renamed group
// (library.js keeps a label inside the folder up to date).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const desktop = require('./desktop');

// Errors the user can fix (bad name, missing prompt...). The CLI prints the
// message alone, without a stack trace.
class PromptError extends Error {}

// Claude Code session IDs are UUIDs. Anything that could leave a folder
// (slashes, "..") is refused.
const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function checkSessionId(sessionId) {
  if (!SESSION_RE.test(String(sessionId))) {
    throw new PromptError(`"${sessionId}" isn't a valid chat session ID.`);
  }
  return String(sessionId);
}

function claudeDir(env) {
  return env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function homeDir(env = process.env) {
  return env.CC_PROMPT_HOME || path.join(claudeDir(env), 'cc-prompt');
}

function cleanName(name) {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() || null : null;
}

// The newest name Claude Code recorded in the chat's transcript, if any
// (from /rename, --name or the desktop app).
function transcriptTitle(file) {
  if (!file) return null;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const at = text.lastIndexOf('"type":"custom-title"');
  if (at === -1) return null;
  const start = text.lastIndexOf('\n', at) + 1;
  const end = text.indexOf('\n', at);
  try {
    return cleanName(JSON.parse(text.slice(start, end === -1 ? undefined : end)).customTitle);
  } catch {
    return null;
  }
}

function findTranscript(env, sessionId) {
  const projects = path.join(claudeDir(env), 'projects');
  let dirs = [];
  try {
    dirs = fs.readdirSync(projects);
  } catch {
    return null;
  }
  for (const dir of dirs) {
    const file = path.join(projects, dir, `${sessionId}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// { sessionId, cwd, home, project: { kind, id, name }, groups, chatTitle, warnings }
// project.kind is "group" (id = the group's ID) or "folder" (id = the folder).
// groups lists every desktop sidebar group, or is null when the app's groups
// weren't read (not a desktop chat, or its files couldn't be read).
// chatTitle is only worked out when asked for (it may mean reading the whole
// transcript), so listing prompts doesn't pay for it.
function resolve({ sessionId = null, cwd = process.cwd(), sessionTitle, transcriptPath, env = process.env } = {}) {
  if (sessionId) checkSessionId(sessionId);
  const where = {
    sessionId: sessionId || null,
    cwd: path.resolve(cwd),
    home: homeDir(env),
    project: null,
    groups: null,
    warnings: [],
  };
  const info = sessionId ? desktop.lookup(sessionId, { env }) : null;
  if (info) {
    if (Array.isArray(info.groups)) where.groups = info.groups.map((g) => ({ id: g.id, name: cleanName(g.name) || 'Unnamed group' }));
    if (info.warning) where.warnings.push(`${info.warning}, so this chat uses its folder's project prompts.`);
  }
  where.project =
    info && info.group
      ? { kind: 'group', id: info.group.id, name: cleanName(info.group.name) || 'Unnamed group' }
      : { kind: 'folder', id: where.cwd, name: path.basename(where.cwd) || where.cwd };
  let title;
  Object.defineProperty(where, 'chatTitle', {
    get() {
      if (title === undefined) {
        title = (info && cleanName(info.title)) || null;
        if (sessionId && !title) title = cleanName(sessionTitle) || transcriptTitle(transcriptPath || findTranscript(env, sessionId));
      }
      return title;
    },
  });
  return where;
}

module.exports = { PromptError, resolve };
