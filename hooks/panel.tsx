// CC Prompt panel: a pane that lists the user's saved prompts (this project's,
// then every chat's) and puts one in the prompt box, or sends it, with one
// press. The first nine have the hotkeys 1-9 while the pane has focus.
//
// /prompt on its own opens the pane. /prompt <name> (or /prompt send <name>,
// /prompt box <name>) uses a prompt straight away, answered here without
// Claude. Every other /prompt word goes to the /prompt skill as usual.
//
// Everything about the prompt files goes through the plugin's own command line
// (scripts/prompt.js), so the panel, /prompt and the skill always agree.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

import type { PromptItem, PromptView } from '../types'

const PANE = 'cc-prompt'
const TITLE = 'CC Prompt'
// How often to look for changes from other chats and hand edits.
const POLL_MS = 5000
// A prompt sent by a slash command waits for that command's own turn to end:
// the first try after this long, then again after each of the later waits.
const SEND_WAITS_MS = [100, 400, 1000, 2500, 5000]
// How Claude Code turns away a send made while the slash command's own turn
// is still held ("$.prompt.submit called from a command.run hook would wait on
// the turn").
const STILL_IN_COMMAND = /would wait on the turn/i
// How long a first Remove press waits for the second.
const CONFIRM_MS = 8000
// Words /prompt gives to the skill instead of looking for a prompt of that name.
const COMMAND_WORDS = new Set([
  'list', 'ls', 'show', 'render', 'add', 'edit', 'rename', 'move', 'remove', 'rm', 'delete', 'where', 'help', 'reload', 'new', 'commands',
])

const view = atom({ plugin: 'cc-prompt', key: 'view' } as const, null)
const problem = atom({ plugin: 'cc-prompt', key: 'problem' } as const, null)
const title = atom({ plugin: 'cc-prompt', key: 'title' } as const, '')
const level = atom({ plugin: 'cc-prompt', key: 'level' } as const, 'global')
const confirm = atom({ plugin: 'cc-prompt', key: 'confirm' } as const, null)
const filter = atom({ plugin: 'cc-prompt', key: 'filter' } as const, '')

const LEVELS = [
  { key: 'global', value: 'global', label: 'Save To: Every Chat' },
  { key: 'project', value: 'project', label: 'Save To: This Project' },
]

// Claude Code 2.1.299 added Text's `weight`, `size` and `tabular` and Box's
// named spacing steps, and deprecated `bold`. An older Claude Code refuses a
// drawing with props it doesn't know, so the panel draws the old way there.
function textStylesFor(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number)
  return major !== 2 ? major > 2 : minor !== 1 ? minor > 1 : patch >= 299
}

function looks(modern: boolean) {
  const border = { borderStyle: 'round', borderDimColor: true } as const
  return modern
    ? {
        heading: { size: 'heading', weight: 'semibold' },
        name: { weight: 'semibold' },
        gap: 'md',
        rowGap: 'sm',
        card: { ...border, paddingX: 'sm' },
        cardGap: 'xs',
        error: 'error',
      } as const
    : { heading: { bold: true }, name: { bold: true }, gap: 1, rowGap: 1, card: { ...border, paddingX: 1 }, cardGap: 0, error: 'red' } as const
}

// The plugin's "Node.js path" option: the program itself or the folder it's
// in. Empty means the node on PATH.
async function nodeBin($: EngineInterface, options: PluginOptions): Promise<string> {
  const set = typeof options.node_path === 'string' ? options.node_path.trim() : ''
  if (!set) return 'node'
  try {
    if ((await $.fs.stat(set)).kind === 'dir') {
      for (const name of ['node.exe', 'node']) {
        const candidate = `${set}/${name}`
        try {
          if ((await $.fs.stat(candidate)).kind === 'file') return candidate
        } catch {
          // try the next name
        }
      }
    }
  } catch {
    // Not there: running it says so.
  }
  return set
}

async function runPrompt($: EngineInterface, options: PluginOptions, args: readonly string[], stdin?: string) {
  const [node, root, session] = await Promise.all([nodeBin($, options), $.session.root(), $.session.id()])
  const argv = [node, `${$.plugin.root}/scripts/prompt.js`, '--root', root, '--session', session, ...args]
  return $.process.run(argv, stdin === undefined ? { timeoutMs: 15000 } : { timeoutMs: 15000, stdin })
}

