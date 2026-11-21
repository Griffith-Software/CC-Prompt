'use strict';
// The prompt library through its command line: adding, finding, changing,
// removing, the two levels, placeholders and hand-written files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { world, desktopChat, write, read, exists, cli, ok } = require('./helpers');

test('add saves a prompt file with a front matter header, and list shows it', (t) => {
  const w = world(t);
  const said = ok(w, ['add', 'Review My Changes', '--text', 'Look over what changed today.', '--tags', 'Git, review']);
  assert.match(said, /Added global prompt "Review My Changes" \(review-my-changes\), which goes in the prompt box\./);
  const file = read(path.join(w.globalDir, 'review-my-changes.md'));
  assert.equal(file, '---\ntitle: Review My Changes\nmode: box\ntags: git, review\n---\n\nLook over what changed today.\n');
  const list = ok(w, ['list']);
  assert.match(list, /Every chat: 1\n  review-my-changes · box · Review My Changes \[git, review\]\n      Look over what changed today\./);
  assert.match(list, /This project \(My Project\): 0/);
});

test('the default mode is box, and send is kept when asked for', (t) => {
  const w = world(t);
  ok(w, ['add', 'Quick One', '--text', 'hi', '--mode', 'send']);
  assert.match(read(path.join(w.globalDir, 'quick-one.md')), /^mode: send$/m);
  const json = JSON.parse(ok(w, ['render', 'quick-one', '--json']));
  assert.equal(json.mode, 'send');
  assert.equal(cli(w, ['add', 'Bad', '--text', 'x', '--mode', 'later']).code, 1);
});

test('text can come from standard input, multi-line and untouched', (t) => {
  const w = world(t);
  const text = 'First line\n\n  - an indented point\nLast line';
  ok(w, ['add', 'Long One', '--stdin'], { input: `${text}\n` });
  assert.equal(ok(w, ['render', 'long-one']), text);
});

test('add refuses a missing title or text, a duplicate and a command word', (t) => {
  const w = world(t);
  assert.match(cli(w, ['add', '--text', 'x']).err, /needs a title/);
  assert.match(cli(w, ['add', 'Empty']).err, /needs some text/);
  ok(w, ['add', 'Same', '--text', 'a']);
  assert.match(cli(w, ['add', 'Same', '--text', 'b']).err, /There is already a global prompt called same/);
  assert.match(cli(w, ['add', 'List', '--text', 'x']).err, /command word/);
  assert.match(cli(w, ['add', '???', '--text', 'x']).err, /no letters or numbers/);
});

test('a prompt is found by name, title, or the start of either, and ambiguity is explained', (t) => {
  const w = world(t);
  ok(w, ['add', 'Review My Changes', '--text', 'A']);
  ok(w, ['add', 'Review The Plan', '--text', 'B']);
  assert.equal(ok(w, ['render', 'review-my-changes']), 'A');
  assert.equal(ok(w, ['render', 'Review My Changes']), 'A');
  assert.equal(ok(w, ['render', 'review my']), 'A');
  const r = cli(w, ['render', 'review']);
  assert.equal(r.code, 1);
  assert.match(r.err, /matches more than one prompt/);
  const missing = cli(w, ['render', 'nothing-here']);
  assert.match(missing.err, /^Error: No prompt called "nothing-here"\. There are: review-my-changes, review-the-plan\.$/);
});

test('project prompts live in the folder for a chat with no sidebar group', (t) => {
  const w = world(t);
  ok(w, ['add', 'Project Only', '--text', 'P', '--level', 'project']);
  assert.ok(exists(path.join(w.folderDir, 'project-only.md')));
  assert.ok(!exists(path.join(w.globalDir, 'project-only.md')));
  assert.match(ok(w, ['list']), /This project \(My Project\): 1\n  project-only/);
});

