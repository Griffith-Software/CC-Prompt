'use strict';
// The prompt library: one Markdown file per prompt, at two levels.
//
//   global   <home>/prompts/<name>.md              every chat
//   project  <home>/projects/<group id>/<name>.md  chats filed in a desktop sidebar group
//            <folder>/.claude/cc-prompt/<name>.md  chats in no group
//
// A prompt file:
//
//   ---
//   title: Review My Changes
//   mode: box          (box = put it in the prompt box; send = send it at once)
//   tags: review, git
//   order: 10          (optional; smaller comes first, the rest go by title)
//   ---
//   Look at what changed in {{project}} today ({{date}}) and ...
//
// Files can be written or edited by hand: a file with no front matter is a
// prompt whose title comes from its file name, and front-matter keys the tool
// doesn't know are kept. Removing a prompt moves its file to <home>/trash/,
// and editing or renaming one puts a copy of the old file there first, so
// nothing is lost for good.

const fs = require('node:fs');
const path = require('node:path');
const { PromptError } = require('./where');

const LEVELS = ['project', 'global'];
const MODES = ['box', 'send'];
const DEFAULT_MODE = 'box';
const DEFAULT_ORDER = 1000;
const GROUP_FILE = '_group.json';

// Words the /prompt command line uses, so a prompt can't be named one.
const RESERVED = new Set([
  'list', 'ls', 'show', 'render', 'add', 'edit', 'rename', 'move', 'remove', 'rm', 'delete', 'send', 'box',
  'where', 'help', 'reload', 'new', 'commands',
]);
const KNOWN_KEYS = new Set(['title', 'mode', 'tags', 'order']);

// ---- names and files ----

function slugify(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

function titleFromName(name) {
  return name
    .split('-')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function checkLevel(level) {
  if (!LEVELS.includes(level)) throw new PromptError(`The level must be "project" or "global" (not "${level}").`);
  return level;
}

function checkMode(mode) {
  if (!MODES.includes(mode)) throw new PromptError(`The mode must be "box" (put it in the prompt box) or "send" (send it at once), not "${mode}".`);
  return mode;
}

function parseTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',');
  return [...new Set(list.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))];
}

function dirFor(where, level) {
  checkLevel(level);
  if (level === 'global') return path.join(where.home, 'prompts');
  if (where.project.kind === 'group') return path.join(where.home, 'projects', where.project.id);
  return path.join(where.cwd, '.claude', 'cc-prompt');
}

// ---- reading and writing one file ----

// A front-matter value: "quoted" (JSON string rules) or plain. A # starts a
// comment only after a space, so "C# Review" stays whole.
function parseValue(raw) {
  const quoted = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(raw);
  if (quoted) {
    try {
      return JSON.parse(quoted[1]);
    } catch {
      // not valid JSON: read it as plain text
    }
  }
  const single = /^'([^']*)'\s*(?:#.*)?$/.exec(raw);
  if (single) return single[1];
  return raw.replace(/(?:^|\s+)#.*$/, '').trim();
}

// Plain when it reads back the same, quoted otherwise.
function writeValue(value) {
  const text = String(value);
  return /(^|\s)#|^["'\s]|\s$/.test(text) ? JSON.stringify(text) : text;
}

function parseFile(text) {
  const clean = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(clean);
  const meta = {};
  const extra = [];
  let body = clean;
  if (match) {
    body = clean.slice(match[0].length);
    for (const line of match[1].split('\n')) {
      const pair = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(line);
      const key = pair && pair[1].toLowerCase();
      if (key && KNOWN_KEYS.has(key)) meta[key] = parseValue(pair[2]);
      else if (line.trim()) extra.push(line); // kept as written
    }
  }
  return { meta, extra, body: body.replace(/^\n+/, '').replace(/\s+$/, '') };
}

function fileText(prompt) {
  const head = ['---', `title: ${writeValue(prompt.title)}`, `mode: ${prompt.mode}`];
  if (prompt.tags.length) head.push(`tags: ${writeValue(prompt.tags.join(', '))}`);
  if (prompt.order !== DEFAULT_ORDER) head.push(`order: ${prompt.order}`);
  head.push(...(prompt.extra || []), '---', '', prompt.body, '');
  return head.join('\n');
}

