// The board's rules: who the crew are and what each of them just did. No imports, so node can test it.

export const VERBS = {
  editing: "EDIT", reading: "READ", searching: "SEARCH", running: "BASH", testing: "TEST",
  web: "WEB", delegating: "TASK", thinking: "PROMPT", compacting: "COMPACT", done: "DONE",
};

export function verbOf(act) {
  return VERBS[act] ?? act.toUpperCase();
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The hook's test and commit marks outlive a task, so only those made since its prompt count.
export function factsOf(state) {
  if (state === null) return "";
  const out = [];
  const task = (at) => at != null && at >= (state.promptAt ?? 0);
  if (state.edits) out.push(plural(state.edits, "edit", "edits"));
  if ((state.files?.length ?? 0) > 1) out.push(plural(state.files.length, "file", "files"));
  if (state.tests && task(state.tests.at)) out.push(state.tests.ok ? "tests ✓" : "tests ✗");
  if (state.failures && state.act !== "done") out.push(plural(state.failures, "failure", "failures"));
  if (task(state.commitAt) && !task(state.pushAt)) out.push("committed");
  if (task(state.pushAt)) out.push("pushed");
  if (state.subs) out.push(plural(state.subs, "helper", "helpers"));
  return out.join(" · ");
}

export function profileOf(configDir) {
  if (configDir == null) return null;
  const folder = configDir.replace(/\/+$/, "");
  if (folder === "" || folder.endsWith("/.claude")) return "direct";
  return folder.split("/").pop();
}

export function memberOf(row, extra) {
  const { meter } = extra;
  // A lookup that finds no state file gives undefined.
  const state = extra.state ?? null;
  return {
    address: row.address,
    pane: row.pane,
    space: row.space,
    tab: row.tab,
    spaceName: row.spaceName,
    tabName: row.tabName,
    gate: extra.gate,
    machine: row.machine,
    offline: row.offline,
    status: row.status,
    since: row.since,
    // The start of a wait is in Herdr's record, which the loader reads only for agents that are waiting.
    waitSince: null,
    shown: extra.shown,
    message: row.headline,
    hasState: state !== null,
    act: state?.act ?? null,
    target: state?.target ?? null,
    subs: state?.subs ?? 0,
    overheat: state?.tests?.ok === false,
    summary: state?.summary ?? null,
    // The name Claude Code gave the session (the one cross-session messages use), when the hook could read it.
    sessionName: typeof state?.session === "string" && state.session !== "" ? state.session : null,
    commitAt: typeof state?.commitAt === "number" ? state.commitAt : null,
    tests: state?.tests ?? null,
    facts: factsOf(state),
    profile: profileOf(meter?.config_dir),
    mem: meter?.context_used_pct ?? null,
  };
}

export function figuresOf(crew) {
  const figures = { working: 0, waiting: 0, delivered: 0, dormant: 0 };
  for (const member of crew) {
    if (member.offline) continue;
    if (member.status === "blocked") figures.waiting += 1;
    else if (member.status === "done") figures.delivered += 1;
    else if (member.status === "working") figures.working += 1;
    else figures.dormant += 1;
  }
  return figures;
}

// The wall's working agents: the one in the terminal first, so the agent being watched is the one read first.
export function cyberware(crew) {
  const working = crew.filter((member) => member.status === "working" && !member.offline);
  return [...working.filter((member) => member.shown), ...working.filter((member) => !member.shown)];
}

// The hook keeps only each agent's latest act, so an event is a difference between two reads of its state.
// Only a changed actAt counts: tool calls run in batches, so the counters cannot tell a batch from a repeat.
export function eventsOf(seen, crew, states, first) {
  const next = { ...seen };
  const events = [];
  for (const member of crew) {
    const state = states[member.address];
    if (!state) continue;
    const actAt = state.actAt ?? null;
    const last = seen[member.address];
    next[member.address] = { actAt };
    if (first || last === undefined || actAt === last.actAt) continue;
    // The hook can write counters before any act: such a state has no verb to show and none is made up.
    if (typeof state.act !== "string" || typeof actAt !== "number") continue;
    events.push({ at: actAt, address: member.address, gate: member.gate, verb: verbOf(state.act), target: state.target ?? "" });
  }
  return { seen: next, events };
}

export function keepEvents(events, more, limit) {
  return [...events, ...more].sort((a, b) => a.at - b.at).slice(-limit);
}

// The wire follows its newest line only while it is scrolled to its end; the px of slack is the host's rounding.
export function wirePinned(offset, viewport, content) {
  return offset + viewport >= content - 1;
}

// seenAt is the time of the newest line when the wire left its end, null while it is pinned.
export function newSince(events, seenAt) {
  if (seenAt === null) return 0;
  return events.filter((event) => event.at > seenAt).length;
}

export function callOrder(waiting, firstSeen) {
  const known = waiting.filter((w) => w.since !== null).sort((a, b) => a.since - b.since);
  const seenAt = (address) => {
    const at = firstSeen.indexOf(address);
    return at === -1 ? firstSeen.length : at;
  };
  const unknown = waiting.filter((w) => w.since === null).sort((a, b) => seenAt(a.address) - seenAt(b.address));
  return [...known, ...unknown].map((w) => w.address);
}

// A pick is of one call, not of an agent: once its agent waits on another turn that call has ended, and the pick with it.
export function frontOf(order, turns, pick) {
  if (pick !== null && pick.turn !== null && order.includes(pick.address) && turns[pick.address] === pick.turn) return pick.address;
  return order[0] ?? null;
}

export function contextOf(state, kind, command) {
  if (state === null) return { task: null, last: null };
  const said = [state.act, state.target].filter((part) => part != null).join(" ");
  // The hook cuts the act's target shorter than the permission's command and marks each cut with "…".
  const uncut = (text) => (text ?? "").replace(/…$/, "");
  const target = uncut(state.target);
  // The call shows a permission's command in its own block, so a last act that only repeats it says nothing.
  const repeats = kind === "permission" && target !== "" && uncut(command).startsWith(target);
  return { task: state.prompt ?? null, last: said === "" || repeats ? null : said };
}

// The hook writes a permission as "Allow <Tool>: <target>?", or "Allow <Tool>?" when the tool has no target.
const ALLOW = /^Allow ([^\s:?]+)(?:: ([\s\S]*?))?\??$/;

export function callOf(member, rec, state, menu, keys, place, of) {
  // Keys cannot reach another machine's terminal, so its call offers nothing to press.
  const remote = member.machine !== null;
  const shownMenu = remote ? null : menu;
  const kind = rec?.kind ?? null;
  const allow = kind === "permission" ? ALLOW.exec(state?.waiting?.text ?? "") : null;
  const command = allow?.[2] || null;
  return {
    address: member.address,
    gate: member.gate,
    tabName: member.tabName,
    profile: member.profile,
    remote,
    kind,
    tool: allow?.[1] ?? null,
    turn: rec?.turn ?? null,
    since: member.waitSince,
    ...contextOf(state, kind, command),
    command,
    cwd: state?.cwd ?? null,
    ask: shownMenu?.question || rec?.msg || member.message,
    menu: shownMenu,
    keys: remote ? [] : keys,
    place,
    of,
  };
}

export function queuedOf(member, rec) {
  return { address: member.address, gate: member.gate, tabName: member.tabName, ask: rec?.msg || member.message, turn: rec?.turn ?? null, since: member.waitSince };
}

// Fifteen bits of a hash of the address fill the left three columns; the other two mirror them.
export function sigil(address) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < address.length; i += 1) {
    hash = Math.imul(hash ^ address.charCodeAt(i), 0x01000193);
  }
  const cells = [];
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      const mirrored = column < 3 ? column : 4 - column;
      cells.push(((hash >>> (row * 3 + mirrored)) & 1) === 1);
    }
  }
  return cells;
}