test('project prompts for a chat in a sidebar group live by the group id, and follow a rename', (t) => {
  const w = world(t);
  desktopChat(w, { group: 'cg-apps' });
  ok(w, ['add', 'Group Prompt', '--text', 'G', '--level', 'project']);
  const dir = path.join(w.home, 'projects', 'cg-apps');
  assert.ok(exists(path.join(dir, 'group-prompt.md')));
  assert.deepEqual(JSON.parse(read(path.join(dir, '_group.json'))), { id: 'cg-apps', name: 'Apps' });
  assert.match(ok(w, ['list']), /This project \(Apps\): 1/);
  // The app renames the group: the prompts stay.
  const config = path.join(w.desktop, 'claude_desktop_config.json');
  write(config, read(config).replace('"Apps"', '"Websites"'));
  assert.match(ok(w, ['list']), /This project \(Websites\): 1\n {2}group-prompt/);
  // Another chat in the same group sees them, in whatever folder it runs.
  const other = path.join(w.base, 'Elsewhere');
  fs.mkdirSync(other);
  const second = 'aaaaaaaa-0000-0000-0000-000000000000';
  const dirs = path.join(w.desktop, 'claude-code-sessions', 'acct', 'org');
  write(path.join(dirs, 'local_2.json'), JSON.stringify({ sessionId: 'local_2', cliSessionId: second, title: null }));
  const scope = JSON.parse(read(config));
  scope.preferences.epitaxyPrefs['dframe-group-scopes']['acct/org'].assignments['code:local_2'] = 'cg-apps';
  write(config, JSON.stringify(scope));
  assert.match(ok(w, ['list'], { session: second, root: other }), /group-prompt/);
});

test('a project prompt wins a bare name, and --level picks the other one', (t) => {
  const w = world(t);
  ok(w, ['add', 'Shared Name', '--text', 'global one']);
  ok(w, ['add', 'Shared Name', '--text', 'project one', '--level', 'project']);
  assert.equal(ok(w, ['render', 'shared-name']), 'project one');
  assert.equal(ok(w, ['render', 'shared-name', '--level', 'global']), 'global one');
  assert.match(ok(w, ['list']), /hidden here by a project prompt with the same name/);
  const view = JSON.parse(ok(w, ['list', '--json']));
  assert.deepEqual(view.prompts.map((p) => `${p.level}/${p.name}`), ['project/shared-name', 'global/shared-name']);
  assert.equal(view.prompts[1].shadowed, true);
});

test('edit changes the text, mode, tags and title and keeps the rest', (t) => {
  const w = world(t);
  ok(w, ['add', 'Plan It', '--text', 'old', '--tags', 'a']);
  ok(w, ['edit', 'plan-it', '--text', 'new text', '--mode', 'send']);
  ok(w, ['edit', 'plan-it', '--tags', 'b,c', '--title', 'Plan It Well']);
  const file = read(path.join(w.globalDir, 'plan-it.md'));
  assert.equal(file, '---\ntitle: Plan It Well\nmode: send\ntags: b, c\n---\n\nnew text\n');
  assert.match(cli(w, ['edit', 'plan-it']).err, /Nothing to change/);
});

test('rename moves the file to match the new title', (t) => {
  const w = world(t);
  ok(w, ['add', 'Old Name', '--text', 'x']);
  ok(w, ['add', 'Taken', '--text', 'y']);
  ok(w, ['rename', 'old-name', 'New', 'Name']);
  assert.ok(!exists(path.join(w.globalDir, 'old-name.md')));
  assert.match(read(path.join(w.globalDir, 'new-name.md')), /^title: New Name$/m);
  assert.match(cli(w, ['rename', 'new-name', 'Taken']).err, /already a global prompt called taken/);
});

test('move sends a prompt between levels, and refuses a clash', (t) => {
  const w = world(t);
  ok(w, ['add', 'Mover', '--text', 'x']);
  ok(w, ['move', 'mover', '--to', 'project']);
  assert.ok(exists(path.join(w.folderDir, 'mover.md')));
  assert.ok(!exists(path.join(w.globalDir, 'mover.md')));
  assert.match(cli(w, ['move', 'mover', '--to', 'project']).err, /already a project prompt/);
  ok(w, ['add', 'Mover', '--text', 'y']);
  assert.match(cli(w, ['move', 'mover', '--to', 'global', '--level', 'project']).err, /already a global prompt called mover/);
});