function readPrompt(file, level, notices) {
  const name = path.basename(file, '.md');
  let text;
  let stamp;
  try {
    stamp = stampOf(file);
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    notices.push(`Couldn't read ${file}: ${err.message}`);
    return null;
  }
  const { meta, extra, body } = parseFile(text);
  let mode = (meta.mode || DEFAULT_MODE).toLowerCase();
  if (!MODES.includes(mode)) {
    notices.push(`${name}.md has mode "${meta.mode}", which isn't box or send, so it's treated as ${DEFAULT_MODE}.`);
    mode = DEFAULT_MODE;
  }
  const order = Number(meta.order);
  return {
    name,
    title: meta.title && meta.title.trim() ? meta.title.trim() : titleFromName(name),
    mode,
    tags: parseTags(meta.tags),
    order: Number.isFinite(order) && meta.order !== undefined && meta.order !== '' ? order : DEFAULT_ORDER,
    body,
    extra,
    level,
    file,
    stamp,
  };
}

// When and how big: a file changed by someone else since it was read has a new stamp.
function stampOf(file) {
  const stat = fs.statSync(file);
  return `${stat.mtimeMs}:${stat.size}`;
}

function readDir(dir, level, notices) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const prompts = [];
  for (const entry of names.sort()) {
    if (!entry.endsWith('.md') || entry.startsWith('_') || entry.startsWith('.')) continue;
    const file = path.join(dir, entry);
    try {
      if (!fs.statSync(file).isFile()) continue;
    } catch {
      continue;
    }
    const prompt = readPrompt(file, level, notices);
    if (prompt) prompts.push(prompt);
  }
  return prompts.sort((a, b) => a.order - b.order || a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.name.localeCompare(b.name));
}

// Keeps a label inside a group's folder, so the folder (named by the group's
// ID) can be told apart by hand.
function labelGroup(where) {
  if (where.project.kind !== 'group') return;
  const dir = dirFor(where, 'project');
  const file = path.join(dir, GROUP_FILE);
  const label = JSON.stringify({ id: where.project.id, name: where.project.name }, null, 2) + '\n';
  try {
    if (fs.readFileSync(file, 'utf8') === label) return;
  } catch {
    // not there yet
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, label);
}

// Prompt folders of sidebar groups the desktop app no longer has (deleted, or
// made again with a new ID). Their prompts aren't lost, but no chat sees them
// until they are moved, so say where they are. Only checked when the app's
// group list was read.
function lostGroups(where) {
  if (!Array.isArray(where.groups)) return [];
  const known = new Set(where.groups.map((g) => g.id));
  const root = path.join(where.home, 'projects');
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory());
  } catch {
    return [];
  }
  for (const entry of entries) {
    const dir = path.join(root, entry.name);
    let label;
    try {
      label = JSON.parse(fs.readFileSync(path.join(dir, GROUP_FILE), 'utf8'));
    } catch {
      continue; // not a folder this tool labelled
    }
    if (!label || typeof label.id !== 'string' || known.has(label.id)) continue;
    let count = 0;
    try {
      count = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && !n.startsWith('_') && !n.startsWith('.')).length;
    } catch {
      // counted as none
    }
    if (!count) continue;
    const name = typeof label.name === 'string' ? label.name : entry.name;
    out.push(
      `${count} prompt${count === 1 ? '' : 's'} saved for the sidebar group "${name}", which the desktop app no longer has, ` +
        `${count === 1 ? 'is' : 'are'} in ${dir.replace(/\\/g, '/')}. Move the files into this project's or the global folder to use them again.`,
    );
  }
  return out;
}

// ---- the library as a whole ----

// { where, global, project, notices }: every prompt of both levels, each list
// in the order the panel shows it.
function load(where) {
  const notices = [...(where.warnings || [])];
  const state = {
    where,
    global: readDir(dirFor(where, 'global'), 'global', notices),
    project: readDir(dirFor(where, 'project'), 'project', notices),
    notices,
  };
  notices.push(...lostGroups(where));
  // A name in both levels: the project's prompt is the one a bare name means.
  const projectNames = new Set(state.project.map((p) => p.name));
  for (const prompt of state.global) prompt.shadowed = projectNames.has(prompt.name);
  return state;
}

function all(state) {
  return [...state.project, ...state.global];
}

function describe(prompt) {
  return `${prompt.title} (${prompt.name}, ${prompt.level})`;
}