export const HOLD_MS = 1500;

// A call that has just come up, come to the front or changed could take a press meant for what was there a moment before,
// so anything a press depends on is part of the key and a new key holds again.
export function holdKey(call) {
  return JSON.stringify([call.address, call.turn, call.place, call.menu, call.keys]);
}

export function pressable(held, key, now) {
  return held !== null && held.key === key && now - held.at >= HOLD_MS;
}

export function digitFor(call, command) {
  const keyed = (call.menu?.options ?? []).filter((o) => call.keys.includes(o.n));
  const numbered = /^option-([1-4])$/.exec(command);
  let digit = null;
  if (numbered !== null) digit = Number(numbered[1]);
  else if (command === "yes" || command === "no") {
    const label = command === "yes" ? "Yes" : "No";
    digit = keyed.find((o) => o.label === label)?.n ?? null;
  }
  return digit !== null && call.keys.includes(digit) ? digit : null;
}

// The call's parts, top to bottom, at the sizes the wall draws them: the fit of everything under the call rests on their sum.
export const CALL_BAR_H = 40, ARM_H = 6, CALL_BODY_H = 130, COMMAND_H = 58, ASK_H = 40, OPTION_H = 52, REST_H = 22;
// The footer keeps a gap above it, and the panel stays empty under it.
export const FOOTER_GAP = 6, FOOTER_H = 38, CALL_FOOT = 14;

