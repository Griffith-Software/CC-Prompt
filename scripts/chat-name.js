#!/usr/bin/env node
'use strict';
// UserPromptSubmit hook: keeps the chat's saved name current after a /rename,
// for the {{chat}} placeholder. Claude Code hands this hook the message too;
// it is not used or kept. Prints nothing and never holds a message up: a name
// that can't be saved just stays as it was.

const fs = require('node:fs');
const { homeDir, checkSessionId } = require('./lib/where');
const { saveName } = require('./lib/chat-names');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  saveName(homeDir(), checkSessionId(input.session_id), input.session_title);
} catch {
  // Nothing to tell the user: their message matters more than this.
}
