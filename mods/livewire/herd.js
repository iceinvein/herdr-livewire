// Copied from herd-core/herd.js by herd-core/sync.mjs. Edit it there and run the script again.
// The herd as Herdr's facts show it: who needs you, who finished, who works. No imports, so node can test it and the mod can share it.

// Drops a status glyph or spinner an agent puts before its title ("⠋ Refactoring", "✳ Sweeper").
export const cleanTitle = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();

const short = (s, n) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

// A remote agent's address is "<machine>/<terminal>"; a bare one is on this computer.
export const machineOf = (address) => (address.includes("/") ? address.slice(0, address.lastIndexOf("/")) : null);

export const termOf = (address) => address.slice(address.lastIndexOf("/") + 1);

// Herdr names a tab by its number until someone renames it; a number says nothing about the agent.
export function tabName(a) {
  return /^\d+$/.test(a.tab_name ?? "") ? cleanTitle(a.title) || a.program?.name || a.tab_name : a.tab_name;
}

// Lines agents mark as their own output (Claude Code's ⏺, Codex's •), unlike spinners, tips and recaps.
const MARK = /^\s*[⏺•●]\s*/u;
const RULE = /^\s*─{10,}\s*$/;
// Spinners, recaps, tips and status rows: the agent's chrome, never its words.
const CHROME = /^\s*[✻✶✳✢✽※]|esc to interrupt|^\s*(⎿\s*)?Tip:/u;

/** The agent's own latest words on its screen: above its input box, without a side panel. */
export function screenLine(tail) {
  const lines = (tail ?? "").split("\n")
    .filter((l) => !l.startsWith("[hc]"))
    .map((l) => l.replace(/\s+│.*$/, "").trimEnd());
  // Claude Code and Codex draw their input box between two rules; everything under it is chrome.
  const rules = lines.flatMap((l, i) => (RULE.test(l) ? [i] : []));
  const body = rules.length >= 2 ? lines.slice(0, rules.at(-2)) : lines;
  const marked = body.findLast((l) => MARK.test(l) && !CHROME.test(l));
  // Its output can scroll off under a long tool result: then the latest line that isn't chrome.
  const line = marked ? marked.replace(MARK, "") : body.map((l) => l.replace(/^[\s❯>›⎿└]+/, "")).findLast((l) => l.trim() && !CHROME.test(l));
  return line ? short(line.trim(), 200) : null;
}

/** The question on a blocked agent's screen: the last sentence there that asks one. */
export function screenQuestion(tail) {
  const asks = (tail ?? "").split("\n").flatMap((l) => l.trim().split(/(?<=[.!?])\s+/)).filter((s) => s.endsWith("?"));
  return asks.length ? short(asks.at(-1), 200) : null;
}

/**
 * Adds each agent's status when it changes, and drops what is older than keep (ms) before now.
 * The first status seen for an agent is marked unknown: it may have held it long before we looked.
 */
export function recordStatus(history, agents, now, keep) {
  const out = {};
  const live = new Set(agents.map((a) => a.address));
  for (const [address, list] of Object.entries(history)) out[address] = [...list];
  for (const a of agents) {
    const list = out[a.address];
    if (!list) out[a.address] = [{ s: a.status, at: now, known: false }];
    else if (list.at(-1)?.s !== a.status) list.push({ s: a.status, at: now, known: true });
  }
  const cutoff = now - keep;
  for (const [address, list] of Object.entries(out)) {
    // The entry in force when the window opens stays: it says what the agent was doing then.
    const first = list.findLastIndex((e) => e.at <= cutoff);
    out[address] = first > 0 ? list.slice(first) : list;
    if (!live.has(address) && out[address].at(-1).at < cutoff) delete out[address];
  }
  return out;
}

const slim = ({ address, pane, space, space_name, tab, tab_name, status, title, program }) =>
  ({ address, pane, space, space_name, tab, tab_name, status, title, program: { name: program?.name } });

/**
 * The agents last seen on each machine ("" for this computer), so an unreachable one still shows them.
 * Returns the same object when nothing changed, so a caller can skip writing it.
 */
