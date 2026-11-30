# Livewire

A live board around one terminal, in red, cyan and teal on near-black, for watching many Claude Code agents at a glance and answering them without leaving the terminal you are typing in. A strip across the top counts who is working, who needs you, who delivered and who rests; a rail on the left holds every space as a group of slots, one per agent; a wire under the terminal scrolls every move the agents make; and a wall on the right puts the agent that is waiting on you in front as a call, with its question and keyed answers, above the finished agents and a module with a live trace for each working one. Yellow appears only where something wants you.

![Livewire](preview.png)

## What you see

The window has no title bar. Top to bottom: the head (46 px), then a row of the desk (the rail, the terminal and the wire under them) and the wall (432 px, full height under the head). Nothing floats over the terminal and nothing can be resized.

Colours: background `#0b0406`, panels `#14070a`, rules `#5c2024`, coral `#ff5c4d` for labels and rules, cyan `#5ef6ff` for live things and key boxes, teal `#2ad2c9` for counts and fills, green `#1ded83` for delivered, yellow `#f3e600` only for what wants you, dim red `#a8524c` for secondary text, idle pips `#4a1c20`, pale text `#c9fbff`. Labels and figures are Rajdhani (Medium, SemiBold, Bold); events, commands and small text are JetBrains Mono (ships with Herdr); the terminal is IBM Plex Mono with the `livewire` theme (background `#050a0c`, foreground `#9aeef7`, cursor `#5ef6ff`) at 0.93 opacity. Every block lays a faint coral dot grid under its content and fine scanlines over it. Panels have one cut corner, bottom right.

- **Head (46 px, drags the window):** 78 px kept for the window buttons, then `HERDR//LIVE` in coral (it steps sideways for a quarter second every five seconds), four figures with their words (WORKING, NEED YOU in yellow when above zero, DELIVERED, DORMANT), the shown space's tabs (28 px high) with a plus for a new one, and the time as HH:MM:SS at the right. A 1 px coral rule under it.
- **Rail (176 px):** one group per space in Herdr's order, under a section per machine when there is more than one. A group is the space's name (capitals) and `AGENTS n`, or `WAITING` and the oldest wait's clock when an agent there waits on you; then its slots in rows of four, each a square with corner brackets and the agent's gate code: working is a teal fill with a cyan code, delivered green, dormant a dim outline, waiting solid yellow with a dark code. The agent shown in the terminal has a cyan outline. Spaces with no agent are gathered under one folded line per section that opens to their names. `+ NEW SPACE` at the end. The rail scrolls with a thin thumb; a waiting group scrolled out of view is pinned to the edge.
- **Terminal:** Herdr's own tab block. Panes have a 6 px gap, square corners, a 1 px coral border (cyan when focused), a 0.38 veil on unfocused panes, and a 30 px strip on top drawn by Livewire: a slanted plate with the agent's gate, its tab name, its profile, a status chip (`LINK ACTIVE`, `DELIVERED`, `DORMANT`, `ON HOLD mm:ss`), its branch, MEM pips for context used, the session (the name Claude Code gave it, as the activity hook records it, else its title; at most 220 px) and the folder (`~` for home, a worktree as repo and worktree; at most 280 px), and split, zoom and close buttons. A piece that does not fit is left out whole, never squeezed over its neighbour: the branch goes first, then the profile, the folder and the session. A pane with no agent shows its program or title and the folder.
- **Wire (132 px, under the rail and the terminal):** three panels. `HERD ACTIVITY` (232 px): one cyan trace for all agents together and three figures, events/min, calls today and mean reply. `THE WIRE`: the events, oldest at the top and newest at the bottom, each a time (HH:MM:SS), gate, verb (EDIT, READ, SEARCH, BASH, TEST, WEB, TASK, PROMPT, COMPACT, DONE, CALL, YOU) and target; CALL lines are yellow, YOU lines white; it keeps the last 100 and scrolls. `RAM` (330 px): the `CLAUDE` row with ten pips and the percentage left of the five-hour limit, and `WK` and the percentage left of the weekly limit; `RESET` with full pips when the window's reset has passed, `NO READING` when there is no figure, yellow under 20 % left.
- **Wall (432 px):** top to bottom: the call (yellow outline, `#1c1505` panel) and up to three queued calls (`CALL WAITING`, gate, name, the ask, clock; then `+n MORE`); up to two delivered agents (green outline, gate, name, the agent's last summary, a facts line of edits, files and tests, `REVIEW` and `DISMISS`); the working agents as modules, two to a row (gate plate, name, profile mark, a cyan trace, `LOAD` ten pips, `MEM` ten pips and a percentage, one diamond per running sub-agent, the last three events, the current act and target, `OVERHEAT` on a coral tag when its latest test run failed), then one-line rows when modules no longer fit; last, `DORMANT` and the resting agents' names as chips, cut to fit with `+n`.
- **The call:** a header bar (`INCOMING CALL` for the first 1.5 s, then `ON HOLD`; `QUESTION` or `PERMISSION · TOOL`; the wait clock, large), a 106 px portrait with a sigil drawn from the agent's terminal address and a ring that pulses out of it, the profile, the tab's name, `TASK` (the first line of what the agent was asked) and `LAST` (its act and target), a permission's command or file with its folder, the question in yellow, one row per keyed option (key box, label, the option's own description under it), the options without a key on one dim line, and a footer (`KEYS LIVE IN 1.5 S` then `KEYS LIVE`, its place in the queue, `OPEN`).
- **Boot:** when the layout opens and the first load is done, a frameless overlay at nine tenths strength covers the window for two seconds with `HERDR//LIVE`, `JACKING IN · n AGENTS FOUND` and `LINK ESTABLISHED`.

