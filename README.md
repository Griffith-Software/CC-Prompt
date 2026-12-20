# CC Prompt

CC Prompt is a Claude Code plugin that keeps a list of your saved prompts. In any chat you type `/prompt`, pick one,
and it goes in the prompt box (or is sent at once, if you set it up that way). You write a good prompt once instead of
retyping it in every chat.

**Product page:** [griffith.software/CCPrompt](https://griffith.software/CCPrompt)

```
~/.claude/cc-prompt/
  prompts/                    global prompts, for every chat
    review-my-changes.md
  projects/<group id>/        prompts for one project (a desktop sidebar group)
  trash/                      removed prompts, and the old text of edited or renamed ones
  chat-names/                 the names of your named chats, for {{chat}}
<your folder>/.claude/cc-prompt/    project prompts for a chat that is in no sidebar group
```

**Where it works:** Claude Code only. That means the terminal, the IDE extensions and the desktop app's Code tab. It
doesn't run in the desktop app's Chat or Cowork modes or on claude.ai.

## What You See

When a chat starts, Claude Code shows one line:

```
CC Prompt: 6 saved prompts · /prompt to open
```

`/prompt` on its own opens the **CC Prompt panel**: this project's prompts first, then the ones for every chat. Each
prompt shows its title and the start of its text, with buttons:

| Button | What it does |
| --- | --- |
| **Put in Box** or **Send** | the prompt's own way: into the prompt box, or sent at once. The first nine prompts have the hotkeys 1-9 while the panel has focus |
| **Send Now** or **Put in Box** | the other way, for this once |
| **Mode** | switches the prompt between Box and Send for good |
| **Remove** | press twice; the file goes to the `trash` folder |

If the prompt box already holds something you typed, a prompt put in the box is added after it instead of replacing it.

A **Find** box at the top narrows the list by words in the title, tags or text.

## Examples

### Review Your Changes in Any Chat

Ask Claude:

> Save this as a prompt called Review My Changes: Look at what changed in {{project}} today ({{date}}). List anything that looks risky first.

Then, in any chat, type `/ccp-review-my-changes` and press Enter. The prompt goes in the prompt box with the project's
name and today's date filled in, ready for you to read and send.

### A Release Check for One Project

Ask Claude, in a chat that belongs to the project:

> Save a prompt for this project only, called Release Check, that sends at once: Run the tests, check that the version number matches everywhere, and tell me what is left before a release.

Then type `/ccp-release-check` and the check starts straight away. Chats in other projects don't see it.

### A Daily Note You Fill In

Make the file `~/.claude/cc-prompt/prompts/daily-note.md` yourself:

```markdown
---
title: Daily Note
tags: notes
---

Write a short note for {{weekday}}, {{date}}, about the work in {{folder}}. Today I want to mention:
```

Type `/ccp-daily-note`, then finish the last line in the prompt box before you press Enter.

## Using a Prompt Without the Panel

Every saved prompt is also a slash command of its own: `/ccp-` and its name. Type `/ccp` and the command list shows
your prompts with their titles. Pick one, press Enter, and the prompt is in the box ready for a second Enter.

```
/ccp-review-my-changes             uses the prompt the way it is set up (box or send)
/ccp-review-my-changes send        sends it
/ccp-review-my-changes box         puts it in the box
```

A prompt saved during a chat gets its command within a few seconds. A removed prompt's command stays in the list until
the chat restarts, and says the prompt is gone if you run it.

`/prompt` with a name works too:

```
/prompt review-my-changes          uses the prompt the way it is set up (box or send)
/prompt box review-my-changes      puts it in the box
/prompt send review-my-changes     sends it
```

The name can be the file name, the title, or the start of either when only one matches. Any other word after `/prompt`
(`list`, `add`, ...) goes to Claude's `/prompt` skill.

## A Keyboard Shortcut

A plugin can't add a shortcut key itself, but you can, in Claude Code's own `~/.claude/keybindings.json` (run
`/keybindings` to open it). This makes **Ctrl+K, then P** open the panel:

```json
{
  "bindings": [
    {
      "context": "Chat",
      "bindings": {
        "ctrl+k p": "command:prompt"
      }
    }
  ]
}
```

The panel opens with the keyboard on it, so the next key, 1-9, uses that prompt. Any free key works in place of
`ctrl+k p`. Claude Code's keybindings are for the terminal; the desktop app's Code tab has its own shortcuts.

## Saving Prompts

Three ways:

- **From the panel:** type the prompt in the prompt box, type a title in the panel's Save a New Prompt form, choose
  Every Chat or This Project, and press Save Box As Prompt.
- **Ask Claude:** "save that as a prompt called Review My Changes", "make that prompt send automatically", "move it to
  this project". Claude uses the command line below. It never sends a saved prompt itself.
- **By hand:** a prompt is one Markdown file in the folders above.

```markdown
---
title: Review My Changes
mode: box
tags: git, review
order: 10
---

Look at what changed in {{project}} today ({{date}}). List anything that looks risky first.
```

- `mode` is `box` (put it in the prompt box, the default) or `send` (send it at once as your own words).
- `tags` and `order` are optional. A smaller `order` comes first; the rest go by title.
- A file with no header at all is a prompt too: its text is the file, its title comes from the file name.
- A name in both levels: the project's prompt is the one a bare name means.
- A `#` after a space starts a comment in the header. Put a value in double quotes to keep a ` #` in it.
- Other header lines you add are kept when the tool changes the prompt.
- Changing a prompt's text, or renaming it, puts a copy of the old file in `trash/` first.

## Help Making Prompts

Ask Claude to write, improve or expand a prompt ("write me a prompt for a release check", "expand my review prompt").
It keeps your wording as the base, and looks at the slash commands this chat has to recommend one to three that
would help, saying what each would add. It adds them only when you say yes.

The list comes from the CC Prompt panel. It saves the chat's slash commands (built in, from plugins, your own, and
from MCP servers) to `~/.claude/cc-prompt/commands.json` when a chat starts and when `/prompt` opens. A saved prompt is
only text, so it can name a skill for Claude to run ("then run the code-review skill on your changes"). Commands only
you can run, such as `/compact`, are suggested as something to type before or after the prompt instead.