// A prompt by the name or title the user gave: exactly, ignoring case, or by
// the start of its name or title when only one matches. `level` limits it.
// `exact` takes the file name only: the panel and /ccp- commands name a prompt
// they listed, and a stale name must not reach a different prompt.
function find(state, ref, level, exact = false) {
  const wanted = String(ref || '').trim();
  if (!wanted) throw new PromptError('Which prompt? Run "list" to see them.');
  const pool = level ? state[checkLevel(level)] : all(state);
  const lower = wanted.toLowerCase();
  const slug = slugify(wanted);
  const tiers = [
    (p) => p.name === wanted || p.name === slug,
    (p) => p.title.toLowerCase() === lower,
    (p) => (slug && p.name.startsWith(slug)) || p.title.toLowerCase().startsWith(lower),
  ].slice(0, exact ? 1 : 3);
  for (const test of tiers) {
    const hits = pool.filter(test);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      // The same name at both levels: the project's wins unless a level was asked for.
      const project = hits.filter((p) => p.level === 'project');
      const names = new Set(hits.map((p) => p.name));
      if (names.size === 1 && project.length === 1) return project[0];
      throw new PromptError(`"${wanted}" matches more than one prompt: ${hits.map(describe).join('; ')}. Use the full name, or add --level.`);
    }
  }
  const have = pool.map((p) => p.name).join(', ');
  throw new PromptError(`No prompt called "${wanted}".${have ? ` There are: ${have}.` : ' There are no prompts yet.'}`);
}

// ---- placeholders ----

const PLACEHOLDERS = {
  date: 'today, as 2026-11-20',
  time: 'now, as 14:05',
  weekday: 'the day of the week',
  project: "the chat's sidebar group, or its folder's name",
  folder: "the chat's folder name",
  path: "the chat's full folder path",
  chat: "the chat's name",
};

function pad(n) {
  return String(n).padStart(2, '0');
}

function placeholderValues(where, now = new Date()) {
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    weekday: now.toLocaleDateString('en-US', { weekday: 'long' }),
    project: where.project.name,
    folder: path.basename(where.cwd) || where.cwd,
    path: where.cwd.replace(/\\/g, '/'),
    chat: where.chatTitle || '',
  };
}

// The prompt's text with {{date}}, {{project}} and the other placeholders
// filled in. A {{word}} that isn't a placeholder stays as written.
function render(where, prompt, now) {
  const values = placeholderValues(where, now);
  return prompt.body.replace(/\{\{\s*([a-z]+)\s*\}\}/gi, (whole, key) => {
    const value = values[key.toLowerCase()];
    return value === undefined ? whole : value;
  });
}

// ---- changes ----

function uniqueName(dir, wanted) {
  return !fs.existsSync(path.join(dir, `${wanted}.md`));
}

// Writes a temporary file and renames it over the prompt, so a crash never
// leaves half a file. `since` is the stamp the prompt had when it was read: if
// the file has changed since (another chat, the panel, a hand edit), nothing is
// written and the change has to be made again on the new text.
function checkUnchanged(prompt, since) {
  let now = null;
  try {
    now = stampOf(prompt.file);
  } catch {
    // gone
  }
  if (now !== since) throw new PromptError(`${describe(prompt)} was changed or removed by something else just now, so this change wasn't saved. Try again.`);
}

function write(prompt, since) {
  if (since !== undefined) checkUnchanged(prompt, since);
  fs.mkdirSync(path.dirname(prompt.file), { recursive: true });
  const temp = `${prompt.file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, fileText(prompt));
    fs.renameSync(temp, prompt.file);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}

// rename, or copy and delete when the two are on different drives.
function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.rmSync(from, { force: true });
  }
}

// <home>/trash/<time>-<level>-<name>.md: where removed prompts and the old text
// of edited ones go.
function trashPath(state, prompt) {
  const trash = path.join(state.where.home, 'trash');
  fs.mkdirSync(trash, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(trash, `${stamp}-${prompt.level}-${prompt.name}.md`);
}

function keepCopy(state, prompt) {
  fs.copyFileSync(prompt.file, trashPath(state, prompt));
}

function needText(text) {
  const body = String(text || '').replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
  if (!body) throw new PromptError('The prompt needs some text. Give it with --text, or on standard input with --stdin.');
  return body;
}

function add(state, { title, text, mode, tags, level = 'global' }) {
  const wanted = String(title || '').replace(/\s+/g, ' ').trim();
  if (!wanted) throw new PromptError('The prompt needs a title. Example: add "Review My Changes" --text "..."');
  const name = slugify(wanted);
  if (!name) throw new PromptError(`"${wanted}" has no letters or numbers to name the file with.`);
  if (RESERVED.has(name)) throw new PromptError(`"${name}" is a /prompt command word, so a prompt can't be named it. Pick another title.`);
  const dir = dirFor(state.where, level);
  if (!uniqueName(dir, name)) throw new PromptError(`There is already a ${level} prompt called ${name}. Use "edit ${name}" to change it.`);
  const prompt = {
    name,
    title: wanted,
    mode: checkMode(mode || DEFAULT_MODE),
    tags: parseTags(tags),
    order: DEFAULT_ORDER,
    body: needText(text),
    level,
    file: path.join(dir, `${name}.md`),
  };
  if (level === 'project') labelGroup(state.where);
  write(prompt);
  const note = level === 'project' && state.global.some((p) => p.name === name) ? ' It hides the global prompt with the same name here.' : '';
  return `Added ${level} prompt "${prompt.title}" (${name}), which ${prompt.mode === 'send' ? 'sends at once' : 'goes in the prompt box'}.${note}`;
}

