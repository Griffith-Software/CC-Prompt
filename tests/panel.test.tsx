// Tests for the CC Prompt panel (hooks/panel.tsx), run by Claude Code's own
// plugin test runner: claude plugin test <CCPrompt folder>
// The prompt command line is faked with a process.run hook, and the prompt box
// with prompt.read / prompt.fill / prompt.submit hooks, so these never read or
// change real prompts or a real chat.
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const VIEW = {
  home: 'C:/x/cc-prompt',
  project: { kind: 'group', name: 'Apps' },
  project_dir: 'C:/x/cc-prompt/projects/cg-apps',
  global_dir: 'C:/x/cc-prompt/prompts',
  prompts: [
    { name: 'deploy-check', title: 'Deploy Check', mode: 'send', tags: ['release'], level: 'project', file: 'C:/x/cc-prompt/projects/cg-apps/deploy-check.md', preview: 'Check the deploy is healthy', shadowed: false },
    { name: 'review-my-changes', title: 'Review My Changes', mode: 'box', tags: ['git', 'review'], level: 'global', file: 'C:/x/cc-prompt/prompts/review-my-changes.md', preview: 'Look at what changed in {{project}} today', shadowed: false },
    { name: 'summarize', title: 'Summarize', mode: 'box', tags: [], level: 'global', file: 'C:/x/cc-prompt/prompts/summarize.md', preview: 'Summarize this chat in five lines', shadowed: false },
  ],
  notices: ['second.md has mode "later", so it is treated as box.'],
  watch: [],
  placeholders: ['date', 'time', 'weekday', 'project', 'folder', 'path', 'chat'],
}

const TEXTS: Record<string, { title: string; mode: string; text: string }> = {
  'deploy-check': { title: 'Deploy Check', mode: 'send', text: 'Check the deploy is healthy' },
  'review-my-changes': { title: 'Review My Changes', mode: 'box', text: 'Look at what changed in Apps today' },
  summarize: { title: 'Summarize', mode: 'box', text: 'Summarize this chat in five lines' },
}

const PANE = {
  component: 'Pane',
  requestId: 'cc-prompt',
  props: {
    title: 'CC Prompt',
    isFocused: false,
    bodyColumns: 70,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

// A slash command as typed; the engine fills in where it came from.
function slash($: Engine, command: string, args: string) {
  return $.command.run({ command, args } as Parameters<Engine['command']['run']>[0])
}

// What the panel put in the status bar, oldest first.
const statusLines: (string | undefined)[] = []
const toasts: string[] = []
const registrations: { name: string; description?: string }[] = []

// How many sends to turn away before taking one. (The test kit hands the panel
// a thrown error as "no implementation", so the engine's own "would wait on the
// turn" refusal, the one the panel retries, can't be faked here.)
let busySends = 0

type Fills = { text: string; mode?: string }[]
type Subs = { text: string; asUser?: true }[]

function world(on: On, box = '', fills: Fills = [], subs: Subs = []) {
  mock.store(on)
  on('session.root', async () => ({ value: 'C:/Projects/Site' }))
  on('session.id', async () => ({ value: 'test-session' }))
  on('ui.open', async () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.status', async (_$, e) => {
    statusLines.push(e.text)
    return { value: undefined }
  })
  on('command.register', async (_$, e) => {
    registrations.push({ name: e.name, description: e.description })
    return { value: { command: e.name } }
  })
  on('prompt.read', async () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', async (_$, e) => {
    fills.push({ text: e.text, mode: e.mode })
    return { isFilled: true as const }
  })
  on('prompt.submit', async (_$, e) => {
    // A send made while the chat is still busy is turned away.
    if (busySends > 0) {
      busySends -= 1
      throw new Error("the turn was interrupted")
    }
    subs.push({ text: e.text, asUser: (e.origin as { asUser?: true } | undefined)?.asUser })
    return { text: e.text }
  })
}

// What the panel gave the command line on standard input, oldest first.
const stdins: string[] = []

