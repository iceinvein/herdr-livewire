// One load of everything the board draws: Herdr's lists, the hook states, the meter files, and what the waiting agents ask.
import { agents, machines, terminals, spaces, focused, exec, home, readTextFile } from "herdr";
import { machineOf, termOf, recordStatus, remember, parseStateDump, buildHerd, gateOf, readMenu, keyedOptions, recordOf } from "./herd.js";
import { readLocalStates, readRemoteDump, readScreen, readRecord } from "./load.js";
import { memberOf, meterTexts, feedOfDump, feedEntries, deliveredOf, commitsOf, waitsOf, figuresOf, eventsOf, keepEvents, callOrder, frontOf, callOf, queuedOf, trackWaits, waitsToday, directRow } from "./scene.js";

const DAY = 24 * 60 * 60 * 1000;
const EVENTS_KEPT = 100;
// As many finished turns as the rail's log has lines.
const DELIVERED_KEPT = 6;
// More commit lines than a tall wall has room for.
const COMMITS_KEPT = 12;
// herdr-core is asked about the waiting agents no more often than this, however often the state folder changes.
const READ_EVERY = 3000;

const meterDir = () => home() + "/.local/state/herdr-meter";

const feedFile = () => home() + "/.local/state/colony/feed.jsonl";

// Prints each meter file as "M<tab>term<tab>json", in the framing herd-core's state dump uses, then each line of the
// hook's feed as "F<tab>json". One command for both, so a machine costs one remote call a load.
const READ_METERS = [
  'd="$HOME/.local/state/herdr-meter"',
  'if [ -d "$d" ]; then cd "$d" && for f in *.json; do [ -f "$f" ] || continue; printf "M\\t%s\\t" "$(basename "$f" .json)"; tr -d "\\n" < "$f"; echo; done; fi',
  'feed="$HOME/.local/state/colony/feed.jsonl"',
  '[ -f "$feed" ] && awk \'{ print "F\\t" $0 }\' "$feed"',
  'exit 0',
].join("\n");

// A meter that is not a JSON object is null, so its agent shows no figure and the board still loads.
function meterOf(text, address) {
  let meter;
  try {
    meter = JSON.parse(text);
  } catch (e) {
    console.error("livewire: the meter file of " + address + " is not JSON", e);
    return null;
  }
  if (meter === null || typeof meter !== "object" || Array.isArray(meter)) {
    console.error("livewire: the meter file of " + address + " is not an object");
    return null;
  }
  return meter;
}

export async function readMeters(terms) {
  const texts = await Promise.all(terms.map((term) => readTextFile(meterDir() + "/" + term + ".json")));
  const meters = {};
  terms.forEach((term, i) => {
    if (texts[i] === null) return;
    const meter = meterOf(texts[i], term);
    if (meter !== null) meters[term] = meter;
  });
  return meters;
}

// The meters keyed by address, as the machine's agents are, and the machine's feed entries.
// A machine that cannot be read gives neither rather than failing the load.
export async function readRemote(machine) {
  const out = await exec("sh", ["-c", READ_METERS], { on: machine, timeout: 5000 }).catch((e) => {
    console.error("livewire: could not read the meters on " + machine, e);
    return null;
  });
  if (out === null) return { meters: {}, feed: [] };
  if (out.code !== 0) {
    console.error("livewire: reading the meters on " + machine + " exited " + out.code + ": " + out.stderr);
    return { meters: {}, feed: [] };
  }
  const meters = {};
  for (const [term, text] of Object.entries(meterTexts(out.stdout))) {
    const address = machine + "/" + term;
    const meter = meterOf(text, address);
    if (meter !== null) meters[address] = meter;
  }
  return { meters, feed: feedEntries(feedOfDump(out.stdout), machine) };
}

// No feed file yet is a computer whose hook has posted nothing.
async function readLocalFeed() {
  const text = await readTextFile(feedFile());
  return text === null ? [] : feedEntries(text, null);
}

// A state file here that cannot be read fails the load, so the head keeps the board it last published.
async function readStates(live, away) {
  const here = live.filter((a) => machineOf(a.address) === null).map((a) => termOf(a.address));
  const [local, ...dumps] = await Promise.all([
    readLocalStates(here),
    ...away.map(async (m) => {
      const dump = await readRemoteDump(m.name);
      if (dump === null) return {};
      try {
        return parseStateDump(dump, m.name);
      } catch (e) {
        console.error("livewire: could not read the state dump of " + m.name, e);
        return {};
      }
    }),
  ]);
  return Object.assign({}, local, ...dumps);
}