function edit(state, ref, { title, text, mode, tags, level, exact }) {
  const prompt = find(state, ref, level, exact);
  const since = prompt.stamp;
  const changed = [];
  if (title !== undefined) {
    const next = String(title).replace(/\s+/g, ' ').trim();
    if (!next) throw new PromptError("The title can't be empty.");
    prompt.title = next;
    changed.push('title');
  }
  if (text !== undefined) {
    prompt.body = needText(text);
    changed.push('text');
  }
  if (mode !== undefined) {
    prompt.mode = checkMode(mode);
    changed.push('mode');
  }
  if (tags !== undefined) {
    prompt.tags = parseTags(tags);
    changed.push('tags');
  }
  if (!changed.length) throw new PromptError('Nothing to change. Give --title, --text, --stdin, --mode or --tags.');
  // Only the text is worth a copy: title, mode and tag changes are easy to undo.
  checkUnchanged(prompt, since);
  if (changed.includes('text')) keepCopy(state, prompt);
  write(prompt, since);
  return `Changed the ${changed.join(', ')} of ${describe(prompt)}.`;
}

function rename(state, ref, newTitle, level) {
  const prompt = find(state, ref, level);
  const since = prompt.stamp;
  const title = String(newTitle || '').replace(/\s+/g, ' ').trim();
  if (!title) throw new PromptError('What should it be called? Example: rename review "Review My Changes"');
  const name = slugify(title);
  if (!name) throw new PromptError(`"${title}" has no letters or numbers to name the file with.`);
  if (RESERVED.has(name)) throw new PromptError(`"${name}" is a /prompt command word, so a prompt can't be named it.`);
  const file = path.join(path.dirname(prompt.file), `${name}.md`);
  if (name !== prompt.name && fs.existsSync(file)) throw new PromptError(`There is already a ${prompt.level} prompt called ${name}.`);
  const old = prompt.file;
  checkUnchanged(prompt, since);
  keepCopy(state, prompt);
  prompt.title = title;
  prompt.name = name;
  prompt.file = file;
  write(prompt);
  if (old !== file) fs.rmSync(old, { force: true });
  return `Renamed it to "${title}" (${name}).`;
}

function move(state, ref, to, from) {
  const prompt = find(state, ref, from);
  checkLevel(to);
  if (prompt.level === to) throw new PromptError(`${describe(prompt)} is already a ${to} prompt.`);
  const dir = dirFor(state.where, to);
  if (!uniqueName(dir, prompt.name)) throw new PromptError(`There is already a ${to} prompt called ${prompt.name}.`);
  const old = prompt.file;
  checkUnchanged(prompt, prompt.stamp);
  prompt.level = to;
  prompt.file = path.join(dir, `${prompt.name}.md`);
  if (to === 'project') labelGroup(state.where);
  write(prompt);
  fs.rmSync(old, { force: true });
  return `Moved "${prompt.title}" to the ${to} prompts.`;
}

function remove(state, ref, level, exact = false) {
  const prompt = find(state, ref, level, exact);
  const kept = trashPath(state, prompt);
  moveFile(prompt.file, kept);
  return `Removed "${prompt.title}". A copy is in ${kept.replace(/\\/g, '/')}.`;
}

// ---- what the command line and panel show ----