export function callHeight(call) {
  const frame = CALL_BAR_H + ARM_H + CALL_BODY_H + ASK_H + FOOTER_GAP + FOOTER_H + CALL_FOOT;
  if (call.menu === null) return frame;
  const commandBlock = call.command === null ? 0 : COMMAND_H;
  // A permission's Yes and No sit side by side on one row; a question's options take a row each.
  let rows = OPTION_H * call.keys.length;
  if (call.kind === "permission" && call.keys.length > 0) rows = OPTION_H;
  const rest = call.menu.options.some((o) => !call.keys.includes(o.n)) ? REST_H : 0;
  return frame + commandBlock + rows + rest;
}

// The rail: a group per space of this computer, then each other machine's section of its spaces.
// A remote space's id carries its machine's prefix, so ids alone keep a local and a remote space of one name apart.
export function railGroups(spaces, crew) {
  const groups = new Map();
  // A space Herdr no longer lists has no branch to show.
  const newGroup = (id, machine, name, branch) => ({
    key: id, machine, space: id, name, branch, slots: [], waiting: 0, oldest: null, commitAt: null, tests: null,
  });
  const section = (machine, members) => {
    for (const space of spaces) {
      if (space.machine === machine && members.some((member) => member.space === space.id)) {
        groups.set(space.id, newGroup(space.id, machine, space.name, space.branch));
      }
    }
    for (const member of members) {
      if (!groups.has(member.space)) groups.set(member.space, newGroup(member.space, machine, member.spaceName, null));
      const group = groups.get(member.space);
      group.slots.push({ address: member.address, gate: member.gate, status: member.status, shown: member.shown, offline: member.offline });
      if (member.commitAt != null && (group.commitAt === null || member.commitAt > group.commitAt)) group.commitAt = member.commitAt;
      if (member.tests != null && (group.tests === null || member.tests.at > group.tests.at)) group.tests = member.tests;
      if (member.status !== "blocked") continue;
      group.waiting += 1;
      if (member.waitSince !== null && (group.oldest === null || member.waitSince < group.oldest)) group.oldest = member.waitSince;
    }
    // A space with no agent is still drawn, since its name is the only way to edit it from this layout.
    for (const space of spaces) {
      if (space.machine === machine && !groups.has(space.id)) groups.set(space.id, newGroup(space.id, machine, space.name, space.branch));
    }
  };
  section(null, crew.filter((member) => member.machine === null));
  const machines = new Set([...spaces.map((space) => space.machine), ...crew.map((member) => member.machine)]);
  for (const machine of machines) {
    if (machine !== null) section(machine, crew.filter((member) => member.machine === machine));
  }
  return [...groups.values()];
}

// Herdr moves a space only among its own machine's, so a space of another machine is no target.
// The index is the target's place in Herdr's whole list, counted from 1, as space.move takes it.
export function moveIndex(spaces, fromId, overId) {
  if (fromId === overId) return null;
  const from = spaces.find((space) => space.id === fromId);
  const at = spaces.findIndex((space) => space.id === overId);
  if (from === undefined || at === -1 || spaces[at].machine !== from.machine) return null;
  return at + 1;
}

// The line marks where the dragged space lands: under a target further down, over one further up.
export function dropSide(spaces, fromId, overId) {
  if (moveIndex(spaces, fromId, overId) === null) return null;
  return spaces.findIndex((space) => space.id === fromId) < spaces.findIndex((space) => space.id === overId) ? "below" : "above";
}

// The rail's sizes, which it draws with and the fit counts with.
export const RAIL_TOP = 14;
// A space's card: room above its head, the head, the gap over each line under it, a dormant chip line, room below.
export const RAIL_CARD = { top: 6, head: 16, gap: 5, chips: 16, bottom: 7 };
// The line of a working, waiting or delivered agent: name and chip over what it is doing, or the name and chip alone.
export const RAIL_AGENT = { full: 26, compact: 14 };
export const RAIL_GAP = { full: 8, compact: 6 };
// Over each other machine's section.
export const RAIL_MACHINE_HEAD = 26;
// A space with no agent is its name alone, and the row its section's quiet spaces fold into is as high.
export const RAIL_EMPTY_ROW = 16;
// The line that starts a new space, at the end of this computer's section.
export const RAIL_NEW_SPACE = 16;