## Placeholders

Filled in when a prompt is put in the box or sent. Anything else in double braces is left as written.

| Placeholder | Becomes |
| --- | --- |
| `{{date}}` | today, as `2026-11-20` |
| `{{time}}` | now, as `14:05` |
| `{{weekday}}` | the day of the week |
| `{{project}}` | the chat's sidebar group, or its folder's name |
| `{{folder}}` | the chat's folder name |
| `{{path}}` | the chat's full folder path |
| `{{chat}}` | the chat's name (empty if it has none). After a `/rename` in a terminal, the new name counts from your next message |

## Project Prompts

A project is the desktop app sidebar group a chat is filed under. Every chat in the group sees the group's prompts,
whatever folder it runs in, and they follow the group if you rename it. A chat in no group (the terminal, say) uses
`.claude/cc-prompt/` in its own folder.

If a group is deleted (or made again, which gives it a new ID), its prompts stay in `projects/<old id>/`. The panel
and `list` say where they are, so you can move the files to another project's folder or the global one.

## Install

You need Claude Code, Node.js 22 or later, and, on Windows, Git Bash (Claude Code's usual shell for hooks).

**From GitHub.** In Claude Code, type:

```
/plugin install cc-prompt --marketplace Griffith-Software/CC-Prompt
```

Or, from your shell:

```bash
claude plugin marketplace add Griffith-Software/CC-Prompt
```

```bash
claude plugin install cc-prompt@cc-prompt
```

**From the zip.** Unzip `CCPrompt_v<version>.zip` somewhere it can stay, such as your Documents folder. The
`CCPrompt` folder inside is its own plugin marketplace, and Claude Code runs the plugin from it, so keep the folder:

```bash
claude plugin marketplace add "/path/to/CCPrompt"
```

```bash
claude plugin install cc-prompt@cc-prompt
```

Start a new chat afterwards, or run `/reload-plugins` in an open one.

**After a new version**, run `claude plugin update cc-prompt@cc-prompt`, then start a new chat. If you installed from
the zip, unzip the new version over the old folder first.

### If `node` Isn't on Your PATH

Set the plugin's **Node.js path** option to the full path of `node` (`node.exe` on Windows) or the folder it's in:

```
claude plugin configure cc-prompt@cc-prompt
```

## Command Line

Claude runs the tool for you, and you can run it yourself:

```
node scripts/prompt.js [--root DIR] [--session ID] <command> [args]
```

| Command | What it does |
| --- | --- |
| `list` (`--tag`) | every prompt: this project's, then every chat's |
| `show <name>` | one prompt's text and file |
| `render <name>` (`--json`) | the text with the placeholders filled in |
| `add <title> --text <prompt>` (`--stdin`, `--level global\|project`, `--mode box\|send`, `--tags`) | save a prompt |
| `edit <name>` (`--title`, `--text`, `--stdin`, `--mode`, `--tags`) | change a prompt |
| `rename <name> <new title>` | new title and file name |
| `move <name> --to global\|project` | change its level |
| `remove <name>` | take it out (a copy goes to `trash/`) |
| `where` | which folders this chat's prompts are in |
| `commands [words]` | the slash commands the panel last saved, grouped by where they come from |

Add `--level` to any of these when a project prompt and a global one share a name, and `--exact` to match the file
name only (the panel does). `--root` is the chat's folder.
`--session` is the chat's session ID, used to find its sidebar group.

## How It Works

- **Chat start** (`scripts/session-start.js`, a SessionStart hook): counts the prompts and gives Claude the command
  line for this chat. Claude isn't given the prompts' text. It also saves the chat's name for `{{chat}}`.
- **Each message** (`scripts/chat-name.js`, a UserPromptSubmit hook): saves the chat's name again, in case you renamed
  it. It runs in the background, so your message doesn't wait for it.
- **The panel** (`hooks/panel.tsx`): runs the same command line with `list --json` and watches the prompt files, so
  a prompt saved in another chat or edited by hand shows up within a few seconds. It uses Claude Code's prompt box
  calls: `$.prompt.fill` to put text in the box and `$.prompt.submit` to send it.
- **The `/prompt` skill** (`skills/prompt/SKILL.md`): lets Claude save and change prompts when you ask.

## What It Reads and Changes

- Reads and writes the prompt folders above (`CC_PROMPT_HOME` moves the global one).
- Saves the names and descriptions of the chat's slash commands to `~/.claude/cc-prompt/commands.json` (see Help
  Making Prompts).