function oneLine(text, max = 120) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function listText(state, { tag } = {}) {
  const want = tag ? String(tag).toLowerCase() : null;
  const lines = [];
  for (const level of LEVELS) {
    const heading = level === 'project' ? `This project (${state.where.project.name})` : 'Every chat';
    const rows = state[level].filter((p) => !want || p.tags.includes(want));
    lines.push(`${heading}: ${rows.length}`);
    for (const p of rows) {
      const tags = p.tags.length ? ` [${p.tags.join(', ')}]` : '';
      const hidden = p.shadowed ? ' (hidden here by a project prompt with the same name)' : '';
      lines.push(`  ${p.name} · ${p.mode === 'send' ? 'sends' : 'box'} · ${p.title}${tags}${hidden}`);
      lines.push(`      ${oneLine(p.body)}`);
    }
  }
  return lines.join('\n');
}

function showText(state, ref, level) {
  const p = find(state, ref, level);
  return [
    `${p.title} (${p.name}), ${p.level} prompt, ${p.mode === 'send' ? 'sends at once' : 'goes in the prompt box'}`,
    p.tags.length ? `Tags: ${p.tags.join(', ')}` : null,
    `File: ${p.file.replace(/\\/g, '/')}`,
    '',
    p.body,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

// What `list --json` prints for the panel: every prompt with a short preview,
// and the files the panel watches for changes.
function viewData(state) {
  const item = (p) => ({
    name: p.name,
    title: p.title,
    mode: p.mode,
    tags: p.tags,
    level: p.level,
    file: p.file.replace(/\\/g, '/'),
    preview: oneLine(p.body, 160),
    shadowed: Boolean(p.shadowed),
  });
  const dirs = LEVELS.map((level) => dirFor(state.where, level).replace(/\\/g, '/'));
  return {
    home: state.where.home.replace(/\\/g, '/'),
    project: { kind: state.where.project.kind, name: state.where.project.name },
    project_dir: dirs[0],
    global_dir: dirs[1],
    prompts: all(state).map(item),
    notices: state.notices,
    watch: [...dirs, ...all(state).map((p) => p.file.replace(/\\/g, '/'))],
    placeholders: Object.keys(PLACEHOLDERS),
  };
}

function placeholderText() {
  return Object.entries(PLACEHOLDERS)
    .map(([key, what]) => `  {{${key}}}  ${what}`)
    .join('\n');
}

// ---- the chat's slash commands, for recommending ones a prompt could use ----

const SOURCE_TEXT = {
  builtin: 'Built into Claude Code',
  plugin: 'From plugins',
  user: 'Your own commands and skills',
  mcp: 'From MCP servers',
};

// The commands the CC Prompt panel last saved (commands.json, written when a
// chat starts or /prompt opens), grouped by where they come from. `words`
// narrows it to commands whose name or description has every word.
function commandsText(where, words = '') {
  const file = path.join(where.home, 'commands.json');
  let commands;
  try {
    commands = JSON.parse(fs.readFileSync(file, 'utf8')).commands;
  } catch {
    return 'No list of slash commands yet. It is saved when a chat with CC Prompt starts or /prompt opens.';
  }
  if (!Array.isArray(commands)) return `${file.replace(/\\/g, '/')} has no "commands" list.`;
  const wanted = String(words).toLowerCase().split(/\s+/).filter(Boolean);
  const rows = commands.filter((c) => c && typeof c.name === 'string').filter((c) => {
    const hay = `${c.name} ${c.description || ''}`.toLowerCase();
    return wanted.every((word) => hay.includes(word));
  });
  if (!rows.length) return wanted.length ? `No slash command matches "${words}".` : 'The saved list of slash commands is empty.';
  const lines = [`Slash commands in this chat: ${rows.length}`];
  for (const source of [...Object.keys(SOURCE_TEXT), 'other']) {
    const group = rows.filter((c) => (SOURCE_TEXT[c.source] ? c.source : 'other') === source);
    if (!group.length) continue;
    lines.push('', `${SOURCE_TEXT[source] || 'Other'}:`);
    for (const c of group) {
      const from = c.plugin ? ` [${c.plugin}]` : '';
      lines.push(`  /${c.name}${from}${c.description ? ` · ${oneLine(c.description, 140)}` : ''}`);
    }
  }
  return lines.join('\n');
}

function summaryText(state) {
  const total = state.project.length + state.global.length;
  if (!total) return 'CC Prompt: no saved prompts yet · /prompt to open';
  return `CC Prompt: ${total} saved prompt${total === 1 ? '' : 's'} · /prompt to open`;
}

module.exports = {
  RESERVED,
  dirFor,
  load,
  find,
  render,
  add,
  edit,
  rename,
  move,
  remove,
  listText,
  showText,
  viewData,
  placeholderText,
  commandsText,
  summaryText,
};