// An agent that is offline shows as dormant: what it last did is not what it is doing.
export const activeSlot = (slot) => !slot.offline && (slot.status === "working" || slot.status === "blocked" || slot.status === "done");

// The plus that starts an agent sits in the chip line, only in the full form and only for a space of this computer.
export function groupHeight(group, form) {
  if (group.slots.length === 0) return RAIL_EMPTY_ROW;
  const active = group.slots.filter(activeSlot).length;
  const chips = active < group.slots.length || (form === "full" && group.machine === null);
  return RAIL_CARD.top + RAIL_CARD.head + active * (RAIL_CARD.gap + RAIL_AGENT[form]) + (chips ? RAIL_CARD.gap + RAIL_CARD.chips : 0) + RAIL_CARD.bottom;
}

// The line under an active agent's name. Herdr's message for a waiting or delivered agent is already what it asks or its summary.
export function rosterLine(member) {
  if (member.status === "working") return { verb: member.act === null ? null : verbOf(member.act), text: member.target ?? "" };
  return { verb: null, text: member.message ?? "" };
}

// The hook appends one JSON object per line. A line cut short mid-write costs only itself.
export function feedEntries(text, machine) {
  const entries = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch (e) {
      console.error("livewire: a feed line is not JSON: " + line, e);
      continue;
    }
    entries.push({
      at: entry.at, address: machine === null ? entry.term : machine + "/" + entry.term, kind: entry.kind, text: entry.text,
      // Only a commit has a sha and only a wait a why, and lines written before the hook posted them have neither.
      sha: entry.sha ?? null, why: entry.why ?? null,
    });
  }
  return entries;
}

// The feed lines in a dump that prints them as "F<tab>json".
export function feedOfDump(dump) {
  return dump.split("\n").filter((line) => line.startsWith("F\t")).map((line) => line.slice(2)).join("\n");
}

// Every finished turn with a summary, newest first. An agent that has since gone has no gate to show.
export function deliveredOf(entries, crew, limit) {
  return entries
    .filter((entry) => entry.kind === "done" && typeof entry.text === "string" && entry.text !== "")
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((entry) => ({ at: entry.at, address: entry.address, gate: crew.find((m) => m.address === entry.address)?.gate ?? null, text: entry.text }));
}

// Folds are keyed "quiet:<section>" and "machine:<name>", true for folded: quiet spaces start folded, machines open.
function sectionRows(groups, section, folds) {
  const rows = groups.filter((g) => g.slots.length > 0).map((group) => ({ kind: "group", key: group.key, group, waiting: group.waiting }));
  const quiet = groups.filter((g) => g.slots.length === 0);
  if (quiet.length === 0) return rows;
  const key = "quiet:" + section;
  const open = folds[key] === false;
  rows.push({ kind: "quiet", key, section, count: quiet.length, open, waiting: 0 });
  if (open) rows.push(...quiet.map((group) => ({ kind: "empty", key: group.key, group, waiting: 0 })));
  return rows;
}

// The rail top to bottom: this computer's spaces and the new space line, then each other machine's heading and section.
export function railRows(groups, folds) {
  const rows = [...sectionRows(groups.filter((g) => g.machine === null), "local", folds), { kind: "new", key: "new", waiting: 0 }];
  const machines = [...new Set(groups.map((g) => g.machine))].filter((machine) => machine !== null);
  for (const machine of machines) {
    const mine = groups.filter((g) => g.machine === machine);
    const key = "machine:" + machine;
    const folded = folds[key] === true;
    // Only a folded section's heading stands for its waiting agents: an open one shows them in its groups.
    const waits = folded ? mine.filter((g) => g.waiting > 0) : [];
    const known = waits.map((g) => g.oldest).filter((at) => at !== null);
    rows.push({
      kind: "heading", key, machine, folded,
      waiting: waits.reduce((sum, g) => sum + g.waiting, 0),
      oldest: known.length === 0 ? null : Math.min(...known),
    });
    if (!folded) rows.push(...sectionRows(mine, machine, folds));
  }
  return rows;
}

function rowHeight(row, form) {
  if (row.kind === "group" || row.kind === "empty") return groupHeight(row.group, form);
  if (row.kind === "heading") return RAIL_MACHINE_HEAD;
  if (row.kind === "new") return RAIL_NEW_SPACE;
  return RAIL_EMPTY_ROW;
}