// The agent the terminal shows: the one with the keyboard, else the first of the shown tab.
function shownAgent(focusedTerminal, allSpaces, live) {
  const focusedAgent = live.find((a) => a.address === focusedTerminal);
  if (focusedAgent) return focusedAgent.address;
  const shownTab = allSpaces.find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;
  return live.find((a) => a.tab === shownTab)?.address ?? null;
}

// The other machines that can be reached and run a live agent, which are the ones worth a remote read.
const awayOf = (live, known) =>
  known.filter((m) => m.name !== null && m.layout !== "unavailable" && live.some((a) => machineOf(a.address) === m.name));

const sameAddresses = (a, b) => a.length === b.length && a.every((address) => b.includes(address));

export async function loadBoard(kept, now, first, input) {
  const live = agents();
  const known = machines();
  const allSpaces = spaces();
  const allTerminals = terminals();
  const focus = focused();

  const away = awayOf(live, known);
  const [states, localFeed, ...remote] = await Promise.all([readStates(live, away), readLocalFeed(), ...away.map((m) => readRemote(m.name))]);
  const history = recordStatus(kept.history, live, now, DAY);
  const remembered = remember(kept.remembered, live, known);
  const rows = buildHerd({ agents: live, machines: known, states, tails: {}, history, remembered, now });
  // Local addresses are bare terminal ids, so one map keyed by address holds every machine's meters.
  const meters = Object.assign(await readMeters(rows.filter((row) => row.machine === null && !row.offline).map((row) => termOf(row.address))), ...remote.map((r) => r.meters));

  // buildHerd sorts by urgency; the board places agents itself and wants Herdr's order.
  const rowAt = new Map(rows.map((row) => [row.address, row]));
  const ordered = [...live.map((a) => rowAt.get(a.address)), ...rows.filter((row) => row.offline)];
  const shown = shownAgent(focus?.terminal ?? null, allSpaces, live);
  const idle = ordered.map((row) => memberOf(row, {
    gate: gateOf(allSpaces, row.space, row.tab),
    shown: row.address === shown,
    state: states[row.address] ?? null,
    meter: meters[row.address],
  }));

  const acts = eventsOf(kept.seen, idle, states, first);

  const blocked = idle.filter((m) => m.status === "blocked" && !m.offline);
  const blockedHere = blocked.filter((m) => m.machine === null).map((m) => m.address);
  const readRecords = async () =>
    Object.fromEntries(await Promise.all(blockedHere.map(async (address) => [address, await readRecord(address, recordOf)])));
  // Herdr's own list is enough for an agent on another machine, whose call offers no key, and for one that is not waiting.
  // Its status_ms can be the time of an earlier status, so it is never taken for a wait's start.
  const listed = Object.fromEntries(allTerminals.map((t) => [t.address, { ...recordOf(t), at: null }]));
  const board = (recs) => {
    const recOf = (address) => (address in recs ? recs[address] : listed[address] ?? null);
    const crew = idle.map((m) => {
      const rec = recs[m.address];
      const waiting = rec != null && rec.state === "blocked" && typeof rec.turn === "number";
      return waiting ? { ...m, waitSince: rec.at } : m;
    });
    const firstSeen = [
      ...kept.firstSeen.filter((address) => blocked.some((m) => m.address === address)),
      ...blocked.map((m) => m.address).filter((address) => !kept.firstSeen.includes(address)),
    ];
    const calls = crew.filter((m) => m.status === "blocked" && !m.offline && !m.shown);
    const order = callOrder(calls.map((m) => ({ address: m.address, since: m.waitSince })), firstSeen);
    const turns = Object.fromEntries(order.map((address) => [address, recOf(address)?.turn ?? null]));
    return { recOf, crew, firstSeen, order, front: frontOf(order, turns, input.pick) };
  };

  const last = kept.read;
  // An agent answered and waiting again inside the three seconds is on a new turn, and what was read of the old one is not its prompt.
  const newTurn = (address) => last.recs[address] != null && listed[address]?.turn !== last.recs[address].turn;
  let fresh = last === null || now - last.at >= READ_EVERY || !sameAddresses(blockedHere, Object.keys(last.recs)) || blockedHere.some(newTurn);
  let recs = fresh ? await readRecords() : last.recs;
  let { recOf, crew, firstSeen, order, front } = board(recs);
  if (!fresh && front !== last.front) {
    fresh = true;
    recs = await readRecords();
    ({ recOf, crew, firstSeen, order, front } = board(recs));
  }

  let menu = fresh ? null : last.menu;
  if (fresh && front !== null && machineOf(front) === null) {
    const rec = recOf(front);
    const turn = rec?.turn ?? null;
    const screen = await readScreen(front);
    // Reading a screen takes time, in which the prompt can be answered and another appear: that screen is not this call's.
    // Without a turn there is nothing to tell the two prompts apart, so no menu is trusted.
    // Herdr's list can still say blocked after herdr-core has the agent working, and then the screen holds no prompt of its.
    const latest = terminals().find((t) => t.address === front);
    const waits = rec?.state === "blocked" && typeof turn === "number";
    if (screen !== null && waits && latest !== undefined && recordOf(latest).turn === turn) menu = readMenu(screen);
  }
  const read = fresh ? { at: now, front, recs, menu } : last;

  const member = (address) => crew.find((m) => m.address === address);
  const more = [...acts.events];
  if (!first) {
    for (const m of crew) {
      if (m.status !== "blocked" || m.offline || kept.firstSeen.includes(m.address)) continue;
      more.push({ at: m.waitSince ?? now, address: m.address, gate: m.gate, verb: "CALL", target: recOf(m.address)?.msg ?? m.message });
    }
  }
  let lastSent = kept.lastSent;
  if (input.sent !== null && input.sent.at > lastSent) {
    lastSent = input.sent.at;
    more.push({ at: input.sent.at, address: input.sent.address, gate: member(input.sent.address)?.gate ?? "", verb: "YOU", target: input.sent.label });
  }
  const events = keepEvents(kept.events, more, EVENTS_KEPT);

  let frontCall = null;
  if (front !== null) {
    const rec = recOf(front);
    const keyed = (rec?.kind === "question" || rec?.kind === "permission") && menu !== null && menu.single;
    frontCall = callOf(member(front), rec, states[front] ?? null, menu, keyed ? keyedOptions(rec.kind, menu) : [], order.indexOf(front) + 1, order.length);
  }
  const queue = order.filter((address) => address !== front).map((address) => queuedOf(member(address), recOf(address)));

  const reachable = crew.filter((m) => !m.offline && recOf(m.address) !== null);
  const waits = trackWaits(kept.open, kept.done, Object.fromEntries(reachable.map((m) => [m.address, recOf(m.address)])), now, first);

  // A record that could not be read says nothing about its wait, so a wait already open stays open as it was.
  const open = { ...waits.open };
  for (const address of blockedHere) {
    if (recs[address] === null && kept.open[address] !== undefined) open[address] = kept.open[address];
  }

  // The gateway is another mod's value, so its shape is checked where it enters the board.
  const gateway = input.gateway;
  if (gateway !== null && (typeof gateway?.label !== "string" || (gateway.rows !== "NO READING" && !Array.isArray(gateway.rows)))) {
    throw new Error("livewire: the shared livewire-gateway is " + JSON.stringify(gateway) + ", not a label with rows or NO READING");
  }
  const gatewayRows = gateway === null || gateway.rows === "NO READING" ? [] : gateway.rows;
  const feed = [...localFeed, ...remote.flatMap((r) => r.feed)];
  const commits = commitsOf(feed, crew, COMMITS_KEPT, now);

  return {
    value: {
      minute: Math.floor(now / 60000),
      spaces: allSpaces.map((space) => ({ id: space.id, name: space.name, machine: space.machine, branch: space.branch })),
      machines: known.filter((m) => m.name !== null).map((m) => ({ name: m.name, state: m.layout ?? null })),
      crew,
      events,
      figures: figuresOf(crew),
      delivered: deliveredOf(feed, crew, DELIVERED_KEPT),
      commits: commits.lines,
      commitsToday: commits.today,
      waits: waitsToday(waits.done, now),
      waitLedger: waitsOf(feed, crew, now),
      front: frontCall,
      queue,
      ram: [directRow(meters, now), ...gatewayRows],
      gateway: gateway === null ? null : { label: gateway.label, accounts: Array.isArray(gateway.rows) ? gateway.rows.length : "NO READING" },
      profiles: input.profiles,
    },
    kept: { history, remembered, open, done: waits.done, seen: acts.seen, events, firstSeen, lastSent, read },
  };
}
