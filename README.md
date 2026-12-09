# Livewire

A live board layout for the [Herdr](https://herdr.dev) desktop app: watch many Claude Code agents at a glance and answer them without leaving the terminal you are typing in.

![Livewire](preview.png)

## Install

Ask your agent in Herdr:

> Add the Herdr layout at https://github.com/iceinvein/herdr-livewire, including the two hooks in its recipe's Set up section.

Your agent reads [RECIPE.md](RECIPE.md) and the files, tells you what the layout runs and reads, copies the layout, theme and mod into `~/.config/herdr-app`, merges the key chords and switches to it. Switch back to your own layout with `ctrl-shift-l`; deleting the files removes it.

The two hooks (an activity hook and a status line meter) go into your Claude Code settings, once per profile you use. Without them Livewire still shows every agent and lets you answer calls, but the traces, activity, wire and MEM stay empty. [RECIPE.md](RECIPE.md) has the exact entries under Set up.

## What you get

- **Rail:** every space as a card with its branch, last commit and tests, a line per active agent saying what it is doing, and a log of finished turns under them, with remote machines in their own sections. It scrolls and folds for many spaces, and a waiting agent is never lost off-screen.
- **Calls:** the agent waiting on you comes up on the right with its question and keyed answers (`ctrl-shift-1` to `4`, `cmd-shift-y` and `cmd-shift-n`), after a short hold so a stray key cannot answer a prompt you have not read.
- **Wire:** every move the agents make, scrolling back through the last hundred.
- **Modules:** a live trace, load and context use for each working agent.
- **Ledger:** today's commits, and how long you kept the agents waiting and on what.
- **Pane strips:** the agent, its session, folder or worktree, branch and status on every pane.
- **Markdown and code:** Cmd-click a `.md` path in a terminal and it opens rendered in a pane beside it, following the file as it changes; a code file opens there too, at the line you clicked.
- **Look:** a cyberpunk palette with its own terminal theme and IBM Plex Mono.

Yellow appears only where something wants you.

## Licence

MIT, see [LICENSE](LICENSE). The fonts in `mods/livewire/fonts/` are under the SIL Open Font License, whose text sits beside them.
