'use strict';
// The chat-start hook: what the user and Claude are told.
const test = require('node:test');
const assert = require('node:assert/strict');
const { SESSION_START, SESSION, world, ok, hook } = require('./helpers');

const start = (w, extra = {}) => hook(SESSION_START, w, { session_id: SESSION, cwd: w.root, ...extra });

test('chat start with no prompts says so and gives the command line', (t) => {
  const w = world(t);
  const out = start(w);
  assert.equal(out.systemMessage, 'CC Prompt: no saved prompts yet · /prompt to open');
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  const context = out.hookSpecificOutput.additionalContext;
  assert.match(context, /^# CC Prompt\n/);
  assert.match(context, /Saved here: 0 project prompts, 0 global\./);
  assert.match(context, /scripts\/prompt\.js" --root ".*My Project" --session 11111111-2222-3333-4444-555555555555 <command>/);
});

test('chat start counts prompts and does not hand their text to Claude', (t) => {
  const w = world(t);
  ok(w, ['add', 'Secret Wording', '--text', 'never shown to Claude at start']);
  ok(w, ['add', 'Here Only', '--text', 'x', '--level', 'project']);
  const out = start(w);
  assert.equal(out.systemMessage, 'CC Prompt: 2 saved prompts · /prompt to open');
  const context = out.hookSpecificOutput.additionalContext;
  assert.match(context, /Saved here: 1 project prompt, 1 global\./);
  assert.doesNotMatch(context, /never shown to Claude/);
  assert.match(context, /Don't send or run a saved prompt yourself/);
});

test('a problem is reported to the user instead of failing the chat start', (t) => {
  const w = world(t);
  const out = start(w, { session_id: '../nope' });
  assert.match(out.systemMessage, /^CC Prompt couldn't load the prompts: /);
});
