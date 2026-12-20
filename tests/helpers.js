'use strict';
// Shared test helpers. Every test gets its own throwaway "world": a project
// folder, a prompt home, a fake desktop app and a fake Claude config folder,
// so nothing ever touches the real ~/.claude or desktop app settings.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PLUGIN = path.resolve(__dirname, '..');
const CLI = path.join(PLUGIN, 'scripts', 'prompt.js');
const SESSION_START = path.join(PLUGIN, 'scripts', 'session-start.js');
const CHAT_NAME = path.join(PLUGIN, 'scripts', 'chat-name.js');
const SESSION = '11111111-2222-3333-4444-555555555555';

function world(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-prompt-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const w = {
    base,
    root: path.join(base, 'My Project'),
    home: path.join(base, 'home'),
    desktop: path.join(base, 'desktop'),
    claude: path.join(base, 'claude'),
  };
  fs.mkdirSync(w.root, { recursive: true });
  w.env = {
    CC_PROMPT_HOME: w.home,
    CC_PROMPT_DESKTOP_DIR: w.desktop,
    CLAUDE_CONFIG_DIR: w.claude,
    CLAUDE_PROJECT_DIR: '',
    // Tests run from a desktop app chat would otherwise inherit these and
    // look at the real app.
    CLAUDE_CODE_ENTRYPOINT: '',
    CLAUDE_CODE_EXECPATH: '',
    CLAUDE_CODE_HOST_SESSION_ID: '',
    CLAUDE_CODE_SESSION_ID: '',
  };
  w.globalDir = path.join(w.home, 'prompts');
  w.folderDir = path.join(w.root, '.claude', 'cc-prompt');
  return w;
}

// Makes the chat a desktop app chat with this name, filed under `group`.
function desktopChat(w, { sessionId = SESSION, local = 'local_1', title = null, group = null } = {}) {
  const dir = path.join(w.desktop, 'claude-code-sessions', 'acct', 'org');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${local}.json`), JSON.stringify({ sessionId: local, cliSessionId: sessionId, title }));
  const scope = { groups: [{ id: 'cg-apps', name: 'Apps' }], assignments: {} };
  if (group) scope.assignments[`code:${local}`] = group;
  fs.writeFileSync(
    path.join(w.desktop, 'claude_desktop_config.json'),
    JSON.stringify({ preferences: { epitaxyPrefs: { 'dframe-group-scopes': { 'acct/org': scope } } } }),
  );
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function exists(file) {
  return fs.existsSync(file);
}

function run(script, args, w, { input, env } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...w.env, ...env },
  });
  return { code: result.status, out: result.stdout.trim(), err: result.stderr.trim() };
}

function cli(w, args, { input, session = SESSION, root = w.root, env } = {}) {
  const base = ['--root', root];
  if (session) base.push('--session', session);
  return run(CLI, [...base, ...args], w, { input, env });
}

// Runs a command that must succeed and returns what it printed.
function ok(w, args, opts) {
  const r = cli(w, args, opts);
  if (r.code !== 0) throw new Error(`prompt.js ${args.join(' ')} failed: ${r.err}`);
  return r.out;
}

// Runs a hook script with JSON input and returns its parsed output.
function hook(script, w, input, env) {
  const r = run(script, [], w, { input: typeof input === 'string' ? input : JSON.stringify(input), env });
  if (r.code !== 0) throw new Error(`hook exited ${r.code}: ${r.err}`);
  return r.out ? JSON.parse(r.out) : null;
}

module.exports = { PLUGIN, CLI, SESSION_START, CHAT_NAME, SESSION, world, desktopChat, write, read, exists, cli, ok, hook };