// A heading's own height holds the room under its rule, so the row after it takes no gap.
export function railOffsets(rows, form) {
  const tops = [];
  let y = RAIL_TOP;
  rows.forEach((row, i) => {
    if (i > 0) y += rowHeight(rows[i - 1], form) + (rows[i - 1].kind === "heading" ? 0 : RAIL_GAP[form]);
    tops.push(y);
  });
  const height = rows.length === 0 ? RAIL_TOP : y + rowHeight(rows[rows.length - 1], form);
  return { tops, height };
}

export function railForm(rows, height) {
  return railOffsets(rows, "full").height <= height ? "full" : "compact";
}

// The rows that stand for a waiting agent and lie wholly outside the view [top, bottom).
export function waitingOutside(rows, form, top, bottom) {
  const { tops } = railOffsets(rows, form);
  const above = [], below = [];
  rows.forEach((row, i) => {
    if (row.waiting === 0) return;
    if (tops[i] + rowHeight(row, form) <= top) above.push(i);
    else if (tops[i] >= bottom) below.push(i);
  });
  return { above, below };
}

// The wall's sizes, which it draws with and the fit counts with.
export const WALL_PAD = 12, WALL_GAP = 8, TITLE_H = 22, MODULE_H = 118, ROW_H = 32;
// The ledger under the agents: a commit line, the waits' figures, an agent's bar, and ASKED MOST with its chips.
export const COMMIT_H = 20, FIGURES_H = 40, BAR_H = 18, ASKED_H = 36;

// The gap kept under the title's room is the one over the ledger.
export function fitWall(height, taken, working) {
  const moduleRow = MODULE_H + WALL_GAP, row = ROW_H + WALL_GAP;
  const room = height - 2 * WALL_PAD - taken - TITLE_H - WALL_GAP;
  for (let moduleRows = Math.ceil(working / 2); moduleRows >= 0; moduleRows -= 1) {
    const modules = Math.min(working, moduleRows * 2);
    const rows = working - modules;
    if (moduleRows * moduleRow + rows * row <= room) return { modules, rows, hidden: 0 };
  }
  const rows = Math.max(0, Math.floor(room / row));
  return { modules: 0, rows, hidden: working - rows };
}

export function roomUnder(height, taken, modules, rows) {
  return height - 2 * WALL_PAD - taken - TITLE_H - Math.ceil(modules / 2) * (MODULE_H + WALL_GAP) - rows * (ROW_H + WALL_GAP) - WALL_GAP;
}

// What of the ledger fits in room px. The commits' and the waits' titles always come as a pair, and the parts
// that say least go first: the commit lines, then ASKED MOST, then the agents' bars, then the figures.
export function fitLedger(room, commits, agents) {
  const fit = { titles: true, commits, summary: agents > 0, bars: agents, asked: agents > 0 };
  const height = () => 2 * TITLE_H + WALL_GAP + fit.commits * COMMIT_H + (fit.summary ? FIGURES_H : 0) + fit.bars * BAR_H + (fit.asked ? ASKED_H : 0);
  while (fit.commits > 0 && height() > room) fit.commits -= 1;
  if (height() > room) fit.asked = false;
  while (fit.bars > 0 && height() > room) fit.bars -= 1;
  if (height() > room) fit.summary = false;
  if (height() > room) return { titles: false, commits: 0, summary: false, bars: 0, asked: false };
  return fit;
}

const within = (events, now, span) => events.filter((event) => event.at <= now && now - event.at < span);

export function levelOf(events, address, now) {
  let level = 0;
  for (const event of events) {
    if (event.at > now) continue;
    if (address !== null && event.address !== address) continue;
    level += Math.exp(-(now - event.at) / 600);
  }
  return Math.min(1, level);
}

export function pushSample(buffer, level, size) {
  return [...buffer, level].slice(-size);
}

export function loadOf(events, address, now) {
  return Math.min(10, within(events, now, 8000).filter((event) => event.address === address).length * 2);
}

export function perMinute(events, now) {
  return within(events, now, 60000).length;
}

function dayStart(now) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

// The commits git reported, newest first, and how many of them were made today.
export function commitsOf(entries, crew, limit, now) {
  const commits = entries.filter((entry) => entry.kind === "commit" && entry.sha !== null).sort((a, b) => b.at - a.at);
  const today = dayStart(now);
  const lines = commits.slice(0, limit).map((entry) => {
    const member = crew.find((m) => m.address === entry.address);
    return {
      at: entry.at, address: entry.address, gate: member?.gate ?? null, space: member === undefined ? null : member.spaceName.toUpperCase(),
      text: entry.text, sha: entry.sha,
    };
  });
  return { lines, today: commits.filter((entry) => entry.at >= today).length };
}