## How it behaves

- **Working:** teal slot that flashes when the agent has an event, a module (or row) on the wall whose trace jumps on each event and settles flat within about two seconds, LOAD from its events in the last eight seconds, its events on the wire. Counted under WORKING.
- **Blocked (waits on you):** yellow slot, the group shows `WAITING` and the clock, NEED YOU rises, a `CALL` line on the wire, and the agent becomes a call on the wall unless it is the one in the terminal. While any call exists the head, rail, wire and wall each draw a 2 px yellow line on the side that faces the terminal, so the terminal is framed in yellow. The oldest wait is in front; a click on a queued row puts that one in front until it ends.
- **Done:** green slot, a delivered card (up to two, then `+n MORE`). `REVIEW` goes to the agent, `DISMISS` hides the card until its status next changes. Counted under DELIVERED.
- **Idle:** dim slot and a chip on the DORMANT line. Counted under DORMANT.
- **Answering:** keys do nothing for the first 1.5 s a call is in front. Then a click on a keyed row, `ctrl-shift-1` to `ctrl-shift-4` for options 1 to 4, or `cmd-shift-y` / `cmd-shift-n` for a permission's Yes and No send that digit, only if the agent is still blocked on the same turn and its screen still shows the same menu. Options five to nine are click only. Questions key every real option; permissions key exactly Yes and No; at most nine. A second press while one is sending is ignored. A sent answer shows `CALL ENDED` and `SENT n Label` for about a second and a `YOU` line on the wire; a refused one shows `NOT SENT` (the prompt changed, could not send) and the menu as it now is.
- **Clicks:** a slot, module, row, chip or `OPEN` goes to that agent (space, tab, pane). A space's name selects it; double click renames it; a group can be dragged to reorder spaces; the quiet-spaces line and machine sections fold and unfold (quiet spaces start folded, machines open). A tab in the head selects it, double click renames it. Pane strip buttons split right, zoom and close.
- **What moves:** traces, slot flashes, new wire lines, LOAD pips, the call's ring, wait clocks, the time, the title's step. Nothing moves and nothing is read while the window is not visible.
- **Loading:** the head loads on every change in `~/.local/state/colony` and every 3 s, and publishes one shared value `livewire` that the other roles draw from. Events are made by comparing each agent's state file with the last read; the first load after opening or after the window was hidden records none.
- **Markdown:** a Cmd-click (Ctrl-click elsewhere) on a `.md` or `.markdown` path in a terminal opens it rendered in a pane to the right of that terminal: a 30 px header with the file's name, its folder (with `machine:` before it for another machine) and `Reload`, then the rendered text, selectable. A path with a line after it (`plan.md:12`, `plan.md#L5-L12`) puts `line n` in the header and marks that line (the first of a range) in the theme's selection colour and scrolls it into view (it lands at the nearest edge, usually the bottom): the file is drawn as up to three Markdown views split at the blank lines around that line, never inside a code fence, and the scroll area reveals the middle one once per click. A repeat click on the same line scrolls there again. A second click in the same tab shows the new file in that pane instead of opening another. A file on this computer reloads when it changes; one on another machine is read once per click or `Reload`. A missing file says `No file at <path>`. Other links open as Herdr opens them.
- **Profiles:** an agent whose Claude config folder is the default (`~/.claude` or none) is `CLAUDE DIRECT`; any other config folder shows that folder's name in capitals as its profile label. To name one, give the head block a `profiles` prop: `{ "<folder name>": { "label": "WORK", "mark": "WK" } }`; the mark appears on that profile's modules.