export function remember(remembered, agents, machines) {
  const down = new Set(machines.filter((m) => m.layout === "unavailable").map((m) => m.name ?? ""));
  const byMachine = {};
  // A ready machine with no agent left forgets them, or closed agents would return as offline rows.
  // A loading one is not known to be reachable yet, so it keeps them like an unavailable one.
  for (const m of machines) if (m.layout === "ready") byMachine[m.name ?? ""] = [];
  for (const a of agents) (byMachine[machineOf(a.address) ?? ""] ??= []).push(slim(a));
  let out = remembered;
  for (const [m, list] of Object.entries(byMachine)) {
    if (down.has(m) || JSON.stringify(remembered[m] ?? []) === JSON.stringify(list)) continue;
    if (out === remembered) out = { ...remembered };
    out[m] = list;
  }
  return out;
}

/** A machine's hook state dump ("S<TAB>terminal<TAB>json" lines) as states keyed by agent address. */
export function parseStateDump(stdout, machine) {
  const states = {};
  for (const line of stdout.split("\n")) {
    const [kind, term, ...rest] = line.split("\t");
    if (kind !== "S") continue;
    states[machine == null ? term : `${machine}/${term}`] = JSON.parse(rest.join("\t"));
  }
  return states;
}

/** Terminals running an agent program that never reported a status, so they are missing from the herd. */
export function unreported(terminals) {
  return terminals.filter((t) => t.program?.agent === true && (t.status == null || t.status === "")).length;
}

const GROUP = ["blocked", "done", "working", "idle"];
// Waits oldest first (the longest is the most overdue); finished and resting newest first.
const OLDEST_FIRST = new Set(["blocked", "working"]);

function bySince(x, y) {
  if (x.since == null || y.since == null) return (x.since == null) - (y.since == null);
  return OLDEST_FIRST.has(x.status) ? x.since - y.since : y.since - x.since;
}

const byUrgency = (x, y) => x.offline - y.offline || GROUP.indexOf(x.status) - GROUP.indexOf(y.status) || bySince(x, y);

// The hook writes "Allow <tool>?" or "Allow <tool>: <target>?" for a permission prompt.
const PERMISSION_TEXT = /^Allow ([^\s:?]+)(?:: [\s\S]*)?\?$/;
// The hook files a question (AskUserQuestion) or a plan (ExitPlanMode) as a permission about 25 ms after
// writing it as what it is, and Enter there would pick whichever option is highlighted.
const NOT_PERMISSIONS = new Set(["AskUserQuestion", "ExitPlanMode"]);

const toolOf = (waiting) => PERMISSION_TEXT.exec(waiting?.text ?? "")?.[1] ?? null;

const placeholder = (waiting) => waiting?.kind === "permission" && NOT_PERMISSIONS.has(toolOf(waiting));

/** Whether a key may answer this wait: only a permission prompt whose text says what it permits. */
export function answerableWait(waiting) {
  const tool = toolOf(waiting);
  return waiting?.kind === "permission" && tool !== null && !NOT_PERMISSIONS.has(tool);
}

/** Whether the headline has to come from the agent's screen because the hook gave nothing to show. */
export function needsScreen(status, state) {
  if (status === "blocked") return !state?.waiting || placeholder(state.waiting);
  if (status === "done") return !state?.summary;
  return false;
}

function headlineOf(status, state, tail) {
  if (status === "blocked") {
    const said = placeholder(state?.waiting) ? null : state?.waiting?.text;
    return said || screenQuestion(tail) || screenLine(tail) || "Waiting for you";
  }
  if (status === "done") return state?.summary || screenLine(tail) || null;
  return null;
}