const REASONS = { question: "QUESTIONS", plan: "PLAN REVIEW", other: "OTHER" };

function reasonOf(why) {
  if (why.startsWith("permission:")) return "ALLOW " + why.slice("permission:".length).toUpperCase();
  return REASONS[why] ?? null;
}

// Today's waits as the hook posted them: each from a waiting line that says why to the resumed line after it.
// A wait still open has no length yet and is not counted.
export function waitsOf(entries, crew, now) {
  const today = dayStart(now);
  const spans = [];
  const open = new Map();
  for (const entry of [...entries].sort((a, b) => a.at - b.at)) {
    if (entry.kind === "waiting" && entry.why !== null && !open.has(entry.address)) {
      const reason = reasonOf(entry.why);
      if (reason === null) {
        console.error("livewire: a wait of " + entry.address + " gives an unknown reason: " + entry.why);
        continue;
      }
      open.set(entry.address, { start: entry.at, reason });
    } else if (entry.kind === "resumed" && open.has(entry.address)) {
      const { start, reason } = open.get(entry.address);
      open.delete(entry.address);
      if (entry.at >= today) spans.push({ address: entry.address, ms: entry.at - start, reason });
    }
  }
  const agents = new Map();
  const reasons = new Map();
  for (const span of spans) {
    const agent = agents.get(span.address) ?? {
      address: span.address, gate: crew.find((m) => m.address === span.address)?.gate ?? null, ms: 0, count: 0,
    };
    agents.set(span.address, { ...agent, ms: agent.ms + span.ms, count: agent.count + 1 });
    reasons.set(span.reason, (reasons.get(span.reason) ?? 0) + 1);
  }
  const totalMs = spans.reduce((sum, span) => sum + span.ms, 0);
  const byTime = [...agents.values()].sort((a, b) => b.ms - a.ms);
  return {
    count: spans.length,
    totalMs,
    meanMs: spans.length === 0 ? null : Math.round(totalMs / spans.length),
    longest: byTime[0]?.gate ?? null,
    agents: byTime,
    reasons: [...reasons].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
  };
}

export const waitsTitle = (count) => plural(count, "WAIT", "WAITS");

export function waitLength(ms) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + "S";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "M " + (seconds % 60) + "S";
  return Math.floor(minutes / 60) + "H " + (minutes % 60) + "M";
}

const isWaiting = (record) =>
  record?.state === "blocked" && typeof record.turn === "number" && typeof record.at === "number";

export function trackWaits(open, done, records, now, first) {
  const stillOpen = {};
  const ended = [...done];
  for (const [address, wait] of Object.entries(open)) {
    const record = records[address];
    if (isWaiting(record) && record.turn === wait.turn) {
      stillOpen[address] = wait;
    } else if (record && !first && wait.start <= now) {
      // On the first load nobody saw when the wait ended, and a remote machine's clock can run ahead of
      // this one's: either way the wait's length was not read, so it is not counted.
      ended.push({ start: wait.start, end: now });
    }
  }
  for (const [address, record] of Object.entries(records)) {
    if (isWaiting(record) && !stillOpen[address]) stillOpen[address] = { turn: record.turn, start: record.at };
  }
  const today = dayStart(now);
  return { open: stillOpen, done: ended.filter((wait) => wait.end >= today) };
}

export function meanResponse(done, now) {
  const today = dayStart(now);
  const waits = done.filter((wait) => wait.end >= today);
  if (waits.length === 0) return null;
  const total = waits.reduce((sum, wait) => sum + (wait.end - wait.start), 0);
  return { ms: Math.round(total / waits.length), count: waits.length };
}

export function waitsToday(done, now) {
  const mean = meanResponse(done, now);
  return { today: mean?.count ?? 0, mean: mean?.ms ?? null };
}

// A window's reading: used is the percent used, resetAt the ms time it resets (NaN when that was not read).
function readingOf(used, resetAt, now) {
  if (typeof used !== "number") return "NO READING";
  if (resetAt <= now) return "RESET";
  return { left: Math.min(100, Math.max(0, Math.round(100 - used))) };
}

