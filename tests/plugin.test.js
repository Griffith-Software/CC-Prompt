'use strict';
// Checks the plugin's own files: manifests, hook wiring, the /prompt skill and
// the release archive.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readZip, createZip } = require('../tools/zip');
const { PLUGIN, world } = require('./helpers');

const readText = (rel) => fs.readFileSync(path.join(PLUGIN, rel), 'utf8');
const readJson = (rel) => JSON.parse(readText(rel));

test('plugin.json names the plugin and declares the Node.js path option', () => {
  const manifest = readJson('.claude-plugin/plugin.json');
  assert.equal(manifest.name, 'cc-prompt');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.license, 'SEE LICENSE IN LICENSE');
  const option = manifest.userConfig.node_path;
  assert.equal(option.type, 'string');
  // userConfig options are strict: an unknown key stops the plugin loading.
  const allowed = ['type', 'title', 'description', 'required', 'default', 'options', 'multiple', 'sensitive', 'min', 'max'];
  for (const key of Object.keys(option)) assert.ok(allowed.includes(key), key);
});

test('plugin.json has the plugin directory listing fields, and marketplace.json does not', () => {
  const manifest = readJson('.claude-plugin/plugin.json');
  const fields = ['icon', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl'];
  assert.ok(fs.existsSync(path.join(PLUGIN, manifest.icon)), manifest.icon);
  for (const key of fields.slice(1)) assert.equal(new URL(manifest[key]).protocol, 'https:', key);
  const market = readJson('.claude-plugin/marketplace.json');
  for (const key of fields) assert.ok(!(key in market) && !(key in market.plugins[0]), key);
});

test('marketplace.json points at this folder with the same version', () => {
  const market = readJson('.claude-plugin/marketplace.json');
  const entry = market.plugins.find((p) => p.name === 'cc-prompt');
  assert.equal(entry.source, './');
  assert.equal(entry.version, readJson('.claude-plugin/plugin.json').version);
  assert.equal(readJson('package.json').version, entry.version);
});

test('the panel module and its state contract are wired up', () => {
  assert.deepEqual(readJson('hooks/hooks.json').modules, ['./panel.tsx']);
  assert.equal(readJson('.claude-plugin/plugin.json').types, './types/index.d.ts');
  const types = readText('types/index.d.ts');
  for (const key of ['view', 'problem', 'filter', 'title', 'level', 'confirm']) assert.match(types, new RegExp(`\\b${key}:`), key);
  const panel = readText('hooks/panel.tsx');
  assert.match(panel, /'cc-prompt:prompt'/, '/prompt on its own opens the panel');
  assert.match(panel, /\$\.prompt\.fill/, 'the box is filled by the plugin');
  assert.match(panel, /\$\.prompt\s*\.submit\(/, 'send goes through the plugin');
  assert.match(panel, /asUser: true/, 'a sent prompt reads as the person\'s own words');
  assert.match(panel, /\$\.command\.register\(\{ name, description/, 'each prompt is its own command');
  assert.match(panel, /const PREFIX = 'ccp-'/, '...always under ccp-, so /prompt stays the skill\'s name');
  // A send from a slash command is retried only on Claude Code's own "still in
  // the command" refusal ("$.prompt.submit called from a command.run hook would
  // wait on the turn"); the panel test kit can't produce that one.
  assert.match(panel, /const STILL_IN_COMMAND = \/would wait on the turn\/i/);
  assert.match(panel, /fromCommand && STILL_IN_COMMAND\.test\(message\)/);
});

test('both hooks run through the Node launcher, and the per-message one is silent and holds nothing up', () => {
  const { hooks } = readJson('hooks/hooks.json');
  assert.deepEqual(Object.keys(hooks), ['SessionStart', 'UserPromptSubmit']);
  const groups = hooks.SessionStart;
  assert.equal(groups.length, 1);
  assert.equal(groups[0].matcher, undefined, 'runs every time');
  const scripts = [...groups[0].hooks[0].command.matchAll(/"\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['scripts/run-node.sh', 'scripts/session-start.js']);
  for (const rel of scripts) assert.ok(fs.existsSync(path.join(PLUGIN, rel)), rel);
  const [each] = hooks.UserPromptSubmit[0].hooks;
  assert.match(each.command, /run-node\.sh" "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/chat-name\.js" >\/dev\/null 2>&1$/);
  assert.equal(each.async, true);
});

test('nothing in the plugin opens a chat transcript', () => {
  const files = ['prompt.js', 'session-start.js', 'chat-name.js', ...fs.readdirSync(path.join(PLUGIN, 'scripts/lib')).map((n) => 'lib/' + n)].map((n) => 'scripts/' + n);
  for (const rel of [...files, 'hooks/panel.tsx']) assert.doesNotMatch(readText(rel), /transcript|\.jsonl|session\.messages/i, rel);
});

test('shell scripts use LF line endings', () => {
  assert.ok(!readText('scripts/run-node.sh').includes('\r'));
});

test('the prompt skill is named /prompt and covers saving, changing and the two levels', () => {
  const skill = readText('skills/prompt/SKILL.md');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill.replace(/\r\n/g, '\n'));
  assert.ok(front, 'has front matter');
  assert.match(front[1], /^name: prompt$/m);
  const description = /^description: (.*)$/m.exec(front[1])[1];
  for (const phrase of ['save this as a prompt', 'what prompts do I have', 'Do not send or run a saved prompt yourself']) {
    assert.ok(description.includes(phrase), phrase);
  }
  assert.ok(description.length < 1024);
  for (const needle of ['${CLAUDE_SESSION_ID}', '${CLAUDE_PLUGIN_ROOT}', '--level project', '--mode send', 'move <name> --to global', '{{date}}', 'Run `commands`', 'only when the user says yes']) {
    assert.ok(skill.includes(needle), needle);
  }
});

test('every command the skill names exists in the command line help', () => {
  const help = spawnSync(process.execPath, [path.join(PLUGIN, 'scripts', 'prompt.js'), '--help'], { encoding: 'utf8' }).stdout;
  for (const command of ['list', 'show', 'render', 'where', 'commands', 'add', 'edit', 'rename', 'move', 'remove']) {
    assert.match(help, new RegExp(`^  ${command}\\b`, 'm'), command);
  }
});

test('the panel and the library agree on which words are commands', () => {
  const { RESERVED } = require('../scripts/lib/library');
  const panel = readText('hooks/panel.tsx');
  const words = /const COMMAND_WORDS = new Set\(\[([\s\S]*?)\]\)/.exec(panel)[1].match(/'[a-z]+'/g).map((w) => w.slice(1, -1));
  // send and box are the panel's own prefixes; every other reserved word goes to the skill.
  assert.deepEqual([...words].sort(), [...RESERVED].filter((w) => w !== 'send' && w !== 'box').sort());
});

test('README, LICENSE, NOTICE and CHANGELOG are present', () => {
  const license = readText('LICENSE');
  assert.match(license, /^"Commons Clause" License Condition v1\.0/);
  assert.match(license, /^Software: CC Prompt$/m);
  assert.match(license, /Apache License\s+Version 2\.0/);
  assert.match(readText('NOTICE'), /^CC Prompt\n/);
  assert.match(readText('README.md'), /\/prompt/);
  const version = readJson('.claude-plugin/plugin.json').version;
  assert.match(readText('CHANGELOG.md'), new RegExp(`## ${version.replace(/\./g, '\\.')}`));
});

test('zip writer round-trips content, names and file modes', () => {
  const entries = [
    { name: 'Top/a.txt', data: Buffer.from('hello\n') },
    { name: 'Top/empty.txt', data: Buffer.alloc(0) },
    { name: 'Top/run.sh', data: Buffer.from('#!/bin/sh\n'), executable: true },
  ];
  const back = readZip(createZip(entries));
  assert.deepEqual(back.map((e) => e.name), entries.map((e) => e.name));
  back.forEach((e, i) => assert.ok(e.data.equals(entries[i].data), e.name));
  assert.equal(back[2].mode, 0o100755);
});

test('package.js builds CCPrompt_v<version>.zip with everything under CCPrompt/', (t) => {
  const out = world(t).base;
  const r = spawnSync(process.execPath, [path.join(PLUGIN, 'tools', 'package.js'), '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const version = readJson('.claude-plugin/plugin.json').version;
  const zipFile = path.join(out, `CCPrompt_v${version}.zip`);
  const entries = readZip(fs.readFileSync(zipFile));
  const names = entries.map((e) => e.name);
  assert.ok(names.every((n) => n.startsWith('CCPrompt/')));
  for (const rel of [
    '.claude-plugin/plugin.json',
    '.claude-plugin/marketplace.json',
    '.claude-plugin/icon.png',
    'hooks/hooks.json',
    'hooks/panel.tsx',
    'types/index.d.ts',
    'skills/prompt/SKILL.md',
    'scripts/prompt.js',
    'scripts/session-start.js',
    'scripts/run-node.sh',
    'scripts/lib/library.js',
    'scripts/lib/where.js',
    'scripts/lib/desktop.js',
    'tests/panel.test.tsx',
    'README.md',
    'LICENSE',
    'NOTICE',
  ]) {
    const entry = entries.find((e) => e.name === `CCPrompt/${rel}`);
    assert.ok(entry, rel);
    assert.ok(entry.data.equals(fs.readFileSync(path.join(PLUGIN, rel))), `${rel} matches the file on disk`);
  }
  assert.ok(!names.some((n) => n.endsWith('.zip') || n.includes('/release/')));
  assert.equal(entries.find((e) => e.name === 'CCPrompt/scripts/run-node.sh').mode, 0o100755);
  const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(zipFile)).digest('hex');
  assert.equal(fs.readFileSync(`${zipFile}.sha256`, 'utf8'), `${hash}  CCPrompt_v${version}.zip\n`);
});