- Reads the desktop app's record of the chat (its name) and its settings file (the sidebar groups), to find the project
  and fill in `{{chat}}`. It changes neither.
- Saves the name of a chat you have named, by its session ID, in `~/.claude/cc-prompt/chat-names/`. Claude Code gives
  the name to the plugin's hooks at chat start and with each message. It hands over the message as well, which the
  plugin doesn't use or keep. A name not seen for 90 days is deleted.
- Doesn't open your chats' transcripts.
- Reads the prompt box when you save it as a prompt or put a prompt in it. It writes in the box, or sends a prompt, only
  when you choose one.
- It makes no network requests.

## Limits

- A shortcut key has to be added by hand (see A Keyboard Shortcut), and only for the terminal. A binding runs a bare
  command, so it can open the panel but not name one prompt.
- A prompt can only be put in, or sent to, the chat you are in. It can't be pushed into a different chat from here.
- Prompts aren't synced between computers.
- Pictures and files can't be saved in a prompt, only text.

## Support

Questions, problems and security reports: [griffith.software/feedback](https://griffith.software/feedback)

## Development

```
node --test "tests/*.test.js"       the command line, hooks and packaging
claude plugin test <this folder>    the panel
claude plugin validate <this folder>
node tools/package.js               builds CCPrompt_v<version>.zip next to this folder
```

## Licence

Apache License 2.0 with the Commons Clause License Condition v1.0: you can use, modify and share it free of charge,
but you can't sell it. See `LICENSE` and `NOTICE`.