## Set up

Livewire reads two files per terminal that Claude Code itself writes through two small programs in `mods/livewire/hook/`. Install both for **each Claude Code profile you use**: the default one reads `~/.claude/settings.json`, and a profile started with `CLAUDE_CONFIG_DIR=<folder>` reads `<folder>/settings.json`.

**The activity hook** (`activity.py`, needs `python3`). Merge this into the profile's `settings.json`, keeping any hooks already there (add the entry to an event's list if the event is already present):

```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "PreToolUse": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "PostToolUse": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "PostToolUseFailure": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "SubagentStart": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "SubagentStop": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "PreCompact": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "python3 \"$HOME/.config/herdr-app/mods/livewire/hook/activity.py\"", "async": true, "timeout": 5 }] }]
  }
}
```

It writes `~/.local/state/colony/<terminal>.json` and `feed.jsonl` there, and does nothing outside a Herdr terminal. It takes effect for sessions started after the edit.

**The meter** (`meter.sh`, needs `jq`). It reads the status line's input on stdin and writes `~/.local/state/herdr-meter/<terminal>.json`; it prints nothing.

- No status line yet: add this to the profile's `settings.json` (the status line then shows nothing, and the meter is fed):

  ```json
  "statusLine": { "type": "command", "command": "bash \"$HOME/.config/herdr-app/mods/livewire/hook/meter.sh\"" }
  ```

- A status line script already: in that script, right after it reads its input into a variable (here `input`), add one line:

  ```bash
  printf '%s' "$input" | bash "$HOME/.config/herdr-app/mods/livewire/hook/meter.sh"
  ```

**Without them:** agents still appear in the rail, the head counts and the wall, and calls still read the waiting agent's screen and send answers. Without the activity hook there are no traces, no LOAD, no events on the wire, no TASK and LAST on a call, and a working agent is a one-line row with no trace. Without the meter there is no MEM and RAM reads `NO READING`.

## Built from

