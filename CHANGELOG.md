# Changelog

## 1.1.0 (2026-12-19)

- CC Prompt no longer opens a chat's transcript to find its name for `{{chat}}`. Claude Code gives the name to the
  plugin's hooks, which save it in `~/.claude/cc-prompt/chat-names/`. A new hook keeps it current with each message, so
  after a `/rename` in a terminal the new name counts from your next message.
- The README has examples, a Support section and a fuller list of what the plugin reads and saves.
- `plugin.json` has the support, privacy, terms, documentation and icon fields for plugin directories.

## 1.0.0 (2026-11-21)

First public release.

- **A list of saved prompts** you can use in any Claude Code chat. Each prompt is a Markdown file you can also edit
  by hand, with a title, a mode, optional tags and the text.
- **Two levels.** Global prompts are for every chat. Project prompts are for chats in one project: the desktop app's
  sidebar group, or the folder for a chat in no group. A project prompt wins a bare name.
- **Put in Box or Send.** Each prompt either goes in the prompt box for you to read and press Enter (the default), or
  is sent at once as your own words. The panel also has the other choice as a second button.
- **`/prompt` opens the panel.** It lists this project's prompts, then every chat's, with a Find box. The first nine
  have the hotkeys 1-9 while the panel has focus. `/prompt` opens it with the keyboard on it, so a shortcut key bound to
  `command:prompt` (see the README) followed by a digit uses a prompt in two key presses.
- **Every prompt is its own slash command, `/ccp-<name>`**, listed with its title when you type `/ccp`. It puts the
  prompt in the box (or sends it, for a Send prompt); `send` or `box` after it picks the way. The panel shows each
  prompt's command.
- **`/prompt <name>` uses a prompt straight away**, without the panel (`/prompt send <name>` and `/prompt box <name>`
  pick the way). A prompt already in the box is kept: the new one is added after it.
- **Placeholders** filled in when a prompt is used: `{{date}}`, `{{time}}`, `{{weekday}}`, `{{project}}`, `{{folder}}`,
  `{{path}}` and `{{chat}}`.
- **Save from the box.** Type a prompt in the prompt box, give it a title in the panel and press Save Box As Prompt.
- **Claude can manage the list.** The `/prompt` skill saves, edits, renames, moves and removes prompts when asked. It
  never sends a saved prompt itself.
- **Help making prompts.** Asked to write or expand a prompt, Claude keeps your wording and recommends slash commands
  and skills this chat has that would help, adding them only when you say yes. The panel saves the chat's command
  list to `commands.json` for this, and `commands [words]` lists it.
- **Nothing is lost.** A removed prompt's file goes to `trash/`, and so does a copy of the old file when a prompt's
  text is changed or it is renamed. Changes are saved through a temporary file, and a change to a prompt that another
  chat changed a moment before is refused instead of overwriting it. Header lines the tool doesn't use are kept.
- **Exact names from the panel.** The panel's buttons and the `/ccp-` commands only use the prompt they name, so a
  prompt removed in another chat can't fall through to a similar one.
- **Prompts of a deleted sidebar group** aren't lost: the panel and `list` say which folder they are in.
- The status bar shows how many prompts there are, for example `CC Prompt: 6 prompts`.
