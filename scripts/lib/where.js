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
const { cleanName, readName } = require('./chat-names');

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

// { sessionId, cwd, home, project: { kind, id, name }, groups, chatTitle, warnings }
// project.kind is "group" (id = the group's ID) or "folder" (id = the folder).
// groups lists every desktop sidebar group, or is null when the app's groups
// weren't read (not a desktop chat, or its files couldn't be read).
// chatTitle is the desktop app's name for the chat, or the one the hooks saved
// (chat-names.js), read only when asked for.
function resolve({ sessionId = null, cwd = process.cwd(), env = process.env } = {}) {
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
        title = (info && cleanName(info.title)) || (sessionId && readName(where.home, sessionId)) || null;
      }
      return title;
    },
  });
  return where;
}

module.exports = { PromptError, checkSessionId, homeDir, resolve };