function fakeCli(on: On, runs: string[][], data: object = VIEW) {
  on('process.run', async (_$, e) => {
    runs.push([...e.argv])
    if (typeof e.init?.stdin === 'string') stdins.push(e.init.stdin)
    const args = e.argv
    let stdout = 'Done.\n'
    let stderr = ''
    let exitCode = 0
    if (args.includes('list')) stdout = JSON.stringify(data)
    else if (args.includes('render')) {
      const ref = args[args.indexOf('render') + 1] ?? ''
      const found = TEXTS[ref]
      if (found) stdout = JSON.stringify(found)
      else {
        exitCode = 1
        stderr = `Error: No prompt called "${ref}". There are: deploy-check.`
      }
    }
    return { value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

async function open($: Engine, on: On, opts: { box?: string; fills?: Fills; subs?: Subs; runs?: string[][]; data?: object } = {}) {
  toasts.length = 0
  world(on, opts.box, opts.fills, opts.subs)
  fakeCli(on, opts.runs ?? [], opts.data)
  await slash($, 'prompt', '')
  return $.ui.mount({ plugin: 'cc-prompt', surface: 'desktop', ...PANE })
}

test('the panel lists this project first, then every chat, with hotkeys on the first nine', async ($, on) => {
  const runs: string[][] = []
  const ui = await open($, on, { runs })
  expect(await ui.find({ text: 'This Project (Apps) · 1' })).toBeDefined()
  expect(await ui.find({ text: 'Every Chat · 2' })).toBeDefined()
  expect(await ui.find({ text: 'Check the deploy is healthy' })).toBeDefined()
  expect(await ui.find({ text: '/ccp-review-my-changes · git, review' })).toBeDefined()
  expect(await ui.find({ text: '/ccp-summarize' })).toBeDefined()
  expect(await ui.find({ text: /Note: second\.md has mode "later"/ })).toBeDefined()
  expect((await ui.find({ key: 'use-project-deploy-check' }))?.props).toEqual(expect.objectContaining({ hotkey: '1', label: 'Send' }))
  expect((await ui.find({ key: 'use-global-review-my-changes' }))?.props).toEqual(expect.objectContaining({ hotkey: '2', label: 'Put in Box' }))
  expect((await ui.find({ key: 'use-global-summarize' }))?.props.hotkey).toBe('3')
  expect((await ui.find({ key: 'item-global-summarize' }))?.props).toEqual(expect.objectContaining({ borderStyle: 'round' }))
  expect(await ui.find({ text: /Placeholders filled in when a prompt is used: \{\{date\}\} \{\{time\}\}/ })).toBeDefined()
  const list = runs.find(argv => argv.includes('list'))
  expect(list).toEqual(expect.arrayContaining(['list', '--json', '--session', 'test-session']))
  await ui.unmount()
})

test('folder and file links keep a #, ? or brackets in a path as part of the path', async ($, on) => {
  const dir = 'C:/Work/C# (old)/what?'
  const ui = await open($, on, { data: { ...VIEW, project_dir: dir } })
  const link = (await ui.find({ key: 'folder-project' }))?.props.text
  expect(link).toBe('[open folder](file:///C:/Work/C%23%20%28old%29/what%3F)')
  expect((await ui.find({ key: 'open-global-summarize' }))?.props.text).toBe('[open](file:///C:/x/cc-prompt/prompts/summarize.md)')
  await ui.unmount()
})

test('button rows wrap in a narrow pane instead of running off the edge', async ($, on) => {
  const ui = await open($, on)
  expect((await ui.find({ key: 'buttons-global-summarize' }))?.props.flexWrap).toBe('wrap')
  expect((await ui.find({ key: 'save-buttons' }))?.props.flexWrap).toBe('wrap')
  await ui.unmount()
})

test('a prompt set to Put in Box fills the empty prompt box, replacing nothing', async ($, on) => {
  const fills: Fills = []
  const subs: Subs = []
  const ui = await open($, on, { fills, subs })
  await ui.press({ key: 'use-global-review-my-changes' })
  expect(fills).toEqual([{ text: 'Look at what changed in Apps today', mode: 'replace' }])
  expect(subs).toEqual([])
  expect(toasts.at(-1)).toBe('Put "Review My Changes" in the prompt box.')
  await ui.unmount()
})

test('a prompt put in the box after something was typed is added after it', async ($, on) => {
  const fills: Fills = []
  const ui = await open($, on, { box: 'my own draft', fills })
  await ui.press({ key: 'use-global-summarize' })
  expect(fills).toEqual([{ text: '\n\nSummarize this chat in five lines', mode: 'append' }])
  await ui.unmount()
})

test('a prompt set to Send is sent as the person\'s own words, and never touches the box', async ($, on) => {
  const fills: Fills = []
  const subs: Subs = []
  const ui = await open($, on, { fills, subs })
  await ui.press({ key: 'use-project-deploy-check' })
  expect(subs).toEqual([{ text: 'Check the deploy is healthy', asUser: true }])
  expect(fills).toEqual([])
  expect(toasts.at(-1)).toBe('Sent "Deploy Check".')
  await ui.unmount()
})

test('the second button does the other thing, once', async ($, on) => {
  const fills: Fills = []
  const subs: Subs = []
  const ui = await open($, on, { fills, subs })
  expect((await ui.find({ key: 'other-global-summarize' }))?.props.label).toBe('Send Now')
  expect((await ui.find({ key: 'other-project-deploy-check' }))?.props.label).toBe('Put in Box')
  await ui.press({ key: 'other-global-summarize' })
  await ui.press({ key: 'other-project-deploy-check' })
  expect(subs.map(s => s.text)).toEqual(['Summarize this chat in five lines'])
  expect(fills.map(f => f.text)).toEqual(['Check the deploy is healthy'])
  await ui.unmount()
})

test('the panel asks the command line for the level it shows, so a shared name is not mixed up', async ($, on) => {
  const runs: string[][] = []
  const ui = await open($, on, { runs })
  await ui.press({ key: 'use-global-summarize' })
  const render = runs.find(argv => argv.includes('render'))
  expect(render).toEqual(expect.arrayContaining(['render', 'summarize', '--level', 'global', '--exact', '--json']))
  await ui.unmount()
})

test('Mode switches a prompt between box and send, then the list refreshes', async ($, on) => {
  const runs: string[][] = []
  const ui = await open($, on, { runs })
  const before = runs.length
  await ui.press({ key: 'mode-global-summarize' })
  const after = runs.slice(before)
  expect(after[0]).toEqual(expect.arrayContaining(['edit', 'summarize', '--level', 'global', '--exact', '--mode', 'send']))
  expect(after[1]).toEqual(expect.arrayContaining(['list', '--json']))
  await ui.unmount()
})

test('Remove needs a second press', async ($, on) => {
  const runs: string[][] = []
  const ui = await open($, on, { runs })
  await ui.press({ key: 'remove-global-summarize' })
  expect(runs.some(argv => argv.includes('remove'))).toBe(false)
  expect(toasts.at(-1)).toBe('Press Remove again to take out "Summarize".')
  expect((await ui.find({ key: 'remove-global-summarize' }))?.props.label).toBe('Sure? Remove')
  await ui.press({ key: 'remove-global-summarize' })
  expect(runs.find(argv => argv.includes('remove'))).toEqual(expect.arrayContaining(['remove', 'summarize', '--level', 'global', '--exact']))
  await ui.unmount()
})

test('a first Remove press runs out, so a later press starts over', async ($, on) => {
  const runs: string[][] = []
  const clock = mock.clock(on)
  const ui = await open($, on, { runs })
  await ui.press({ key: 'remove-global-summarize' })
  await clock.advance(9000)
  expect((await ui.find({ key: 'remove-global-summarize' }))?.props.label).toBe('Remove')
  await ui.press({ key: 'remove-global-summarize' })
  expect(runs.some(argv => argv.includes('remove'))).toBe(false)
  await ui.unmount()
})

test('Save Box As Prompt saves what is in the box under the typed title and level', async ($, on) => {
  const runs: string[][] = []
  stdins.length = 0
  const ui = await open($, on, { box: 'Line one\nLine two', runs })
  await ui.input({ key: 'title', text: '-h', kind: 'change' })
  await ui.select({ key: 'level', value: 'project' })
  await ui.press({ key: 'save-box' })
  const add = runs.find(argv => argv.includes('add'))
  // The title as an option's value, never a bare word; the text on standard input.
  expect(add).toEqual(expect.arrayContaining(['add', '--title', '-h', '--stdin', '--level', 'project', '--mode', 'box']))
  expect(add?.includes('Line one\nLine two')).toBe(false)
  expect(stdins).toEqual(['Line one\nLine two'])
  await ui.unmount()
})

test('saving without a title, or from an empty box, says what is missing and runs nothing', async ($, on) => {
  const runs: string[][] = []
  const ui = await open($, on, { box: '', runs })
  await ui.press({ key: 'save-box' })
  expect(toasts.at(-1)).toBe('Type a title for the prompt first.')
  await ui.input({ key: 'title', text: 'Titled', kind: 'change' })
  await ui.press({ key: 'save-box' })
  expect(toasts.at(-1)).toBe('The prompt box is empty. Type the prompt in the box, then save it.')
  expect(runs.some(argv => argv.includes('add'))).toBe(false)
  await ui.unmount()
})

test('the Find box narrows the list by title, tag or text', async ($, on) => {
  const ui = await open($, on)
  await ui.input({ key: 'filter', text: 'git', kind: 'change' })
  expect(await ui.find({ key: 'item-global-review-my-changes' })).toBeDefined()
  expect(await ui.find({ key: 'item-global-summarize' })).toBeUndefined()
  expect(await ui.find({ text: '  No match.' })).toBeDefined()
  await ui.unmount()
})

test('an empty list says nothing is saved, and has no Find box', async ($, on) => {
  const ui = await open($, on, { data: { ...VIEW, prompts: [], notices: [] } })
  expect(await ui.find({ text: 'This Project (Apps) · 0' })).toBeDefined()
  expect((await ui.findAll({ type: 'Text', text: '  Nothing saved here yet.' })).length).toBe(2)
  expect(await ui.find({ key: 'filter' })).toBeUndefined()
  expect(await ui.find({ key: 'save-box' })).toBeDefined()
  await ui.unmount()
})

async function startedOn(version: string, $: Engine, on: On) {
  world(on)
  fakeCli(on, [])
  mock.clock(on)
  on('session.version', async () => ({ value: { version } }))
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: 'C:/Projects/Site', surface: 'desktop', isInteractive: true })
  return $.ui.mount({ plugin: 'cc-prompt', surface: 'desktop', ...PANE })
}

test('on Claude Code 2.1.299 and later the panel uses the new text styles', async ($, on) => {
  const ui = await startedOn('2.1.308', $, on)
  const heading = await ui.find({ type: 'Text', text: 'Every Chat · 2' })
  expect(heading?.props.size).toBe('heading')
  expect((await ui.find({ key: 'item-global-summarize' }))?.props.paddingX).toBe('sm')
  await ui.unmount()
})

test('on an older Claude Code the panel falls back to bold, which it still knows', async ($, on) => {
  const ui = await startedOn('2.1.287', $, on)
  const heading = await ui.find({ type: 'Text', text: 'Every Chat · 2' })
  expect(heading?.props.bold).toBe(true)
  expect(heading?.props.size).toBeUndefined()
  expect((await ui.find({ key: 'item-global-summarize' }))?.props.paddingX).toBe(1)
  await ui.unmount()
})

test('/prompt on its own opens the panel by either of its names, without Claude', async ($, on) => {
  world(on)
  fakeCli(on, [])
  for (const command of ['prompt', 'cc-prompt:prompt']) {
    expect((await slash($, command, '')).text).toBe('CC Prompt panel opened.')
  }
})

test('/prompt <name> uses that prompt without opening the panel', async ($, on) => {
  const fills: Fills = []
  const subs: Subs = []
  world(on, '', fills, subs)
  fakeCli(on, [])
  const clock = mock.clock(on)
  expect((await slash($, 'prompt', 'review-my-changes')).text).toBe('Put "Review My Changes" in the prompt box.')
  expect((await slash($, 'prompt', 'send review-my-changes')).text).toBe('Sent "Review My Changes".')
  expect((await slash($, 'cc-prompt:prompt', 'box deploy-check')).text).toBe('Put "Deploy Check" in the prompt box.')
  // A prompt sent by a command goes once the command's own turn is over.
  expect(subs).toEqual([])
  await clock.advance(200)
  expect(fills.map(f => f.text)).toEqual(['Look at what changed in Apps today', 'Check the deploy is healthy'])
  expect(subs.map(s => s.text)).toEqual(['Look at what changed in Apps today'])
})

test('/prompt with a command word, or a name that is not a prompt, goes on to the skill', async ($, on) => {
  const runs: string[][] = []
  world(on)
  fakeCli(on, runs)
  on('command.run', async (_$, e) => ({ text: `ran ${e.command} ${e.args}` }))
  expect((await slash($, 'prompt', 'list')).text).toBe('ran prompt list')
  expect((await slash($, 'prompt', 'add Something --text hi')).text).toBe('ran prompt add Something --text hi')
  expect((await slash($, 'prompt', 'send')).text).toBe('ran prompt send')
  expect((await slash($, 'prompt', 'no-such-prompt')).text).toBe('ran prompt no-such-prompt')
  expect((await slash($, 'rules', '')).text).toBe('ran rules ')
  // Command words never even look for a prompt.
  expect(runs.filter(argv => argv.includes('render')).length).toBe(1)
})

test('the status bar shows how many prompts there are', async ($, on) => {
  statusLines.length = 0
  world(on)
  fakeCli(on, [])
  await slash($, 'prompt', '')
  expect(statusLines.at(-1)).toBe('CC Prompt: 3 prompts')
})

test('an empty list shows as empty in the status bar', async ($, on) => {
  statusLines.length = 0
  world(on)
  fakeCli(on, [], { ...VIEW, prompts: [] })
  await slash($, 'prompt', '')
  expect(statusLines.at(-1)).toBe('CC Prompt: empty')
})

test('a failing command line shows the problem and a way to retry', async ($, on) => {
  world(on)
  on('process.run', async () => ({
    value: { exitCode: 1, stdout: '', stderr: 'Error: node not found', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await slash($, 'prompt', '')
  const ui = await $.ui.mount({ plugin: 'cc-prompt', surface: 'desktop', ...PANE })
  expect(await ui.find({ text: "Couldn't read the prompts." })).toBeDefined()
  expect(await ui.find({ text: 'Error: node not found' })).toBeDefined()
  expect((await ui.find({ key: 'refresh' }))?.text).toBe('Try Again')
  await ui.unmount()
})

test('every saved prompt gets a /ccp-<name> command, listed with its title', async ($, on) => {
  registrations.length = 0
  world(on)
  fakeCli(on, [])
  await slash($, 'prompt', '')
  expect(registrations.map(r => r.name)).toEqual(['ccp-deploy-check', 'ccp-review-my-changes', 'ccp-summarize'])
  expect(registrations[0]?.description).toBe('Deploy Check (CC Prompt: sends it)')
  expect(registrations[1]?.description).toBe('Review My Changes (CC Prompt: puts it in the box)')
})

test('/ccp-<name> puts the prompt in the box, or does what follows it', async ($, on) => {
  const fills: Fills = []
  const subs: Subs = []
  world(on, '', fills, subs)
  fakeCli(on, [])
  const clock = mock.clock(on)
  expect((await slash($, 'ccp-summarize', '')).text).toBe('Put "Summarize" in the prompt box.')
  expect((await slash($, 'ccp-summarize', 'send')).text).toBe('Sent "Summarize".')
  expect((await slash($, 'cc-prompt:ccp-deploy-check', 'box')).text).toBe('Put "Deploy Check" in the prompt box.')
  await clock.advance(200)
  expect(fills.map(f => f.text)).toEqual(['Summarize this chat in five lines', 'Check the deploy is healthy'])
  expect(subs.map(s => s.text)).toEqual(['Summarize this chat in five lines'])
})

test('any other send failure is said once and never sent again', async ($, on) => {
  const subs: Subs = []
  world(on, '', [], subs)
  fakeCli(on, [])
  busySends = 3
  const clock = mock.clock(on)
  toasts.length = 0
  await slash($, 'ccp-deploy-check', '')
  await clock.advance(10000)
  const left = busySends
  busySends = 0
  expect(left).toBe(2) // tried once, not again
  expect(subs).toEqual([])
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toMatch(/^Couldn't send the prompt: /)
})

test('/ccp- asks for the exact name, so a stale command never reaches a similar prompt', async ($, on) => {
  const runs: string[][] = []
  world(on)
  fakeCli(on, runs)
  await slash($, 'ccp-summarize', '')
  expect(runs.find(argv => argv.includes('render'))).toEqual(expect.arrayContaining(['render', 'summarize', '--exact']))
})

test('/ccp- for a prompt that was removed says so, and other commands pass by', async ($, on) => {
  world(on)
  fakeCli(on, [])
  on('command.run', async (_$, e) => ({ text: `ran ${e.command}` }))
  expect((await slash($, 'ccp-gone', '')).text).toBe(`"gone" isn't a saved prompt any more. /prompt opens the list.`)
  expect((await slash($, 'ccp-', '')).text).toBe('ran ccp-')
  expect((await slash($, 'help', '')).text).toBe('ran help')
})

test('opening the panel saves the slash commands of the chat for the skill, leaving out the /ccp- ones', async ($, on) => {
  const writes: { path: string; text: string }[] = []
  world(on)
  fakeCli(on, [])
  on('command.list', async () => ({
    value: [
      { name: 'code-review', description: 'Review the current diff', source: 'builtin' as const },
      { name: 'repo', description: 'Search the shared repo', source: 'plugin' as const, plugin: 'cc-repo' },
      { name: 'ccp-summarize', description: 'Summarize (CC Prompt: puts it in the box)', source: 'plugin' as const, plugin: 'cc-prompt' },
    ],
  }))
  on('fs.write', async (_$, e) => {
    writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  await slash($, 'prompt', '')
  expect(writes.map(w => w.path.replace(/\\/g, '/'))).toEqual(['C:/x/cc-prompt/commands.json'])
  expect(JSON.parse(writes[0]?.text ?? '{}')).toEqual({
    commands: [
      { name: 'code-review', description: 'Review the current diff', source: 'builtin' },
      { name: 'repo', description: 'Search the shared repo', source: 'plugin', plugin: 'cc-repo' },
    ],
  })
})