- **Layout** `layouts/livewire.json`: a column (`titlebar: none`, `traffic_lights: [14, 17]`, `resizable: false`, `padding: 0`, `theme: livewire`, accent `#ff5c4d`, `font: IBM Plex Mono`, `ui_font: Rajdhani`, `terminal_opacity: 0.93`, background `#0b0406`, `preview: layouts/livewire.svg`) of `head` (block, 46 px, `window_drag`) and `floor` (row) holding `desk` (column: `screen`, a row of `rail` 176 px and `main`, then `wire` 132 px) and `wall` (432 px). `main` is `{ "tab": "active", "pane": { gap 6, radius 0, veil 0.38, lone, border 1 px #ff5c4d, focus 1 px #5ef6ff, header: the livewire mod with role pane, 30 px, top, always } }`. `themes/livewire.json` is the terminal theme.
- **One mod** `mods/livewire/` (`mod.json`: `place: none`), split by the `role` prop in `main.js`: `head` (head.js, the only loader and publisher, opens the boot), `rail`, `wire`, `wall` (the only command listener and the only sender), `pane` (the pane strip), `boot`. A missing role is `wall`. The head also takes the optional `profiles` prop. `scene.js` and `herd.js` are pure (no imports): the crew, events, calls, fit, RAM rows, menu reading and keyed options. `loader.js` and `load.js` read the machine, `press.js` guards a send, `look.js` holds colours, fonts, panels, pips, edges and the patterns.
- **A second mod** `mods/md-view/` (`mod.json`: `place: none`, `link_handlers: [{ kind: file, pattern: (?i)\.(md|markdown)(:\d+([:-]\d+)?|#L\d+(-L?\d+)?)?$ }]`, so `plan.md:12` and `plan.md#L5-L12` open here too), turned on by the layout's `link_handlers: ["md-view"]`. `link.js` exports `handleLink`: it resolves the file (Herdr's path here; on another machine the raw text against the terminal's folder, without its `:line` or `#L` suffix; a `~` path or a URI is passed on), records it in the shared value `md-view` under the clicked tab, and runs `pane.split {pane, direction: right, mod: md-view, props: {tab, file: {path, machine}}}` unless the tab already has an `md-view` pane. `main.js` shows the tab's latest file from `md-view`, else its props, with `TextView.markdown`, colours from `theme()`, and `watchFolder` on the file's folder. `scene.js` is pure.
- **Shipped pieces:** the `pane` mod's icons (`mods/pane/*.svg`) for the strip buttons; JetBrains Mono.
- **herdr functions:** `agents`, `terminals`, `spaces`, `machines`, `focused`, `panes`, `shared` / `setShared`, `run`, `nextCommand`, `openOverlay`, `watchFolder`, `readTextFile`, `exec`, `hc`, `home`, `closeOverlay`, `props`, `settings`, `checking`, `window`. Commands run: `space.select`, `space.new`, `space.rename`, `space.move`, `tab.select`, `tab.rename`, `pane.focus`, `pane.split`, `pane.zoom`, `pane.close`.
- **Programs:** `sh -c` (through `exec`) to read state and meter files on another machine, `hc` (get, read, keys) through the `hc` function to read a waiting agent's record and screen and send a digit. The two hooks are run by Claude Code, not by the mod.
- **Keys** `keys.json`, section `layout:livewire`: `ctrl-shift-1`..`ctrl-shift-4` to `livewire.option-1`..`livewire.option-4`, `cmd-shift-y` to `livewire.yes`, `cmd-shift-n` to `livewire.no`.
- **Art:** `art/dots.svg` and `art/scan.svg` (1960 x 420 tiles, laid 2 across and 6 down), Rajdhani and IBM Plex Mono in `fonts/` with their OFL licences.

## Watch out

- The mod reads files outside its folder: `~/.local/state/colony/` and `~/.local/state/herdr-meter/`, and the same folders on another machine through `exec`. It sends keys to a waiting agent's terminal.
- The state folder is named `colony` and other boards may write it too: register only one hook that writes `~/.local/state/colony` per profile, or each event is counted twice.
- The board shows each agent's latest act, not a full log: calls made between two loads and overwritten in the state file are not seen. Events are not stored; a restart starts empty.
- `md-view` reads any Markdown file someone Cmd-clicks, on this computer or on the terminal's machine, and only reads it.
- `readLocalStates` throws on a state file that is not JSON; the hook writes through a rename so a half file should not happen.
- Fit is measured: the rail folds groups to one line and the wall turns modules into rows when the block is short. Reported sizes are window px, so every role divides by the `zoom` setting.
- The app has no text glow; `glow()` returns its element unchanged. The dot grid and scanlines are pictures tiled 2 by 6 because a single picture larger than 1960 x 420 drew nothing.
- Agents on another machine appear and can be opened, but get no keyed options; their meters show only if `meter.sh` runs there too.
- A waiting agent's start time comes from `hc get` for the same blocked turn; when it cannot be read the clock is blank, not guessed.
- Assumes `python3` and `jq` on the path, and a Claude Code recent enough to send `rate_limits` and `context_window` to the status line.

## Done when

- `herdr-app check mods/livewire` exits 0 and `layout.switch livewire` shows the head, rail, terminal, wire and wall at the sizes above with no title bar.
- With the hooks installed, a prompt to an agent puts `PROMPT` then its tool verbs on the wire within a few seconds, flashes its slot, and moves its module's trace and LOAD.
- An agent asking a question while another terminal is shown turns its slot yellow, frames the terminal in yellow, and rings a call on the wall with the question and one keyed row per option; `ctrl-shift-2` after 1.5 s answers option 2 and the call shows `CALL ENDED`.
- A press during the first 1.5 s sends nothing.
- `MEM` on a working module and the `CLAUDE` RAM row show figures once the status line has run with `meter.sh`.
- A finished agent shows a delivered card; `DISMISS` hides it until its status changes.
- `herdr-app check mods/md-view` exits 0, and a Cmd-click on a `.md` path opens it rendered in a pane to the right; saving the file updates the pane within a second or two.
- A session started with `CLAUDE_CONFIG_DIR` set to another folder shows that folder's name as its profile in the pane strip and on its call.