test('remove keeps a copy in the trash folder', (t) => {
  const w = world(t);
  ok(w, ['add', 'Gone Soon', '--text', 'keep me somewhere']);
  const said = ok(w, ['remove', 'gone-soon']);
  assert.match(said, /Removed "Gone Soon"\. A copy is in .*\/trash\//);
  assert.ok(!exists(path.join(w.globalDir, 'gone-soon.md')));
  const [kept] = fs.readdirSync(path.join(w.home, 'trash'));
  assert.match(kept, /-global-gone-soon\.md$/);
  assert.match(read(path.join(w.home, 'trash', kept)), /keep me somewhere/);
});

test('placeholders are filled in, and unknown ones are left alone', (t) => {
  const w = world(t);
  desktopChat(w, { title: 'Fix Login Bug', group: 'cg-apps' });
  ok(w, ['add', 'Daily', '--text', 'On {{date}} ({{weekday}}) at {{ time }} in {{project}} / {{folder}} / {{chat}}: {{whatever}} {{path}}']);
  const text = ok(w, ['render', 'daily']);
  assert.match(text, /^On \d{4}-\d\d-\d\d \((Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\) at \d\d:\d\d in Apps \/ My Project \/ Fix Login Bug: \{\{whatever\}\} .*My Project$/);
});

test('hand-written files work: no front matter, odd mode, order and a stray file', (t) => {
  const w = world(t);
  write(path.join(w.globalDir, 'plain-note.md'), 'Just the text, no header.\n');
  write(path.join(w.globalDir, 'second.md'), '---\ntitle: Second One\nmode: later\norder: 5\n---\nBody two\n');
  write(path.join(w.globalDir, 'first.md'), '---\r\ntitle: First One\r\norder: 1\r\n---\r\nBody one\r\n');
  write(path.join(w.globalDir, '_ignored.md'), 'no');
  write(path.join(w.globalDir, 'notes.txt'), 'no');
  const out = ok(w, ['list']);
  assert.match(out, /Note: second\.md has mode "later"/);
  const names = JSON.parse(ok(w, ['list', '--json'])).prompts.map((p) => p.name);
  assert.deepEqual(names, ['first', 'second', 'plain-note']);
  assert.equal(ok(w, ['render', 'plain-note']), 'Just the text, no header.');
  assert.equal(ok(w, ['render', 'first']), 'Body one');
  assert.match(ok(w, ['show', 'plain-note']), /^Plain Note \(plain-note\), global prompt, goes in the prompt box\n/);
});

test('list --json carries what the panel needs, with forward slashes', (t) => {
  const w = world(t);
  ok(w, ['add', 'One', '--text', 'a '.repeat(200)]);
  const view = JSON.parse(ok(w, ['list', '--json']));
  assert.equal(view.project.name, 'My Project');
  assert.ok(view.prompts[0].preview.length <= 160 && view.prompts[0].preview.endsWith('…'));
  assert.ok(!view.global_dir.includes('\\'));
  assert.ok(view.watch.includes(view.global_dir) && view.watch.includes(view.prompts[0].file));
  assert.deepEqual(view.placeholders, ['date', 'time', 'weekday', 'project', 'folder', 'path', 'chat']);
});

test('where, help and unknown commands', (t) => {
  const w = world(t);
  assert.match(ok(w, ['where']), /Global prompts: .*home\/prompts/);
  assert.match(ok(w, ['--help']), /Placeholders, filled in/);
  assert.match(cli(w, ['frobnicate']).err, /Unknown command "frobnicate"/);
  assert.match(cli(w, ['list', '--bogus']).err, /Unknown option --bogus/);
  assert.match(cli(w, ['list'], { session: '../bad' }).err, /isn't a valid chat session ID/);
});

test('a # inside a title or tag is kept, a # after a space is a comment, and quoted values round-trip', (t) => {
  const w = world(t);
  write(path.join(w.globalDir, 'csharp.md'), '---\ntitle: C# Review\ntags: c#, f#   # languages\nmode: box # the default\n---\nLook at the C# code.\n');
  const [item] = JSON.parse(ok(w, ['list', '--json'])).prompts;
  assert.equal(item.title, 'C# Review');
  assert.deepEqual(item.tags, ['c#', 'f#']);
  // A change rewrites the file; the title survives it.
  ok(w, ['edit', 'csharp', '--mode', 'send']);
  assert.equal(JSON.parse(ok(w, ['list', '--json'])).prompts[0].title, 'C# Review');
  ok(w, ['add', 'Fix', '--text', 'x', '--title', 'Fix #12 Now']);
  assert.match(read(path.join(w.globalDir, 'fix-12-now.md')), /^title: "Fix #12 Now"$/m);
  assert.equal(JSON.parse(ok(w, ['list', '--json'])).prompts.find((p) => p.name === 'fix-12-now').title, 'Fix #12 Now');
});

test('front-matter lines the tool does not use are kept through a change', (t) => {
  const w = world(t);
  write(path.join(w.globalDir, 'kept.md'), '---\ntitle: Kept\nauthor: me\n# a note\nmode: box\n---\nBody\n');
  ok(w, ['edit', 'kept', '--tags', 'x']);
  const file = read(path.join(w.globalDir, 'kept.md'));
  assert.match(file, /^author: me$/m);
  assert.match(file, /^# a note$/m);
  assert.match(file, /^tags: x$/m);
});

test('--exact takes the file name only, so a stale name never reaches another prompt', (t) => {
  const w = world(t);
  ok(w, ['add', 'Summarize Week', '--text', 'week', '--mode', 'send']);
  assert.equal(ok(w, ['render', 'summarize']), 'week'); // typed by a person: the start of a name is fine
  assert.match(cli(w, ['render', 'summarize', '--exact']).err, /No prompt called "summarize"/);
  assert.match(cli(w, ['remove', 'summarize', '--exact']).err, /No prompt called/);
  assert.match(cli(w, ['edit', 'summarize', '--exact', '--mode', 'box']).err, /No prompt called/);
  assert.equal(ok(w, ['render', 'summarize-week', '--exact']), 'week');
  assert.ok(exists(path.join(w.globalDir, 'summarize-week.md')));
});

test('changing the text or renaming keeps a copy of the old file in the trash folder', (t) => {
  const w = world(t);
  ok(w, ['add', 'Draft', '--text', 'first version']);
  ok(w, ['edit', 'draft', '--text', 'second version']);
  ok(w, ['edit', 'draft', '--mode', 'send']); // no copy for a mode change
  ok(w, ['rename', 'draft', 'Final']);
  const trash = path.join(w.home, 'trash');
  const kept = fs.readdirSync(trash).map((name) => read(path.join(trash, name)));
  assert.equal(kept.length, 2);
  assert.ok(kept.some((text) => text.includes('first version')));
  assert.ok(kept.some((text) => text.includes('second version') && /title: Draft/.test(text)));
  assert.deepEqual(fs.readdirSync(w.globalDir), ['final.md'], 'no temporary files left');
});

test('a change to a prompt that changed since it was read is refused, not overwritten', (t) => {
  const w = world(t);
  ok(w, ['add', 'Busy', '--text', 'one']);
  const { resolve } = require('../scripts/lib/where');
  const library = require('../scripts/lib/library');
  const where = resolve({ cwd: w.root, env: { ...process.env, ...w.env } });
  const state = library.load(where);
  // Another chat changes it after this one read it.
  const file = path.join(w.globalDir, 'busy.md');
  write(file, read(file).replace('one', 'two, from the other chat'));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.throws(() => library.edit(state, 'busy', { text: 'three' }), /changed or removed by something else/);
  assert.match(read(file), /two, from the other chat/);
});

test('remove still works when the trash folder is on another drive', (t) => {
  const w = world(t);
  ok(w, ['add', 'Far Away', '--text', 'x']);
  const { resolve } = require('../scripts/lib/where');
  const library = require('../scripts/lib/library');
  const state = library.load(resolve({ cwd: w.root, env: { ...process.env, ...w.env } }));
  const real = fs.renameSync;
  fs.renameSync = () => {
    throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
  };
  try {
    assert.match(library.remove(state, 'far-away'), /Removed "Far Away"/);
  } finally {
    fs.renameSync = real;
  }
  assert.ok(!exists(path.join(w.globalDir, 'far-away.md')));
  assert.equal(fs.readdirSync(path.join(w.home, 'trash')).length, 1);
});

test('prompts of a sidebar group the app no longer has are pointed out, not lost', (t) => {
  const w = world(t);
  desktopChat(w, { group: 'cg-apps' });
  ok(w, ['add', 'Group Prompt', '--text', 'G', '--level', 'project']);
  assert.doesNotMatch(ok(w, ['list']), /no longer has/);
  // The group is deleted in the app: the chat is in no group now.
  const config = path.join(w.desktop, 'claude_desktop_config.json');
  write(config, read(config).replace('"cg-apps"', '"cg-other"'));
  const list = ok(w, ['list']);
  assert.match(list, /This project \(My Project\): 0/);
  assert.match(list, /Note: 1 prompt saved for the sidebar group "Apps", which the desktop app no longer has, is in .*\/projects\/cg-apps\./);
  // A group of another account or organization in the app isn't taken for a deleted one.
  const withOther = JSON.parse(read(config));
  withOther.preferences.epitaxyPrefs['dframe-group-scopes']['acct2/org2'] = { groups: [{ id: 'cg-apps', name: 'Apps' }], assignments: {} };
  write(config, JSON.stringify(withOther));
  assert.doesNotMatch(ok(w, ['list']), /no longer has/);
  // Outside the desktop app the groups aren't known, so nothing is said.
  assert.doesNotMatch(ok(w, ['list'], { session: null }), /no longer has/);
});

test('a change prints its result first and any notes after, since the panel shows the first line', (t) => {
  const w = world(t);
  write(path.join(w.globalDir, 'odd.md'), '---\nmode: later\n---\nx\n');
  const lines = ok(w, ['add', 'Fresh', '--text', 'y']).split('\n');
  assert.match(lines[0], /^Added global prompt "Fresh"/);
  assert.match(lines[1], /^Note: odd\.md has mode "later"/);
  assert.match(ok(w, ['edit', 'fresh', '--mode', 'send']).split('\n')[0], /^Changed the mode/);
});

test('commands lists the slash commands the panel saved, grouped, and narrows by words', (t) => {
  const w = world(t);
  assert.match(ok(w, ['commands']), /^No list of slash commands yet\./);
  write(
    path.join(w.home, 'commands.json'),
    JSON.stringify({
      commands: [
        { name: 'code-review', description: 'Review the current diff or a PR for bugs and cleanups', source: 'builtin' },
        { name: 'compact', description: 'Clear history but keep a summary', source: 'builtin' },
        { name: 'repo', description: 'Search the shared repo', source: 'plugin', plugin: 'cc-repo' },
        { name: 'deploy', description: 'My deploy steps', source: 'user' },
      ],
    }),
  );
  const all = ok(w, ['commands']);
  assert.match(all, /^Slash commands in this chat: 4\n\nBuilt into Claude Code:\n {2}\/code-review · Review the current diff/);
  assert.match(all, /From plugins:\n {2}\/repo \[cc-repo\] · Search the shared repo/);
  assert.match(all, /Your own commands and skills:\n {2}\/deploy · My deploy steps/);
  const narrowed = ok(w, ['commands', 'review', 'bugs']);
  assert.match(narrowed, /Slash commands in this chat: 1\n/);
  assert.match(ok(w, ['commands', 'nothing-like-this']), /No slash command matches "nothing-like-this"\./);
  assert.match(cli(w, ['add', 'Commands', '--text', 'x']).err, /command word/);
});