function said(ran: { exitCode: number; stdout: string; stderr: string }): string {
  return (ran.exitCode === 0 ? ran.stdout : ran.stderr).trim().replace(/^Error: /, '')
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? text
}

// The status bar entry: how many prompts there are.
function statusText(data: PromptView): string {
  const count = data.prompts.length
  return count ? `CC Prompt: ${count} prompt${count === 1 ? '' : 's'}` : 'CC Prompt: empty'
}

async function refresh($: EngineInterface, options: PluginOptions): Promise<void> {
  try {
    const ran = await runPrompt($, options, ['list', '--json'])
    if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `prompt.js exited ${ran.exitCode}`)
    const data = JSON.parse(ran.stdout) as PromptView
    await update($, view, () => data)
    await update($, problem, () => null)
    $.ui.status(statusText(data))
    await registerCommands($, data)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await update($, problem, () => message)
  }
}

// Every saved prompt is also a slash command of its own, /ccp-<name>, listed in
// the typeahead with its title. Registering a name again replaces it, so only new
// or retitled prompts are sent; a removed prompt's command stays until the chat
// restarts and says it's gone when run.
const PREFIX = 'ccp-'
const registered = new Map<string, string>()

function commandName(item: PromptItem): string {
  return `${PREFIX}${item.name}`
}

async function registerCommands($: EngineInterface, data: PromptView): Promise<void> {
  for (const item of data.prompts) {
    if (item.shadowed) continue
    const name = commandName(item)
    const description = `${item.title} (CC Prompt: ${item.mode === 'send' ? 'sends it' : 'puts it in the box'})`
    if (registered.get(name) === description) continue
    try {
      await $.command.register({ name, description, argumentHint: '[box|send]' })
      registered.set(name, description)
    } catch {
      // A name Claude Code refuses (a built-in's) just has no command of its own.
    }
  }
}

// Saves the slash commands this chat has (built-in, plugins', the user's own and
// MCP servers') to <home>/commands.json, so the /prompt skill can recommend ones
// that would help a prompt. The plugin's own /ccp- commands are left out.
async function saveCommands($: EngineInterface): Promise<void> {
  const data = await read($, view)
  if (!data) return
  try {
    const commands = (await $.command.list())
      .filter(command => !command.name.startsWith(PREFIX))
      .map(command => ({
        name: command.name,
        description: command.description,
        source: command.source,
        ...(command.plugin ? { plugin: command.plugin } : {}),
      }))
    await $.fs.write(`${data.home}/commands.json`, `${JSON.stringify({ commands }, null, 2)}
`)
  } catch {
    // Not saved: the skill says the list isn't there yet.
  }
}

// One stamp for every file the panel depends on, so a change to any of them
// (another chat's new prompt, a hand edit) shows up.
async function stampOf($: EngineInterface, files: readonly string[]): Promise<string> {
  const parts = await Promise.all(
    files.map(async file => {
      try {
        const stat = await $.fs.stat(file)
        return `${stat.mtimeMs}:${stat.size}`
      } catch {
        return 'none'
      }
    }),
  )
  return parts.join('|')
}

type Used = { ok: boolean; notFound: boolean; message: string }

