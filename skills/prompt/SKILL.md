---
name: prompt
description: Show and change the user's saved prompts (CC Prompt plugin; typed on its own, /prompt opens the CC Prompt panel, and /prompt <name> puts that prompt in the prompt box). Use when the user says "save this as a prompt", "add a prompt called ...", "make a prompt for ...", "write me a prompt for ...", "improve / expand my ... prompt" (and recommends slash commands and skills that would help it), "change my ... prompt", "rename / remove / delete that prompt", "move that prompt to this project", "make it global", "what prompts do I have", or asks for a prompt to send automatically instead of going in the box. Do not send or run a saved prompt yourself: the user puts it in the box or sends it from the panel.
argument-hint: "[list | show <name> | add <title> --text <prompt> | edit <name> | rename <name> <title> | move <name> --to global|project | remove <name>]"
---

# CC Prompt

The user keeps a list of saved prompts in CC Prompt. In any chat they type `/prompt` to open the panel, then put a
prompt in the prompt box or send it with one press. Each prompt is also its own command, `/ccp-<name>`, and
`/prompt <name>` does the same; both work without opening the panel. This skill is for saving and changing the list.
When you save a prompt, tell the user its command (`/ccp-` and the name the tool prints). This chat's session ID is `${CLAUDE_SESSION_ID}`.

Prompts live in two places, each prompt one Markdown file the user can also edit by hand:

| Level | Applies to | Folder |
| --- | --- | --- |
| project | chats in this project | `~/.claude/cc-prompt/projects/<group id>/`, or `<folder>/.claude/cc-prompt/` for a chat in no sidebar group |
| global | every chat | `~/.claude/cc-prompt/prompts/` |

A prompt has a title, a name made from it (`review-my-changes`), its text, a mode and optional tags. The mode `box`
(the default) puts the text in the prompt box for the user to look at and press Enter; `send` sends it at once.
The text can hold placeholders, filled in when the prompt is used: `{{date}}`, `{{time}}`, `{{weekday}}`,
`{{project}}`, `{{folder}}`, `{{path}}` and `{{chat}}`.

## Running the tool

Make every change with the CC Prompt tool. Don't write into the prompt folders with Write or Edit: the tool names
the files, keeps the format, and puts a removed prompt in a trash folder instead of deleting it.

The "CC Prompt" context gives the full command line for this chat. It looks like this:

```
"<node>" "<plugin>/scripts/prompt.js" --root "<folder>" --session <session-id> <command> ...
```

If that context is missing, use
`node "${CLAUDE_PLUGIN_ROOT}/scripts/prompt.js" --root "${CLAUDE_PROJECT_DIR}" --session ${CLAUDE_SESSION_ID}`.
If `node` isn't found, tell the user to set the plugin's Node.js path (see the plugin README) and stop.
In PowerShell, start the command line with `& `.

## Commands

| The user says, or you need | Command |
| --- | --- |
| "what prompts do I have?", `/prompt list` | `list` (add `--tag <tag>` to narrow it) |
| look at one prompt | `show <name>` |
| "save this as a prompt", "make a prompt for ..." | `add "<Title>" --text "<prompt>"` (add `--level project` for this project only, `--mode send` to send at once, `--tags a,b`) |
| a long or multi-line prompt | `add "<Title>" --stdin`, with the text on standard input (quoted heredoc) |
| "change the text / tags / mode of ..." | `edit <name> --text "<prompt>"` or `--stdin`, `--tags a,b`, `--mode box\|send`, `--title "<New Title>"` |
| "rename ..." | `rename <name> "<New Title>"` |
| "make that one global", "keep that for this project" | `move <name> --to global` or `--to project` |
| "delete ..." | `remove <name>` |
| "where are the files?" | `where` |

Add `--level project` or `--level global` to `show`, `edit`, `rename`, `move` and `remove` when a project prompt and a
global prompt share a name. A bare name means the project's one.

When the user asks you to save something they just wrote or said, save their words as they wrote them. Write the
title in title case. Don't add placeholders, tags or a mode they didn't ask for. After a change, say in one line what
was saved and where, and that `/prompt` opens the list.

## Recommending Commands and Skills

When the user asks you to make, write, improve or expand a prompt (not when they only save text as it is), look at
what this chat can already do and recommend what would help:

1. Run `commands` to see the slash commands this chat has (built in, from plugins, the user's own, from MCP
   servers). `commands <words>` narrows the list, for example `commands review`.
2. Pick one to three that fit the prompt's job, and say in one line each what it would add. For example, a code
   review prompt could end with the `code-review` skill checking the changes, or a release prompt could start with
   `/security-review`.
3. Tell the user which kind each one is, because a saved prompt is only text:
   - A **skill** in your own skills list can be named in the prompt ("then run the code-review skill on your
     changes"), and you can run it when the prompt is used.
   - A **command only the user can run** (most built-in ones, like `/compact` or `/model`) can't run from inside a
     prompt. Suggest it as something to type before or after the prompt instead, or as its own saved prompt.
4. Add them to the prompt only when the user says yes, then save it.

When you write or expand a prompt, keep the user's own wording as the base, say what you added, and show the full
text before saving it unless they asked you to save it straight away.

## Not for you to do

- Don't send, run or act on a saved prompt as if the user had typed it. Saved prompts are theirs to use.
- If you were given `/prompt <name>`, `/prompt send <name>` or `/prompt box <name>` (the panel passes it on when it
  finds no prompt by that name, or isn't running), don't render or carry out that prompt. Run `list`, then say that no
  prompt by that name was found (naming the closest ones), or, if one is listed, that `/ccp-<name>` puts it in the box.
- Don't paste a saved prompt's text back into the chat unless they ask to see it.
