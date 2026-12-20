'use strict';
// The chat-start hook: what the user and Claude are told.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SESSION_START, CHAT_NAME, SESSION, world, desktopChat, write, read, exists, ok, hook } = require('./helpers');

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

// ---- the chat's name, for {{chat}} ----

const message = (w, extra = {}) => hook(CHAT_NAME, w, { session_id: SESSION, cwd: w.root, prompt: 'private words', ...extra });
const nameFile = (w, id = SESSION) => path.join(w.home, 'chat-names', `${id}.txt`);

function chatPrompt(w) {
  ok(w, ['add', 'Who', '--text', '[{{chat}}]']);
  return () => ok(w, ['render', 'who']);
}

test('{{chat}} uses the name given at chat start, then a rename from the next message', (t) => {
  const w = world(t);
  const render = chatPrompt(w);
  assert.equal(render(), '[]');
  start(w, { session_title: '  My  Chat ' });
  assert.equal(render(), '[My Chat]');
  assert.equal(message(w, { session_title: 'Renamed: Ünïcode #1' }), null, 'says nothing');
  assert.equal(render(), '[Renamed: Ünïcode #1]');
  message(w);
  assert.equal(render(), '[]', 'a chat with no name any more');
  assert.ok(!exists(nameFile(w)));
});

test('the message itself is never saved, and another chat keeps its own name', (t) => {
  const w = world(t);
  const render = chatPrompt(w);
  message(w, { session_title: 'One' });
  message(w, { session_id: 'other-chat', session_title: 'Two' });
  assert.equal(render(), '[One]');
  assert.deepEqual(fs.readdirSync(path.join(w.home, 'chat-names')).sort(), [`${SESSION}.txt`, 'other-chat.txt']);
  assert.equal(read(nameFile(w)), 'One\n');
});

test('the desktop app\'s name comes first', (t) => {
  const w = world(t);
  desktopChat(w, { title: 'App Name' });
  const render = chatPrompt(w);
  message(w, { session_title: 'Hook Name' });
  assert.equal(render(), '[App Name]');
});

test('the per-message hook stays quiet when something is wrong', (t) => {
  const w = world(t);
  assert.equal(hook(CHAT_NAME, w, 'not json'), null);
  assert.equal(hook(CHAT_NAME, w, ''), null);
  assert.equal(message(w, { session_id: '../nope', session_title: 'x' }), null);
  assert.ok(!exists(path.join(w.home, 'nope.txt')));
  write(path.join(w.home, 'chat-names'), 'a file where the folder goes');
  assert.equal(message(w, { session_title: 'x' }), null);
  assert.match(start(w, { session_title: 'x' }).systemMessage, /no saved prompts yet/, 'the prompts still load');
});

test('chat start clears out names not seen for 90 days, and nothing else', (t) => {
  const w = world(t);
  const day = 24 * 60 * 60 * 1000;
  const aged = (file, days) => { write(file, 'x\n'); const at = new Date(Date.now() - days * day); fs.utimesSync(file, at, at); };
  aged(nameFile(w, 'old'), 91);
  aged(nameFile(w, 'recent'), 89);
  aged(path.join(w.home, 'chat-names', 'mine.md'), 400);
  aged(nameFile(w), 91);
  start(w, { session_title: 'x' });
  assert.deepEqual(fs.readdirSync(path.join(w.home, 'chat-names')).sort(), [`${SESSION}.txt`, 'mine.md', 'recent.txt']);
});
