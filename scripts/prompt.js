#!/usr/bin/env node
'use strict';
// CC Prompt command line. Claude runs this for /prompt (see skills/prompt/SKILL.md)
// and the panel runs it for its own work; people can run it too. Every command
// re-reads the prompt files first.
//
//   node prompt.js [--root DIR] [--session ID] <command> [args]

const fs = require('node:fs');
const path = require('node:path');
const { resolve, PromptError } = require('./lib/where');
const library = require('./lib/library');

const HELP = `CC Prompt: a list of saved prompts you can put in, or send to, any Claude Code chat.

Usage: node prompt.js [--root DIR] [--session ID] <command> [args]

Looking:
  list                          every prompt: this project's, then every chat's
      --tag <tag>               ...with this tag
  show <name>                   one prompt's text and file
  render <name>                 the text with {{date}}, {{project}} and the other placeholders filled in
      --json                    ...as { name, title, mode, text }
  where                         which folders this chat's prompts are in
  commands [words]              the slash commands this chat has, to recommend ones a prompt could use

Changing:
  add <title> --text <prompt>   save a prompt (--stdin reads the text from standard input)
      --level global|project    every chat (the default) or this chat's project only
      --mode box|send           put it in the prompt box (the default) or send it at once
      --tags a,b                words to find it by
  edit <name>                   change a prompt: --title, --text or --stdin, --mode, --tags
  rename <name> <new title>     new title, and the file is renamed to match
  move <name> --to global|project
  remove <name>                 take a prompt out (a copy goes to the trash folder)

Add --level to any of these when a project prompt and a global one share a name.
--exact takes the file name only (no title or start-of-name match).

Placeholders, filled in when a prompt is put in the box or sent:
${library.placeholderText()}

--root is the chat's folder (default: $CLAUDE_PROJECT_DIR, then the current
folder). --session is the chat's session ID, used to find its sidebar group.
For the CC Prompt panel: list --json prints the prompts as data.`;

const VALUE_OPTIONS = new Set(['root', 'session', 'level', 'mode', 'tags', 'tag', 'text', 'title', 'to']);
const FLAG_OPTIONS = new Set(['stdin', 'help', 'json', 'exact']);

function parseArgs(argv) {
  const opts = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      words.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '-h') {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      words.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (FLAG_OPTIONS.has(key)) {
      opts[key] = true;
    } else if (VALUE_OPTIONS.has(key)) {
      const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
      if (value === undefined) throw new PromptError(`--${key} needs a value.`);
      opts[key] = value;
    } else {
      throw new PromptError(`Unknown option --${key}. Run with --help for usage.`);
    }
  }
  return { opts, words };
}

function slash(p) {
  return p.split(path.sep).join('/');
}

// The command line Claude should use in this chat, with absolute paths so it
// works from any folder and without node on PATH.
function commandPrefix(root, sessionId) {
  const parts = [`"${slash(process.execPath)}"`, `"${slash(path.join(__dirname, 'prompt.js'))}"`];
  parts.push(`--root "${slash(root)}"`);
  if (sessionId) parts.push(`--session ${sessionId}`);
  return parts.join(' ');
}

function needName(name, example) {
  if (!name) throw new PromptError(`Which prompt? Example: ${example}`);
  return name;
}

function run(argv, env = process.env) {
  const { opts, words } = parseArgs(argv);
  const [command = 'list', ...rest] = words;
  if (opts.help || command === 'help') return HELP;

  const where = resolve({
    sessionId: opts.session || null,
    cwd: opts.root || env.CLAUDE_PROJECT_DIR || process.cwd(),
    env,
  });
  const state = library.load(where);
  const notes = state.notices.map((notice) => `Note: ${notice}`);
  // The result first: the panel shows the first line as its message.
  const withNotes = (text) => [text, ...notes].join('\n');
  const level = opts.level;
  const exact = Boolean(opts.exact);
  const textFrom = () => (opts.stdin ? fs.readFileSync(0, 'utf8') : opts.text);

  switch (command) {
    case 'list':
    case 'ls':
    case 'reload':
      return opts.json ? JSON.stringify(library.viewData(state)) : withNotes(library.listText(state, { tag: opts.tag }));
    case 'show':
      return library.showText(state, needName(rest[0], 'show review-my-changes'), level);
    case 'render': {
      const prompt = library.find(state, needName(rest[0], 'render review-my-changes'), level, exact);
      const text = library.render(where, prompt);
      return opts.json ? JSON.stringify({ name: prompt.name, title: prompt.title, mode: prompt.mode, level: prompt.level, text }) : text;
    }
    case 'where':
      return [
        `This chat's project: ${where.project.name} (${where.project.kind === 'group' ? 'sidebar group' : 'folder'})`,
        `Project prompts: ${slash(library.dirFor(where, 'project'))}`,
        `Global prompts: ${slash(library.dirFor(where, 'global'))}`,
        ...notes,
      ].join('\n');
    case 'commands':
      return library.commandsText(where, rest.join(' '));
    case 'add':
    case 'new': {
      const title = opts.title || rest.join(' ');
      return withNotes(library.add(state, { title, text: textFrom(), mode: opts.mode, tags: opts.tags, level: level || 'global' }));
    }
    case 'edit': {
      const ref = needName(rest[0], 'edit review-my-changes --text "..."');
      return withNotes(library.edit(state, ref, { title: opts.title, text: textFrom(), mode: opts.mode, tags: opts.tags, level, exact }));
    }
    case 'rename':
      return withNotes(library.rename(state, needName(rest[0], 'rename review "Review My Changes"'), rest.slice(1).join(' '), level));
    case 'move':
      return withNotes(library.move(state, needName(rest[0], 'move review --to project'), opts.to || rest[1], level));
    case 'remove':
    case 'rm':
    case 'delete':
      return library.remove(state, needName(rest[0], 'remove review-my-changes'), level, exact);
    default:
      throw new PromptError(`Unknown command "${command}". Run with --help for usage.`);
  }
}

function main() {
  try {
    process.stdout.write(`${run(process.argv.slice(2))}\n`);
  } catch (err) {
    // A file the system refused (locked by an editor, no permission) is said
    // plainly too; only a fault in this tool gets its stack trace.
    const plain = err instanceof PromptError || (err && typeof err.code === 'string' && err.syscall);
    process.stderr.write(`Error: ${plain ? err.message : err.stack}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { commandPrefix, run };