function untilReset(resetAt, now) {
  const minutes = Math.floor((resetAt - now) / 60000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function ramRow(label, five, week, fiveUsed, fiveResetAt, inFlight, now) {
  const read = typeof five === "object";
  return {
    label,
    five,
    week,
    resetsIn: read && Number.isFinite(fiveResetAt) ? untilReset(fiveResetAt, now) : "",
    inFlight,
    // From the figure as it was read: 19.6 left is drawn as 20 and is still under twenty.
    low: read && 100 - fiveUsed < 20,
  };
}

// Every direct session meters the same account but reports the quota it last saw, and a resize makes
// them all rewrite at once, so write time says nothing. Use only rises inside a window, so the latest
// window's highest figure is the account's reading.
// The text of each meter file in a dump that prints them as "M<tab>term<tab>json". The text is left unparsed
// so one broken file costs only its own meter, not the machine's.
export function meterTexts(dump) {
  const texts = {};
  for (const line of dump.split("\n")) {
    const [kind, term, ...rest] = line.split("\t");
    if (kind !== "M") continue;
    texts[term] = rest.join("\t");
  }
  return texts;
}

export function directRow(meters, now) {
  const freshest = (name) => {
    let pick = null;
    let metered = false;
    for (const meter of Object.values(meters)) {
      if (profileOf(meter.config_dir) !== "direct") continue;
      const limit = meter[name];
      if (typeof limit?.used_pct !== "number" || typeof limit?.resets_at !== "number") continue;
      metered = true;
      // The statusline writes resets_at in seconds.
      if (limit.resets_at * 1000 <= now) continue;
      const later = pick === null || limit.resets_at > pick.resets_at;
      if (later || (limit.resets_at === pick.resets_at && limit.used_pct > pick.used_pct)) pick = limit;
    }
    if (pick !== null) return pick;
    return metered ? "RESET" : "NO READING";
  };
  const reading = (limit) => (typeof limit === "string" ? limit : readingOf(limit.used_pct, limit.resets_at * 1000, now));
  const five = freshest("five_hour");
  const week = freshest("seven_day");
  const fiveUsed = typeof five === "string" ? null : five.used_pct;
  const fiveResetAt = typeof five === "string" ? NaN : five.resets_at * 1000;
  return ramRow("CLAUDE", reading(five), reading(week), fiveUsed, fiveResetAt, null, now);
}

// The layout names a profile by its config folder; a profile it does not name is labelled by that folder.
export function profileLook(profile, profiles) {
  const given = Object.hasOwn(profiles, profile) ? profiles[profile] : null;
  const label = given?.label ?? (profile === "direct" ? "CLAUDE DIRECT" : profile.toUpperCase());
  return { label, mark: given?.mark ?? null };
}

function minutesSeconds(ms) {
  // A start read from a clock ahead of this one is no wait yet, not a negative one.
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

export function chipOf(member, now) {
  if (member.status === "working") return "LINK ACTIVE";
  if (member.status === "done") return "DELIVERED";
  if (member.status !== "blocked") return "DORMANT";
  return member.waitSince === null ? "ON HOLD" : "ON HOLD " + minutesSeconds(now - member.waitSince);
}

// A remembered row of an unreachable machine, or another machine's agent, can carry this pane's id without being in it.
export function paneMember(crew, paneId) {
  return crew.find((member) => member.pane === paneId && !member.offline && member.machine === null) ?? null;
}

// The label Herdr's own pane header gives a pane, chosen the same way.
function paneLabel(pane) {
  const program = pane.program;
  return pane.name || ((program?.agent || program?.shell) && program.name) || pane.title || program?.name || "shell";
}

const WORKTREES = [/\/([^/]+)\.worktrees\/([^/]+)(?:\/|$)/, /\/([^/]+)\/\.claude\/worktrees\/([^/]+)(?:\/|$)/];

// A folder as read at a glance: ~ for home, and only the last two segments of a long path.
// A worktree is named for its repo and itself, which says more than where the two sit on disk.
export function folderOf(cwd, home) {
  if (cwd === null || cwd === undefined) return null;
  const inHome = cwd === home || cwd.startsWith(home + "/");
  const root = inHome ? "~" : "";
  const parts = (inHome ? cwd.slice(home.length) : cwd).split("/").filter((part) => part !== "");
  const path = parts.length > 2 ? "…/" + parts.slice(-2).join("/") : root + "/" + parts.join("/");
  for (const shape of WORKTREES) {
    const found = shape.exec(cwd);
    if (found !== null) return { kind: "worktree", repo: found[1], worktree: found[2], path };
  }
  return { kind: "dir", repo: null, worktree: null, path: inHome && parts.length === 0 ? "~" : path };
}

// herd.js's cleanTitle, which this file cannot import: Claude Code puts a spinner or glyph before the session's title.
const sessionTitle = (title) => (title ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();

// What a pane's strip shows. member is the agent in the pane, or null for a pane without one, which has no gate to show.
// home is the home folder, for the folder's ~; profiles are the layout's, as the head publishes them.
// Rough widths of the strip's pieces in px, each with the 9 px gap after it, from the fonts and sizes pane.js draws them in.
// They only need to be close: pane.js caps the session and folder at these widths and clips what still overflows.
const SESSION_MAX = 220, FOLDER_MAX = 280;
const pieceWidths = (head) => ({
  fixed: (head.gate === null || head.gate === "" ? 10 : 53)
    + Math.min(head.name.length * 9, 240) + 9
    + (head.chip === null ? 0 : head.chip.length * 7 + 23)
    + 17 // the dashed rule's least width
    + (head.mem === null ? 0 : 113)
    + 78 // split, zoom and close
    + 8, // the strip's right edge
  profile: head.profile === null ? 0 : (head.profile.length + 3) * 7 + 9,
  session: head.session === null ? 0 : 42 + Math.min(head.session.length * 6.2, SESSION_MAX) + 9,
  folder: head.folder === null ? 0 : 24 + Math.min(head.folder.kind === "worktree"
    ? (head.folder.repo.length + head.folder.worktree.length) * 6.2 + 20
    : head.folder.path.length * 6.2, FOLDER_MAX) + 9,
  branch: head.branch === null ? 0 : head.branch.length * 5.6 + 9,
});

// Which optional pieces of a pane strip fit in width px. A piece that does not fit is left out whole rather than
// squeezed, so nothing is drawn over its neighbour: the branch goes first, then the profile, the folder and the session.
// Before the strip is measured (width null) everything is shown.
export function stripFit(head, width) {
  const shown = { profile: true, session: true, folder: true, branch: true };
  if (width === null) return shown;
  const w = pieceWidths(head);
  let total = w.fixed + w.profile + w.session + w.folder + w.branch;
  for (const piece of ["branch", "profile", "folder", "session"]) {
    if (total <= width) break;
    shown[piece] = false;
    total -= w[piece];
  }
  return shown;
}

export function paneHead(member, pane, now, home, profiles) {
  const tone = pane.focused ? "focus" : "plain";
  // A mod pane has no branch field at all.
  const branch = pane.branch ?? null;
  const folder = folderOf(pane.cwd ?? null, home);
  if (member === null) return { gate: null, name: paneLabel(pane), profile: null, chip: null, tone, branch, mem: null, session: null, folder };
  // The title is the session's only where an agent set it: a shell's is its folder or command.
  const title = sessionTitle(pane.title);
  return {
    gate: member.gate,
    name: member.tabName,
    profile: member.profile === null ? null : profileLook(member.profile, profiles).label,
    chip: chipOf(member, now),
    // Waiting outranks the keyboard, as it does on the agent's slot in the rail.
    tone: member.status === "blocked" ? "wait" : tone,
    branch,
    mem: member.mem,
    session: member.sessionName ?? (title === "" || title.toLowerCase() === member.tabName.toLowerCase() ? null : title),
    folder,
  };
}

// Herdr has a message only for a waiting or finished agent, so a working agent without hook state has none to show.
export function rowNote(member) {
  return typeof member.message === "string" && member.message !== "" ? member.message : null;
}

// The header tab's sizes, which head.js draws with and the fold counts with. The letter widths are the label and
// mono fonts' widest capitals at their sizes, so a count errs towards folding a little early, never clipping.
export const TAB = { edge: 16, gap: 8, letter: 8, nameMax: 170, gatePad: 10, gateLetter: 7, after: 6, add: 28 };

const tabWidth = (tab) => TAB.edge + TAB.gatePad + tab.gate.length * TAB.gateLetter + TAB.gap + Math.min(TAB.nameMax, tab.name.length * TAB.letter);

// True when the tabs with their names do not fit the strip, so every tab but the shown one draws as its gate alone.
// A strip not yet measured draws the names, and its first measure decides.
export function tabsFold(tabs, room) {
  if (room === null) return false;
  const needed = tabs.reduce((sum, tab) => sum + tabWidth(tab) + TAB.after, 0) + TAB.add;
  return needed > room;
}

// A load reads other machines through herdr-core, and a read caught in a dropped line can stay unanswered for good,
// past its own timeout. Every later load waits on the one running, so past this the board gives up on it.
export const LOAD_STUCK_MS = 30000;

export const loadOverdue = (since, now) => now - since >= LOAD_STUCK_MS;
