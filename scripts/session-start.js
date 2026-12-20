#!/usr/bin/env node
'use strict';
// SessionStart hook: shows the user a one-line count of saved prompts and
// gives Claude the command line for this chat, so the /prompt skill can run it
// without searching for Node. Runs at startup, resume, /clear and after
// compaction. The prompts themselves are not given to Claude: they are the
// user's to put in the box or send. Also saves the chat's name for {{chat}}.
//
// Never fails the session: any problem is reported to the user instead.

const fs = require('node:fs');
const { resolve } = require('./lib/where');
const { saveName, clearOld } = require('./lib/chat-names');
const library = require('./lib/library');
const { commandPrefix } = require('./prompt');

function readInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function contextText(state, prefix) {
  return [
    '# CC Prompt',
    '',
    'The user keeps a list of saved prompts in CC Prompt, which they put in the prompt box or send from the /prompt panel.',
    `This chat's project: ${state.where.project.name}. Saved here: ${state.project.length} project prompt${state.project.length === 1 ? '' : 's'}, ${state.global.length} global.`,
    "Don't send or run a saved prompt yourself. To save, change or remove one when the user asks, use the cc-prompt `prompt` skill (/prompt).",
    'Its command line for this chat is:',
    `  ${prefix} <command> ...`,
  ].join('\n');
}

function keepName(where, title) {
  if (!where.sessionId) return;
  try {
    saveName(where.home, where.sessionId, title);
    clearOld(where.home);
  } catch {
    // Only {{chat}} uses it, so the prompts still load without it.
  }
}

function hookOutput(input, env = process.env) {
  try {
    const where = resolve({
      sessionId: input.session_id || null,
      cwd: env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd(),
      env,
    });
    keepName(where, input.session_title);
    const state = library.load(where);
    return {
      systemMessage: library.summaryText(state),
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: contextText(state, commandPrefix(where.cwd, where.sessionId)),
      },
    };
  } catch (err) {
    return { systemMessage: `CC Prompt couldn't load the prompts: ${err.message}` };
  }
}

if (require.main === module) {
  process.stdout.write(JSON.stringify(hookOutput(readInput())));
}

module.exports = { hookOutput };