/** One row per agent, most urgent first, with the remembered agents of unreachable machines last. */
export function buildHerd({ agents, machines, states, tails, history, remembered, now }) {
  const live = new Set(agents.map((a) => machineOf(a.address) ?? ""));
  const gone = machines
    .filter((m) => m.layout === "unavailable" && !live.has(m.name ?? ""))
    .flatMap((m) => remembered[m.name ?? ""] ?? []);
  const row = (a, offline) => {
    const state = states[a.address] ?? null;
    const last = history[a.address]?.at(-1);
    return {
      address: a.address,
      pane: a.pane,
      space: a.space,
      tab: a.tab,
      spaceName: a.space_name,
      tabName: tabName(a),
      machine: machineOf(a.address),
      status: a.status,
      since: last?.known ? last.at : null,
      headline: headlineOf(a.status, state, tails[a.address]),
      answerable: !offline && a.status === "blocked" && answerableWait(state?.waiting),
      waitingAt: state?.waiting?.at ?? null,
      offline,
    };
  };
  return [...agents.map((a) => row(a, false)), ...gone.map((a) => row(a, true))].sort(byUrgency);
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function elapsed(since, now) {
  if (since === null) return "";
  const span = now - since;
  if (span < MINUTE) return "NOW";
  if (span < HOUR) return Math.floor(span / MINUTE) + "M";
  if (span < DAY) return Math.floor(span / HOUR) + "H";
  return Math.floor(span / DAY) + "D";
}

export function clock(at) {
  if (at === null) return "";
  const time = new Date(at);
  return String(time.getHours()).padStart(2, "0") + ":" + String(time.getMinutes()).padStart(2, "0");
}

// Bijective base 26, like spreadsheet columns: there is no zero letter.
export function spaceLetter(position) {
  let letters = "";
  let rest = position;
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    letters = String.fromCharCode(65 + digit) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

export function gateCode(spacePosition, tabNumber) {
  return spaceLetter(spacePosition) + tabNumber;
}

export function gateOf(spaces, spaceId, tabId) {
  const spaceIndex = spaces.findIndex((space) => space.id === spaceId);
  if (spaceIndex === -1) return "";
  const tab = spaces[spaceIndex].tabs.find((candidate) => candidate.id === tabId);
  if (tab === undefined) return "";
  return gateCode(spaceIndex + 1, tab.index);
}

// A reset time that cannot be read leaves nothing to judge the reading by, so it counts as no window.
const resetOf = (window) => (window === undefined ? NaN : Date.parse(window.reset_at));

// A window whose reset time has passed was read before that reset, so its number no longer holds.
function windowLeft(window, now) {
  const reset = resetOf(window);
  if (!Number.isFinite(reset) || reset <= now) return null;
  return Math.round(Math.min(Math.max(1 - window.utilization, 0), 1) * 100);
}

function hasReset(window, now) {
  const reset = resetOf(window);
  return Number.isFinite(reset) && reset <= now;
}

function untilReset(window, now) {
  const reset = resetOf(window);
  if (!Number.isFinite(reset) || reset <= now) return "";
  const minutes = Math.floor((reset - now) / MINUTE);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? hours + "H" + (minutes % 60) + "M" : minutes + "M";
}

// A quota pool is named by an id; the backend that draws on it is the name a person knows.
export function fuelLines(status, now) {
  const usage = status.routing?.usage ?? [];
  const backends = status.routing?.backends ?? [];
  const pools = [...new Set(usage.map((u) => u.pool))];
  return pools.map((pool) => {
    const five = usage.find((u) => u.pool === pool && u.window === "5h");
    const week = usage.find((u) => u.pool === pool && u.window === "7d");
    return {
      pool: backends.find((b) => b.quota_pool === pool)?.id ?? pool,
      fiveLeft: windowLeft(five, now),
      weekLeft: windowLeft(week, now),
      resetsIn: untilReset(five, now),
      fiveReset: hasReset(five, now),
      weekReset: hasReset(week, now),
    };
  });
}

const isRule = (line) => /^[─╌▔]+$/.test(line.trim());
const isBlank = (line) => line.trim() === "";
const indentOf = (line) => line.length - line.trimStart().length;

function optionOf(line) {
  const found = /^(\s*(❯\s+)?)(\d+)\.\s+(.*)$/.exec(line);
  if (found === null) return null;
  return { column: found[1].length, marked: found[2] !== undefined, n: Number(found[3]), label: found[4].trim() };
}

// A digit is only safe to send when the prompt's numbered menu is the last thing on the screen, so the menu is read from the bottom up and anything unexpected is no menu.
export function readMenu(screen) {
  const lines = (screen ?? "").split("\n").filter((line) => !line.startsWith("[hc]"));
  let at = lines.length - 1;
  while (at >= 0 && isBlank(lines[at])) at--;
  if (at >= 0 && lines[at].includes("Esc to cancel")) at--;
  while (at >= 0 && isBlank(lines[at])) at--;
  if (at < 0) return null;

  const lowest = optionOf(lines[at]);
  if (lowest === null) return null;
  const found = [];
  // Read upwards, so the lines met before an option are the ones under its label.
  let under = [];
  for (; at >= 0; at--) {
    const line = lines[at];
    const option = optionOf(line);
    if (option !== null) {
      if (option.column !== lowest.column) return null;
      found.unshift({ ...option, notes: under.join(" ") });
      under = [];
      if (option.n === 1) break;
    } else if (!isBlank(line) && !isRule(line)) {
      if (indentOf(line) <= lowest.column) return null;
      under.unshift(line.trim());
    }
  }
  if (at < 0) return null;
  if (found.some((option, i) => option.n !== i + 1)) return null;
  const marked = found.filter((option) => option.marked);
  if (marked.length !== 1) return null;

  at--;
  while (at >= 0 && isBlank(lines[at])) at--;
  const asked = [];
  for (; at >= 0 && !isBlank(lines[at]) && !isRule(lines[at]); at--) asked.unshift(lines[at].trim());

  // A strip of tabs over the question means more than one answer is being collected, and a menu with no rule above it has its top out of sight, so neither can be answered by one digit.
  const isStrip = (line) => line.includes("Submit") || line.trimStart().startsWith("←");
  let single = false;
  for (; at >= 0; at--) {
    if (isRule(lines[at])) {
      single = true;
      break;
    }
    if (isStrip(lines[at])) break;
  }
  // With no blank line under it the strip reads as part of the question, and a menu with no question cannot be matched to what the agent asked.
  if (asked.length === 0 || asked.some(isStrip)) single = false;
  if (found.some((option) => option.label.startsWith("["))) single = false;

  return { question: asked.join(" "), options: found.map(({ n, label, notes }) => ({ n, label, notes })), marked: marked[0].n, single };
}

// A key is offered only where its digit means one known thing: never a row that opens a text box, and for a permission never a Yes that also changes a setting.
export function keyedOptions(kind, menu) {
  if (menu == null || !menu.single || menu.marked !== 1) return [];
  // A number above 9 is two key presses, and the first would already choose.
  const oneKey = menu.options.filter((o) => o.n <= 9);
  if (kind === "question") {
    return oneKey.filter((o) => !o.label.startsWith("Type something") && !o.label.startsWith("Chat about this")).map((o) => o.n);
  }
  if (kind === "permission") {
    return oneKey.filter((o) => o.label === "Yes" || o.label === "No").map((o) => o.n);
  }
  return [];
}

export function sameMenu(a, b) {
  if (a == null || b == null) return false;
  return (
    a.question === b.question &&
    a.marked === b.marked &&
    a.single === b.single &&
    a.options.length === b.options.length &&
    a.options.every((option, i) => option.n === b.options[i].n && option.label === b.options[i].label)
  );
}

// Herdr describes a terminal in two shapes: terminals() keeps the status word in status and the report beside it, hc get puts the report itself under status. Both are read into one shape so the checks before a key cannot differ by source.
export function recordOf(raw) {
  const report = (raw?.status !== null && typeof raw?.status === "object" ? raw.status : raw?.report) ?? null;
  return {
    state: report?.state ?? (typeof raw?.status === "string" ? raw.status : null),
    turn: raw?.turn ?? null,
    kind: report?.kind ?? null,
    msg: report?.msg ?? null,
    at: raw?.status_ms ?? null,
  };
}