// Puts a prompt in the box, or sends it. `how` is the prompt's own mode unless
// the person pressed the other button or typed /prompt send|box.
async function usePrompt(
  $: EngineInterface,
  options: PluginOptions,
  ref: string,
  from: string | undefined,
  how: 'default' | 'box' | 'send',
  // True from a slash command: a prompt can't be submitted while that command's own
  // turn is held, so the send waits for it to finish.
  fromCommand = false,
  // A name the panel or a /ccp- command listed: the file name only, so a prompt
  // removed elsewhere can't fall through to a different one.
  exact = false,
): Promise<Used> {
  const ran = await runPrompt($, options, ['render', ref, ...(from ? ['--level', from] : []), ...(exact ? ['--exact'] : []), '--json'])
  if (ran.exitCode !== 0) {
    const message = said(ran)
    return { ok: false, notFound: /^No prompt called/.test(message), message }
  }
  const data = JSON.parse(ran.stdout) as { title: string; mode: 'box' | 'send'; text: string }
  const mode = how === 'default' ? data.mode : how
  if (mode === 'send') {
    // The prompt runs as the next turn, once the chat is idle. From a slash
    // command it tries again, a little later each time, while that command's
    // turn ends. Only that refusal is retried: any other means the prompt may
    // already have gone, and sending it again would send it twice.
    const attempt = (tries: number) => {
      void $.prompt.submit({ text: data.text, asUser: true }).catch(err => {
        const message = err instanceof Error ? err.message : String(err)
        const wait = fromCommand && STILL_IN_COMMAND.test(message) ? SEND_WAITS_MS[tries] : undefined
        if (wait !== undefined) $.clock.after(wait, () => attempt(tries + 1))
        else $.ui.toast(`Couldn't send the prompt: ${message}`)
      })
    }
    if (fromCommand) $.clock.after(SEND_WAITS_MS[0] ?? 100, () => attempt(1))
    else attempt(SEND_WAITS_MS.length)
    return { ok: true, notFound: false, message: `Sent "${data.title}".` }
  }
  const box = await $.prompt.read()
  const filled = await $.prompt.fill(box.text.trim() ? { text: `\n\n${data.text}`, mode: 'append' } : { text: data.text, mode: 'replace' })
  return filled.isFilled
    ? { ok: true, notFound: false, message: `Put "${data.title}" in the prompt box.` }
    : {
        ok: false,
        notFound: false,
        message:
          filled.refusal === 'no_composer'
            ? `This window's prompt box doesn't take text from plugins, so "${data.title}" wasn't put in it. Send it instead: /prompt send ${data.title}`
            : "Couldn't reach the prompt box (a dialog may be open).",
      }
}

async function pressUse($: EngineInterface, options: PluginOptions, item: PromptItem, how: 'default' | 'box' | 'send') {
  const used = await usePrompt($, options, item.name, item.level, how, false, true)
  $.ui.toast(used.message)
}

async function saveBox($: EngineInterface, options: PluginOptions) {
  const name = (await read($, title)).trim()
  if (!name) return $.ui.toast('Type a title for the prompt first.')
  const box = await $.prompt.read()
  if (!box.text.trim()) return $.ui.toast('The prompt box is empty. Type the prompt in the box, then save it.')
  // The text goes on standard input: a long prompt can be bigger than a command line.
  const ran = await runPrompt($, options, ['add', '--title', name, '--stdin', '--level', await read($, level), '--mode', 'box'], box.text)
  $.ui.toast(firstLine(said(ran)))
  if (ran.exitCode === 0) await update($, title, () => '')
  await refresh($, options)
}

async function toggleMode($: EngineInterface, options: PluginOptions, item: PromptItem) {
  const ran = await runPrompt($, options, ['edit', item.name, '--level', item.level, '--exact', '--mode', item.mode === 'box' ? 'send' : 'box'])
  $.ui.toast(firstLine(said(ran)))
  await refresh($, options)
}

async function removeItem($: EngineInterface, options: PluginOptions, item: PromptItem) {
  const key = `${item.level}/${item.name}`
  if ((await read($, confirm)) !== key) {
    await update($, confirm, () => key)
    // The second press has to come soon; after that, Remove starts over.
    $.clock.after(CONFIRM_MS, () => void update($, confirm, current => (current === key ? null : current)))
    return $.ui.toast(`Press Remove again to take out "${item.title}".`)
  }
  await update($, confirm, () => null)
  const ran = await runPrompt($, options, ['remove', item.name, '--level', item.level, '--exact'])
  $.ui.toast(firstLine(said(ran)))
  await refresh($, options)
}

// Each part of the path is encoded on its own, so a #, ? or ) in a folder name
// stays part of the path instead of ending the link. A drive (C:) is kept as is.
function fileUrl(file: string): string {
  const parts = file.replace(/^\/+/, '').split('/')
  return `file:///${parts
    .map((part, index) => (index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part).replace(/[()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)))
    .join('/')}`
}

function fileLink(label: string, file: string): string {
  return `[${label}](${fileUrl(file)})`
}

function matches(item: PromptItem, words: readonly string[]): boolean {
  const hay = `${item.title} ${item.name} ${item.tags.join(' ')} ${item.preview}`.toLowerCase()
  return words.every(word => hay.includes(word))
}

// /prompt typed, by its bare name or as the plugin's own.
function isPromptCommand(command: string): boolean {
  return command === 'prompt' || command === 'cc-prompt:prompt'
}

// What follows /prompt, when it names a prompt to use: `<name>`, `send <name>`
// or `box <name>`. Anything else (list, add, ...) is the skill's.
function wanted(args: string): { how: 'default' | 'box' | 'send'; ref: string } | null {
  const text = args.trim()
  const [first = '', ...rest] = text.split(/\s+/)
  const word = first.toLowerCase()
  if (word === 'send' || word === 'box') return rest.length ? { how: word, ref: rest.join(' ') } : null
  if (!text || COMMAND_WORDS.has(word)) return null
  return { how: 'default', ref: text }
}

export const register: Register = (on, options) => {
  let lastStamp = ''
  let isChecking = false
  // Whether this Claude Code has 2.1.299's text styles. Until session start
  // finds out, draw what every version accepts (newer ones still take `bold`).
  let modern = false

  on('session.start', async ($, e, next) => {
    try {
      modern = textStylesFor((await $.session.version()).version)
    } catch {
      // Unknown version: keep the styles every version accepts.
    }
    await refresh($, options)
    await saveCommands($)
    lastStamp = await stampOf($, (await read($, view))?.watch ?? [])
    $.clock.every(POLL_MS, () => {
      if (isChecking) return
      isChecking = true
      void (async () => {
        try {
          const stamp = await stampOf($, (await read($, view))?.watch ?? [])
          if (stamp !== lastStamp) {
            await refresh($, options)
            lastStamp = await stampOf($, (await read($, view))?.watch ?? [])
          }
        } finally {
          isChecking = false
        }
      })()
    })
    return next(e)
  })

  // /prompt on its own opens the panel; /prompt <name> uses that prompt. Both
  // are answered here without Claude. With any other word after it, and
  // wherever the panel isn't running, the /prompt skill goes to Claude as before.
  // /ccp-<name> runs one saved prompt, its own way, or `box` / `send` after it.
  on('command.run', async ($, e, next) => {
    const named = e.command.replace(/^cc-prompt:/, '')
    if (named.startsWith(PREFIX) && named.length > PREFIX.length) {
      const word = e.args.trim().toLowerCase()
      const how = word === 'send' || word === 'box' ? word : 'default'
      const ref = named.slice(PREFIX.length)
      const used = await usePrompt($, options, ref, undefined, how, true, true)
      if (used.notFound) return { text: `"${ref}" isn't a saved prompt any more. /prompt opens the list.` }
      return { text: used.message }
    }
    if (!isPromptCommand(e.command)) return next(e)
    if (e.args.trim() === '') {
      await refresh($, options)
      await saveCommands($)
      await $.ui.open({ id: PANE, title: TITLE, focus: true })
      return { text: 'CC Prompt panel opened.' }
    }
    const use = wanted(e.args)
    if (!use) return next(e)
    const used = await usePrompt($, options, use.ref, undefined, use.how, true)
    if (used.notFound) return next(e)
    return { text: used.message }
  }).catch(($, e, next) => next(e))

  // Claude may have saved a prompt during its turn. Subagents' turns end
  // here too (they have an agentId); the main conversation's is the one to follow.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined) await refresh($, options)
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Markdown, Select, Input } = $.ui.resolve(e)
    const data = await read($, view)
    const trouble = await read($, problem)
    const typedTitle = await read($, title)
    const saveLevel = await read($, level)
    const confirming = await read($, confirm)
    const filterText = await read($, filter)
    const look = looks(modern)

    if (!data) {
      return (
        <Box flexDirection="column">
          <Text dimColor>{trouble ? "Couldn't read the prompts." : 'Loading the prompts…'}</Text>
          {trouble && <Text color={look.error}>{trouble}</Text>}
          {trouble && <Text dimColor>Check the plugin's Node.js path: claude plugin configure cc-prompt@cc-prompt</Text>}
          <Button key="refresh" label="Try Again" onPress={() => void refresh($, options)} />
        </Box>
      )
    }

    const words = filterText.toLowerCase().split(/\s+/).filter(Boolean)
    const shown = data.prompts.filter(item => matches(item, words))
    // The first nine shown get the hotkeys 1-9, project prompts first.
    const hotkeyOf = new Map(shown.slice(0, 9).map((item, index) => [`${item.level}/${item.name}`, String(index + 1)]))

    const section = (heading: string, which: 'project' | 'global', dir: string) => {
      const items = shown.filter(item => item.level === which)
      const total = data.prompts.filter(item => item.level === which).length
      return (
        <Box key={`section-${which}`} flexDirection="column" gap={look.cardGap}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text {...look.heading}>
              {heading} · {total}
            </Text>
            <Markdown key={`folder-${which}`} text={fileLink('open folder', dir)} dimColor />
          </Box>
          {total === 0 && <Text dimColor>  Nothing saved here yet.</Text>}
          {total > 0 && items.length === 0 && <Text dimColor>  No match.</Text>}
          {items.map(item => {
            const id = `${item.level}/${item.name}`
            const hotkey = hotkeyOf.get(id)
            const primary = item.mode === 'send' ? 'Send' : 'Put in Box'
            return (
              <Box key={`item-${which}-${item.name}`} flexDirection="column" {...look.card}>
                <Box flexDirection="row" justifyContent="space-between">
                  <Text {...look.name}>{item.title}</Text>
                  <Markdown key={`open-${which}-${item.name}`} text={fileLink('open', item.file)} dimColor />
                </Box>
                <Text>{item.preview}</Text>
                <Text dimColor>
                  {[
                    item.shadowed ? 'hidden here by a project prompt with the same name' : `/${commandName(item)}`,
                    item.tags.join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {/* Wraps onto a second line in a narrow pane instead of running off the edge. */}
                <Box key={`buttons-${which}-${item.name}`} flexDirection="row" flexWrap="wrap" gap={look.rowGap}>
                  <Button key={`use-${which}-${item.name}`} label={primary} hotkey={hotkey} onPress={() => void pressUse($, options, item, 'default')} />
                  <Button
                    key={`other-${which}-${item.name}`}
                    label={item.mode === 'send' ? 'Put in Box' : 'Send Now'}
                    onPress={() => void pressUse($, options, item, item.mode === 'send' ? 'box' : 'send')}
                  />
                  <Button key={`mode-${which}-${item.name}`} label={`Mode: ${item.mode === 'send' ? 'Send' : 'Box'}`} onPress={() => void toggleMode($, options, item)} />
                  <Button
                    key={`remove-${which}-${item.name}`}
                    label={confirming === id ? 'Sure? Remove' : 'Remove'}
                    onPress={() => void removeItem($, options, item)}
                  />
                </Box>
              </Box>
            )
          })}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={look.gap}>
        {data.prompts.length > 0 && (
          <Input key="filter" label="Find:" placeholder="words in a title, tag or prompt" value={filterText} submitLabel="find" onInput={value => void update($, filter, () => value)} onSubmit={() => undefined} />
        )}
        {section(`This Project (${data.project.name})`, 'project', data.project_dir)}
        {section('Every Chat', 'global', data.global_dir)}

        {data.notices.map((notice, index) => (
          <Text key={`notice-${index}`} dimColor>
            Note: {notice}
          </Text>
        ))}
        {trouble && <Text color={look.error}>Couldn't refresh: {trouble}</Text>}

        <Box key="save" flexDirection="column" gap={look.cardGap}>
          <Text {...look.heading}>Save a New Prompt</Text>
          <Text dimColor>Type the prompt in the prompt box, give it a title here, then save it.</Text>
          <Input key="title" label="Title:" placeholder="Review My Changes" value={typedTitle} submitLabel="save" onInput={value => void update($, title, () => value)} onSubmit={() => void saveBox($, options)} />
          {/* The Save To choice on its own line, so its label is never cut short. */}
          <Select key="level" value={saveLevel} options={LEVELS} onSelect={value => void update($, level, () => (value === 'project' ? 'project' : 'global'))} />
          <Box key="save-buttons" flexDirection="row" flexWrap="wrap" gap={look.rowGap}>
            <Button key="save-box" label="Save Box As Prompt" onPress={() => void saveBox($, options)} />
            <Button key="refresh" label="Refresh" onPress={() => void refresh($, options)} />
          </Box>
        </Box>
        <Text dimColor>Placeholders filled in when a prompt is used: {data.placeholders.map(name => `{{${name}}}`).join(' ')}</Text>
        <Text dimColor>Type /ccp- and a prompt's name to use it without the panel. Ask Claude to save, change or remove prompts.</Text>
      </Box>
    )
  })
}
