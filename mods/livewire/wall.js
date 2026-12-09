// The wall right of the terminal: the call in front, the agents that finished, the working ones as modules, and today's commits and waits.
// This role also listens for the key commands and is the only sender of an answer.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, setShared, run, checking, terminals, nextCommand, window as appWindow } from "herdr";
import { readMenu, keyedOptions, sameMenu, recordOf, clock } from "./herd.js";
import { sendOption } from "./load.js";
import {
  waitsTitle, fitWall, cyberware, callHeight, levelOf, pushSample, loadOf, sigil, holdKey, pressable, digitFor, HOLD_MS,
  WALL_PAD as PAD, WALL_GAP as GAP, TITLE_H, MODULE_H, ROW_H, COMMIT_H, FIGURES_H, BAR_H, ASKED_H, roomUnder, fitLedger, waitLength,
  CALL_BAR_H, ARM_H, CALL_BODY_H, COMMAND_H, ASK_H, OPTION_H, REST_H, FOOTER_GAP, FOOTER_H,
  rowNote, profileLook,
} from "./scene.js";
import { press, forgetSent, forgetNote } from "./press.js";
import { C, FONT, TRACE_MS, SAMPLES, tracePath, panel, pips, keyBox, edge, glow, backdrop, scan, zoom, stop } from "./look.js";

const INNER = 408;
const QUEUED_H = 36, QUEUED_ROWS = 3, DELIVERED_H = 74, DELIVERED_ROWS = 2;
// A "+n MORE" line and the gap under it.
const MORE = 22, MORE_H = MORE - GAP;
const MODULE_W = (INNER - GAP) / 2;
const MODULE_CUT = 14, ROW_CUT = 8, DELIVERED_CUT = 12;
const MODULE_TRACE_W = MODULE_W - 22, MODULE_TRACE_H = 16, ROW_TRACE_W = 90, ROW_TRACE_H = 16;
const EVENT_LINES = 3, EVENT_LINE_H = 12;
// Ten pips with 2 px between them: any narrower and a pip is a hairline.
const PIPS_W = 40;
const DARK = "#0a0a0a";
const PALE = "#d7fbff";
const MODULE_LINE = "#5ef6ff8c";
const DELIVERED_PANEL = "#07140d";
const FLAT = new Array(SAMPLES).fill(0);

const CALL_CUT = 14, CALL_W = INNER - 2 * PAD;
const PORTRAIT = 106;
const ENDED_MS = 1100;
const QUEUED_PANEL = "#191304";
const CELL = 16, CELL_GAP = 2, SMALL_CELL = 4;
// There and back in one hold: the ring goes out once and comes in once before the keys go live.
const RING = { period: HOLD_MS, easing: "ease-out" };
const NOTES = { changed: "the prompt changed", failed: "could not send" };

const HOVER = "#ff5c4d1a";
// The ledger's columns: the gate plate, an agent's bar, the time it waited, and how many waits.
const GATE_W = 26, BAR_TRACK = 260, BAR_TIME_W = 56, BAR_COUNT_W = 30;
// JetBrains Mono is 0.6 em wide, so an ASKED MOST chip's width is known without measuring it.
const ASKED_SIZE = 9.5, ASKED_CHAR = ASKED_SIZE * 0.6, ASKED_PAD = 6, ASKED_INNER_GAP = 5, ASKED_GAP = 6, ASKED_MORE_W = 30;

function go(member) {
  run("space.select", { id: member.space });
  run("tab.select", { id: member.tab });
  run("pane.focus", { pane: member.pane });
}

// Herdr's list carries the turn and the report as they stand, so the sender's checks need no call to herdr-core.
function recordNow(address) {
  const terminal = terminals().find((t) => t.address === address);
  return terminal === undefined ? null : recordOf(terminal);
}

const send = (address, digit, shown) => sendOption(address, digit, shown, { record: recordNow, readMenu, keyedOptions, sameMenu });

function waitOf(since, now) {
  if (since === null) return "";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

function sigilOf(address, cell, gap, colour) {
  const cells = sigil(address);
  const grid = v_flex().flex_none().gap(gap);
  for (let row = 0; row < 5; row++) {
    const line = h_flex().flex_none().gap(gap);
    for (let column = 0; column < 5; column++) {
      line.child(div().w(cell).h(cell).flex_none().when(cells[row * 5 + column], (e) => e.bg(colour)));
    }
    grid.child(line);
  }
  return grid;
}

function portrait(address, ringing, ended) {
  const ring = (PORTRAIT - 38) / 2;
  return h_flex().relative().w(PORTRAIT).h(PORTRAIT).flex_none().items_center().justify_center()
    .border_1().border_color(C.coral).bg("#00000066")
    .child(sigilOf(address, CELL, CELL_GAP, C.coral).when(ended, (e) => e.opacity(0.35)))
    .when(ringing, (e) => e.child(div().absolute().border_2().border_color(C.yellow)
      .loop("left", { from: ring, to: 2, ...RING }).loop("top", { from: ring, to: 2, ...RING })
      .loop("width", { from: 38, to: PORTRAIT - 6, ...RING }).loop("height", { from: 38, to: PORTRAIT - 6, ...RING })
      .loop("opacity", { from: 0.9, to: 0, ...RING })));
}

// The Yes and No of a permission answer to their own chords; every other keyed row to its digit, and only the first four have a chord.
function keyOf(call, option) {
  if (call.kind === "permission" && option.label === "Yes") return { cap: "Y", chord: "cmd-shift-Y" };
  if (call.kind === "permission" && option.label === "No") return { cap: "N", chord: "cmd-shift-N" };
  return { cap: String(option.n), chord: option.n <= 4 ? "ctrl-shift-" + option.n : "" };
}

const opens = (element, member) => element
  .on_mouse_down("left", stop)
  .on_click((_e, cx) => {
    cx.stop_propagation();
    go(member);
  });

const workingOf = (value) => cyberware(value.crew);

// A level under a hundredth moves a trace by less than a quarter px, and a level that never
// reaches a plain 0 would keep a quiet module redrawing for minutes.
const sampleOf = (events, address, now) => Math.round(levelOf(events, address, now) * 100) / 100;

const loadsOf = (value, working, now) => working.map((m) => loadOf(value.events, m.address, now)).join(" ");

const layer = (path, colour) => globalThis.window.paint_path(path, colour).absolute().top(0).left(0).size_full();

// The cut corner's own colour: a band along the cut, inside the outline.
function cornerOf(w, h, cut) {
  return PathBuilder.fill()
    .move_to(w, h - cut).line_to(w - cut, h).line_to(w - cut - 4, h).line_to(w, h - cut - 4)
    .close().build();
}
const MODULE_CORNER = cornerOf(MODULE_W, MODULE_H, MODULE_CUT);
const ROW_CORNER = cornerOf(INNER, ROW_H, ROW_CUT);
const DIAMOND = PathBuilder.fill().move_to(3.5, 0).line_to(7, 3.5).line_to(3.5, 7).line_to(0, 3.5).close().build();

const label = (size, weight) => div().flex_none().whitespace_nowrap().font_family(FONT.label).font_weight(weight).text_size(size);
const mono = (size) => div().font_family(FONT.mono).text_size(size);

const plate = (gate, colour) => label(12, 700).h(14).px(4).line_height("14px").bg(colour).text_color(DARK).child(gate);

function marks(member, profiles) {
  const out = [];
  const mark = member.profile === null ? null : profileLook(member.profile, profiles).mark;
  if (mark !== null) {
    out.push(label(10, 700).h(13).px(3).line_height("11px").border_1().border_color(C.teal).text_color(C.teal).child(mark));
  }
  if (member.overheat) out.push(label(10, 700).h(13).px(4).line_height("13px").bg(C.coral).text_color(DARK).child("OVERHEAT"));
  return out;
}

const trace = (samples, w, h) => globalThis.window.paint_path(tracePath(samples, w, h), C.cyan).w(w).h(h).flex_none();

function moreLine(n) {
  return div().h(MORE_H).flex_none().text_right()
    .font_family(FONT.mono).text_size(10).line_height(MORE_H + "px").text_color(C.dim).child("+" + n + " MORE");
}

function actLine(member) {
  return h_flex().min_w_0().gap(6).items_center().font_family(FONT.mono).font_weight(500).text_size(11)
    .when(member.act !== null, (e) => e.child(div().flex_none().whitespace_nowrap().font_weight(700).text_color(C.cyan).child(member.act.toUpperCase())))
    .child(div().flex_1().min_w_0().truncate().text_color(C.teal).child(member.target ?? ""));
}

function vitals(member, load) {
  const word = (text) => label(10, 700).text_color(C.coral).child(text);
  const row = h_flex().h(10).flex_none().gap(4).items_center().overflow_hidden()
    .child(word("LOAD"))
    .child(pips(load, load === 10 ? C.text : C.cyan, PIPS_W));
  if (member.mem !== null) {
    row.child(word("MEM"))
      .child(pips(member.mem / 10, member.mem > 85 ? C.text : C.coral, PIPS_W))
      .child(label(10, 700).text_color(C.cyan).child(Math.round(member.mem) + "%"));
  }
  return row;
}

function diamonds(subs) {
  const marks = h_flex().flex_none().gap(2).items_center();
  for (let i = 0; i < Math.min(subs, 5); i++) marks.child(globalThis.window.paint_path(DIAMOND, C.teal).w(7).h(7).flex_none());
  return marks;
}

function eventLines(value, member) {
  const events = value.events.filter((event) => event.address === member.address).slice(-EVENT_LINES);
  return v_flex().h(EVENT_LINES * EVENT_LINE_H + 2).flex_none().px(5).justify_end().overflow_hidden()
    .bg("#0000008c").border_l_1().border_color(C.teal)
    .children(events.map((event, i) => h_flex().h(EVENT_LINE_H).flex_none().gap(6)
      .font_family(FONT.mono).text_size(9.5).line_height(EVENT_LINE_H + "px")
      .text_color(i === events.length - 1 ? "#ffffff" : "#9bf3fa")
      .child(div().flex_none().whitespace_nowrap().child(event.verb))
      .child(div().flex_1().min_w_0().truncate().child(event.target))));
}

// The agent in the terminal is outlined and tagged in cyan, so the module of the one being watched is told from the rest.
function module(value, member, samples, now) {
  return opens(panel(MODULE_W, MODULE_H, MODULE_CUT, member.shown ? C.cyan : MODULE_LINE, C.modulePanel).id("module-" + member.address).flex_none(), member)
    .child(layer(MODULE_CORNER, C.cyan))
    .child(div().absolute().top(0).left(0).w(4).h_full().bg(PALE))
    .child(v_flex().absolute().top(0).left(0).size_full().pt(6).pb(8).pl(12).pr(10).gap(3)
      .child(h_flex().h(14).flex_none().min_w_0().gap(6).items_center()
        .child(plate(member.gate, C.cyan))
        .child(div().flex_1().min_w_0().truncate().font_family(FONT.label).font_weight(600).text_size(13).text_color(C.coral)
          .child(member.tabName.toUpperCase()))
        .when(member.shown, (e) => e.child(div().flex_none().px(3).border_1().border_color(C.cyan)
          .font_family(FONT.label).font_weight(700).text_size(9).line_height("11px").text_color(C.cyan).child("IN VIEW")))
        .children(marks(member, value.profiles)))
      .child(trace(samples, MODULE_TRACE_W, MODULE_TRACE_H))
      .child(vitals(member, loadOf(value.events, member.address, now)))
      .child(eventLines(value, member))
      // Kept clear of the cut corner.
      .child(actLine(member).h(13).flex_none().pr(8).when(member.subs > 0, (e) => e.child(diamonds(member.subs)))));
}

function row(member, samples, profiles) {
  const line = h_flex().absolute().top(0).left(0).size_full().pl(12).pr(14).gap(8).items_center()
    .child(plate(member.gate, C.cyan))
    .child(div().flex_none().max_w(120).truncate().font_family(FONT.label).font_weight(600).text_size(13).text_color(C.coral)
      .child(member.tabName.toUpperCase()))
    .children(marks(member, profiles));
  if (member.hasState) {
    line.child(trace(samples, ROW_TRACE_W, ROW_TRACE_H)).child(actLine(member).flex_1());
  } else {
    // No hook writes for this agent, so there is no act to show and nothing to trace: Herdr's own message stands in.
    const note = rowNote(member);
    line.child(mono(11).flex_1().min_w_0().truncate().text_color(C.text).when(note !== null, (e) => e.child(note)));
  }
  return opens(panel(INNER, ROW_H, ROW_CUT, MODULE_LINE, C.modulePanel).id("row-" + member.address).flex_none(), member)
    .child(layer(ROW_CORNER, C.cyan))
    .child(div().absolute().top(0).left(0).w(4).h_full().bg(PALE))
    .child(line);
}

function button(id, text, onClick) {
  return label(10.5, 600).id(id).h(17).px(7).line_height("15px").border_1().border_color(C.line).text_color(C.text)
    .on_mouse_down("left", stop)
    .on_click(onClick)
    .child(text);
}

const sectionTitle = (text, right) => h_flex().h(TITLE_H).flex_none().gap(8).items_center()
  .child(glow(label(15, 600).text_color(C.coral).child(text)))
  .child(div().flex_1().h(1).bg(C.coral).opacity(0.6))
  .child(mono(10).flex_none().text_color(C.dim).child(right));

// A ledger line shows its agent in the terminal, unless that agent has left the herd.
function ledgerLine(id, member, h) {
  const line = h_flex().id(id).h(h).flex_none().gap(8).items_center();
  return member === undefined ? line : opens(line.cursor_pointer().hover((e) => e.bg(HOVER)), member);
}

const gateSlot = (gate) => div().w(GATE_W).flex_none().when(gate !== null, (e) => e.child(plate(gate, C.cyan)));

function commitLine(commit, member) {
  return ledgerLine("commit-" + commit.address + "-" + commit.sha, member, COMMIT_H).px(2).border_b_1().border_color(C.line)
    .child(mono(10).flex_none().text_color(C.dim).child(clock(commit.at)))
    .child(gateSlot(commit.gate))
    .when(commit.space !== null, (e) => e.child(label(12, 700).max_w(100).truncate().text_color(C.coral).child(commit.space)))
    .child(mono(10.5).flex_1().min_w_0().truncate().text_color(C.text).child(commit.text))
    .child(mono(10).flex_none().text_color(C.dim).child(commit.sha));
}

function figure(value, caption) {
  return v_flex().flex_none()
    .child(label(20, 700).h(22).line_height("22px").text_color(C.yellow).child(value))
    .child(label(9.5, 700).text_color(C.dim).child(caption));
}

function barLine(agent, member, most) {
  return ledgerLine("waiter-" + agent.address, member, BAR_H).px(2)
    .child(gateSlot(agent.gate))
    .child(div().w(BAR_TRACK).h(8).flex_none().bg("#f3e6001f")
      .child(div().h_full().w(Math.max(1, Math.round(BAR_TRACK * agent.ms / most))).bg(C.yellow).opacity(0.75)))
    .child(label(12, 700).w(BAR_TIME_W).text_color(C.yellow).child(waitLength(agent.ms)))
    .child(mono(10).w(BAR_COUNT_W).flex_none().text_right().text_color(C.dim).child("×" + agent.count));
}

const askedWidth = (reason) => (reason.label.length + String(reason.count).length) * ASKED_CHAR + ASKED_INNER_GAP + 2 * ASKED_PAD + 2;

// One line of chips: room for the "+n" is kept back only while some reason is still to be placed.
function reasonsThatFit(reasons) {
  const fit = [];
  let used = 0;
  for (let i = 0; i < reasons.length; i++) {
    const width = askedWidth(reasons[i]);
    const room = INNER - (i < reasons.length - 1 ? ASKED_MORE_W : 0);
    if (used + width > room) break;
    fit.push(reasons[i]);
    used += width + ASKED_GAP;
  }
  return fit;
}

function askedMost(reasons) {
  const fit = reasonsThatFit(reasons);
  return v_flex().h(ASKED_H).flex_none().pt(4).gap(2)
    .child(label(9.5, 700).h(12).text_color(C.dim).child("ASKED MOST"))
    .child(h_flex().h(18).flex_none().gap(ASKED_GAP).items_center().overflow_hidden()
      .children(fit.map((reason) => h_flex().h(18).flex_none().px(ASKED_PAD).gap(ASKED_INNER_GAP).items_center().border_1().border_color(C.line)
        .font_family(FONT.mono).font_weight(700).text_size(ASKED_SIZE)
        .child(div().whitespace_nowrap().text_color(C.text).child(reason.label))
        .child(div().whitespace_nowrap().text_color(C.yellow).child(String(reason.count)))))
      .when(reasons.length > fit.length, (e) => e.child(mono(ASKED_SIZE).flex_none().text_color(C.dim).child("+" + (reasons.length - fit.length)))));
}

// Today's commits and waits, in the room the agents leave; fit says how much of each is drawn.
function ledger(value, fit) {
  const memberOf = (address) => value.crew.find((m) => m.address === address);
  const waits = value.waitLedger;
  const commits = v_flex().flex_none()
    .child(sectionTitle("COMMITS", "TODAY · " + value.commitsToday))
    .children(value.commits.slice(0, fit.commits).map((c) => commitLine(c, c.gate === null ? undefined : memberOf(c.address))));
  const most = waits.agents[0]?.ms ?? 0;
  const waited = v_flex().flex_none()
    .child(sectionTitle("WAITS TODAY", waitsTitle(waits.count)))
    .when(fit.summary, (e) => e.child(h_flex().h(FIGURES_H).flex_none().pt(4).gap(24).items_start()
      .child(figure(waitLength(waits.totalMs), "SPENT WAITING"))
      .child(figure(waitLength(waits.meanMs), "MEAN WAIT"))
      .child(figure(waits.longest ?? "GONE", "WAITED LONGEST"))))
    .children(waits.agents.slice(0, fit.bars).map((a) => barLine(a, a.gate === null ? undefined : memberOf(a.address), most)))
    .when(fit.asked, (e) => e.child(askedMost(waits.reasons)));
  return v_flex().flex_none().gap(GAP).child(commits).child(waited);
}

export default class Wall {
  init(_props, cx) {
    this.height = null;
    this.traces = {};
    this.loads = "";
    this.dismissed = {};
    this.answering = { held: null, inFlight: false, sentKey: null, note: null };
    // What the hold's and the ended call's redraws were last asked for, so a redraw does not ask again.
    this.wake = { hold: null, ended: null };
    this.sent = null;
    if (checking()) return;
    // The wait clock's: a call shows its wait in seconds, and nothing else in the wall changes that often.
    cx.timer.every(1000, (cx) => {
      if (appWindow()?.visible === false) return;
      if ((shared("livewire")?.front ?? null) === null) return;
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        let command;
        try {
          command = await nextCommand();
        } catch (e) {
          // A wait that rejects tends to reject at once every time, so retrying would spin.
          console.error("livewire: cannot wait for a command, the call answers to clicks only", e);
          return;
        }
        const front = shared("livewire")?.front ?? null;
        if (front === null) continue;
        // Not awaited: the next command must be judged against the call of the moment it arrives.
        const flight = this.answer(digitFor(front, command));
        // The press marks its flight before it first waits, so this redraw dims the rows at once.
        cx.notify();
        flight
          .catch((e) => console.error("livewire: the press for " + front.address + " failed", e))
          .then(() => cx.notify());
      }
    });
    // Nothing is drawn that this callback did not change: it redraws only when a trace is still moving or a
    // LOAD figure changed, so a quiet herd costs no redraw, and nothing is sampled while nobody can see the window.
    cx.timer.every(TRACE_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      const value = shared("livewire");
      if (value === undefined || value === null) return;
      const now = Date.now();
      const working = workingOf(value);
      // Built anew each time, so an agent that stopped working loses its buffer.
      const traces = {};
      let moved = false;
      for (const member of working) {
        const before = this.traces[member.address] ?? FLAT;
        const sample = sampleOf(value.events, member.address, now);
        // A spike already in the buffer still has to travel out of it, so the trace moves until every sample is flat.
        const moving = sample !== 0 || before.some((s) => s !== 0);
        traces[member.address] = moving ? pushSample(before, sample, SAMPLES) : before;
        moved = moved || moving;
      }
      this.traces = traces;
      const loads = loadsOf(value, working, now);
      // The arming bar fills while the hold runs, at the traces' pace.
      const held = this.answering.held;
      const arming = held !== null && now - held.at < HOLD_MS + TRACE_MS;
      if (!moved && loads === this.loads && !arming) return;
      this.loads = loads;
      cx.notify();
    });
  }

  // The call is looked up again at the press: what was drawn may be a published value ago.
  async answer(digit) {
    const front = shared("livewire")?.front ?? null;
    const result = await press(this.answering, front, digit, Date.now(), send);
    if (result !== "sent") return;
    const now = Date.now();
    const label = front.menu.options.find((o) => o.n === digit).label;
    this.sent = { call: front, digit, label, until: now + ENDED_MS };
    setShared("livewire-sent", { address: front.address, label, at: now });
    setShared("livewire-pick", null);
  }

  // What the top of the wall shows: the call just answered for a moment, and for as long as the head still
  // publishes it as it was when the answer left, so its keys are never drawn live again; else the front call.
  drawnCall(value, now) {
    const sent = this.sent;
    if (sent !== null) {
      const stillPublished = value.front !== null && holdKey(value.front) === this.answering.sentKey;
      if (now < sent.until || stillPublished) return { call: sent.call, sent, height: callHeight({ ...sent.call, menu: null }) };
    }
    if (value.front === null) return null;
    return { call: value.front, sent: null, height: callHeight(value.front) };
  }

  // The hold starts when a call is first drawn, not when it was published: the person must have had it in view.
  hold(drawn, now, cx) {
    const state = this.answering;
    if (drawn === null || drawn.sent !== null) {
      state.held = null;
    } else {
      const key = holdKey(drawn.call);
      if (state.held === null || state.held.key !== key) state.held = { key, at: now };
      if (!pressable(state.held, key, now) && this.wake.hold !== state.held) {
        this.wake.hold = state.held;
        cx.timer.after(HOLD_MS, (cx) => {
          if (appWindow()?.visible === false) return;
          cx.notify();
        });
      }
    }
    if (drawn !== null && drawn.sent !== null && now < drawn.sent.until && this.wake.ended !== drawn.sent) {
      this.wake.ended = drawn.sent;
      cx.timer.after(ENDED_MS, (cx) => {
        if (appWindow()?.visible === false) return;
        cx.notify();
      });
    }
  }

  callHeader(call, title, kind, wait) {
    return h_flex().h(CALL_BAR_H).flex_none().px(PAD).gap(8).items_center().bg(C.yellow).text_color(DARK)
      .child(label(12, 700).h(16).px(5).line_height("16px").bg(DARK).text_color(C.yellow).child(call.gate))
      .child(label(17, 700).child(title))
      .when(kind !== "", (e) => e.child(label(12, 600).child(kind)))
      .child(div().flex_1().h(1).bg(DARK))
      .child(label(22, 700).child(wait));
  }

  callBody(call, ringing, ended) {
    // A call is only drawn from a published board, which carries the layout's profiles.
    const profile = call.profile === null ? "" : profileLook(call.profile, shared("livewire").profiles).label;
    const context = (word, text) => h_flex().flex_none().min_w_0().gap(6).items_start()
      .child(label(10, 700).w(28).line_height("13px").text_color(C.coral).child(word))
      // Two lines high and clipped: the app has no way to end a wrapped text with an ellipsis.
      .child(mono(10.5).flex_1().min_w_0().max_h(26).overflow_hidden().line_height("13px").text_color(C.text).child(text.replace(/\s+/g, " ")));
    return h_flex().h(CALL_BODY_H).flex_none().px(PAD).gap(PAD).items_center()
      .child(portrait(call.address, ringing, ended))
      .child(v_flex().flex_1().min_w_0().h(PORTRAIT).gap(4).overflow_hidden()
        .when(profile !== "", (e) => e.child(mono(9).flex_none().truncate().text_color(C.teal).child(profile)))
        .child(div().flex_none().truncate().font_family(FONT.label).font_weight(700).text_size(20).line_height("22px").text_color(C.cyan)
          .child(call.tabName.toUpperCase()))
        .when(call.task !== null, (e) => e.child(context("TASK", call.task ?? "")))
        .when(call.last !== null, (e) => e.child(context("LAST", call.last ?? ""))));
  }

  optionRow(call, option, live, width) {
    const { cap, chord } = keyOf(call, option);
    return h_flex().id("option-" + option.n).w(width).h(OPTION_H - 6).flex_none().px(8).gap(10).items_center()
      .border_1().border_color(C.yellow).bg("#00000066")
      .when(!live, (e) => e.opacity(0.45))
      .on_mouse_down("left", stop)
      // A click during the hold is not stopped here: the press refuses it by its own rules.
      .on_click((_e, cx) => {
        cx.stop_propagation();
        cx.spawn(async (cx) => {
          const flight = this.answer(option.n);
          // The press marks its flight before it first waits, so this redraw dims the rows at once.
          cx.notify();
          await flight;
          cx.notify();
        });
      })
      .child(keyBox(cap, C.yellow))
      .child(v_flex().flex_1().min_w_0().gap(2)
        .child(div().truncate().font_family(FONT.label).font_weight(700).text_size(15).line_height("16px").text_color(C.text).child(option.label))
        .when(option.notes !== "", (e) => e.child(mono(10).truncate().line_height("12px").text_color(C.text).opacity(0.7).child(option.notes))))
      .when(chord !== "", (e) => e.child(mono(9.5).flex_none().whitespace_nowrap().text_color(C.yellow).child(chord)));
  }

  options(call, live) {
    const keyed = call.menu.options.filter((o) => call.keys.includes(o.n));
    if (keyed.length === 0) return [];
    if (call.kind === "permission") {
      const width = (CALL_W - GAP * (keyed.length - 1)) / keyed.length;
      return [h_flex().h(OPTION_H).flex_none().px(PAD).gap(GAP).items_start().children(keyed.map((o) => this.optionRow(call, o, live, width)))];
    }
    return keyed.map((o) => h_flex().h(OPTION_H).flex_none().px(PAD).items_start().child(this.optionRow(call, o, live, CALL_W)));
  }

  callPanel(drawn, now) {
    const { call, sent } = drawn;
    const member = shared("livewire")?.crew.find((m) => m.address === call.address);
    const open = button("open-" + call.address, "OPEN", (_e, cx) => {
      cx.stop_propagation();
      if (member === undefined) {
        console.error("livewire: " + call.address + " is no longer in the herd, nothing to open");
        return;
      }
      go(member);
    });
    const body = v_flex().absolute().top(0).left(0).size_full();
    const filled = (text) => div().h(26).flex_none().mx(PAD).px(8).truncate()
      .font_family(FONT.label).font_weight(700).text_size(15).line_height("26px").child(text);
    const footer = () => h_flex().h(FOOTER_H).flex_none().mt(FOOTER_GAP).mx(PAD).gap(10).items_center().border_t_1().border_color(C.line);

    if (sent !== null) {
      return panel(INNER, drawn.height, CALL_CUT, C.yellow, C.callPanel).flex_none().child(body
        .child(this.callHeader(call, "CALL ENDED", "", ""))
        .child(div().h(ARM_H).flex_none())
        .child(this.callBody(call, false, true))
        .child(v_flex().h(ASK_H).flex_none()
          .child(filled("SENT " + sent.digit + " " + sent.label).border_1().border_color(C.yellow).text_color(C.yellow)))
        .child(footer().child(div().flex_1()).child(open)));
    }

    const state = this.answering;
    const key = holdKey(call);
    const live = pressable(state.held, key, now);
    const armed = state.held === null ? 0 : Math.min(1, (now - state.held.at) / HOLD_MS);
    const kind = call.kind === "question" ? "QUESTION"
      : call.kind === "permission" ? "PERMISSION" + (call.tool === null ? "" : " · " + call.tool.toUpperCase())
      : "";
    const note = state.note === null ? "" : "NOT SENT · " + NOTES[state.note.reason];
    const rest = call.menu === null ? [] : call.menu.options.filter((o) => !call.keys.includes(o.n));

    body
      .child(this.callHeader(call, live ? "ON HOLD" : "INCOMING CALL", kind, waitOf(call.since, now)))
      .child(div().h(ARM_H).flex_none().bg("#f3e60033").child(div().h_full().w(Math.round(armed * INNER)).bg(C.yellow)))
      .child(this.callBody(call, !live, false));
    if (call.menu !== null && call.command !== null) {
      body.child(v_flex().h(COMMAND_H).flex_none().px(PAD)
        .child(mono(9.5).h(14).flex_none().truncate().line_height("14px").text_color(C.dim).child(call.cwd ?? ""))
        .child(mono(11).h(36).flex_none().px(8).py(5).overflow_hidden().line_height("13px").bg("#0000008c").border_l_2().border_color(C.yellow)
          .text_color(C.text).child(call.command)));
    }
    body.child(v_flex().h(ASK_H).flex_none()
      .child(filled(call.ask.replace(/\s+/g, " ")).bg(C.yellow).text_color(DARK))
      .child(label(10.5, 700).h(14).mx(PAD).line_height("14px").text_color(C.yellow).child(note)));
    if (call.menu !== null) {
      body.children(this.options(call, live && !state.inFlight));
      if (rest.length > 0) {
        body.child(mono(10).h(REST_H).flex_none().mx(PAD).truncate().line_height(REST_H + "px").text_color(C.dim)
          .child("Also offered: " + rest.map((o) => o.label).join(", ") + " (in its terminal)"));
      }
    }
    const foot = footer();
    if (call.menu !== null && call.keys.length > 0) {
      foot.child(label(11.5, 700).text_color(C.yellow).when(!live, (e) => e.opacity(0.6)).child(live ? "KEYS LIVE" : "KEYS LIVE IN 1.5 S"));
    }
    foot.child(div().flex_1());
    if (call.menu !== null) foot.child(mono(10).flex_none().text_color(C.dim).child(call.place + " of " + call.of));
    return panel(INNER, drawn.height, CALL_CUT, C.yellow, C.callPanel).flex_none().child(body.child(foot.child(open)));
  }

  queuedRow(queued, now) {
    return panel(INNER, QUEUED_H, ROW_CUT, C.yellow, QUEUED_PANEL).id("queued-" + queued.address).flex_none()
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        setShared("livewire-pick", { address: queued.address, turn: queued.turn });
      })
      .child(h_flex().absolute().top(0).left(0).size_full().pl(8).pr(14).gap(8).items_center()
        .child(h_flex().w(24).h(24).flex_none().items_center().justify_center().border_1().border_color(C.yellow)
          .child(sigilOf(queued.address, SMALL_CELL, 0, C.yellow)))
        .child(label(11, 700).text_color(C.yellow).child("CALL WAITING"))
        .child(plate(queued.gate, C.yellow))
        .child(div().flex_none().max_w(110).truncate().font_family(FONT.label).font_weight(600).text_size(13).text_color(C.yellow)
          .child(queued.tabName.toUpperCase()))
        .child(mono(10.5).flex_1().min_w_0().truncate().text_color(C.text).child(queued.ask.replace(/\s+/g, " ")))
        .child(label(13, 700).text_color(C.yellow).child(waitOf(queued.since, now))));
  }

  callArea(value, now) {
    const drawn = this.drawnCall(value, now);
    if (drawn === null) return null;
    const queued = value.queue.slice(0, QUEUED_ROWS);
    return v_flex().flex_none().gap(GAP)
      .child(this.callPanel(drawn, now))
      .children(queued.map((q) => this.queuedRow(q, now)))
      .when(value.queue.length > queued.length, (e) => e.child(moreLine(value.queue.length - queued.length)));
  }

  // The finished agents to show, newest first. A dismissed one comes back when its status next begins.
  delivered(value) {
    const all = value.crew
      .filter((m) => m.status === "done" && !m.offline && !(m.address in this.dismissed && this.dismissed[m.address] === m.since))
      .sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
    return { shown: all.slice(0, DELIVERED_ROWS), more: Math.max(0, all.length - DELIVERED_ROWS) };
  }

  takenAbove(value, now = Date.now()) {
    const queued = Math.min(value.queue.length, QUEUED_ROWS);
    const delivered = this.delivered(value);
    const drawn = this.drawnCall(value, now);
    return (drawn === null ? 0 : drawn.height + GAP)
      + queued * (QUEUED_H + GAP)
      + (value.queue.length > queued ? MORE : 0)
      + delivered.shown.length * (DELIVERED_H + GAP)
      + (delivered.more > 0 ? MORE : 0);
  }

  deliveredRow(member) {
    return panel(INNER, DELIVERED_H, DELIVERED_CUT, C.green, DELIVERED_PANEL).flex_none()
      .child(v_flex().absolute().top(0).left(0).size_full().pt(6).pb(5).pl(10).pr(14).gap(3)
        .child(h_flex().h(14).flex_none().min_w_0().gap(8).items_center()
          .child(plate(member.gate, C.green))
          .child(div().flex_1().min_w_0().truncate().font_family(FONT.label).font_weight(600).text_size(13).text_color(C.green)
            .child(member.tabName.toUpperCase()))
          .child(mono(10).flex_none().font_weight(500).text_color(C.green).child("DELIVERED")))
        // Two lines high and clipped: the app has no way to end a wrapped text with an ellipsis.
        .child(mono(10.5).h(26).flex_none().overflow_hidden().line_height("13px").text_color(C.text)
          .child((member.summary ?? "").replace(/\s+/g, " ")))
        .child(h_flex().h(17).flex_none().min_w_0().gap(6).items_center()
          .child(mono(10).flex_1().min_w_0().truncate().text_color(C.dim).child(member.facts))
          .child(button("review-" + member.address, "REVIEW", (_e, cx) => {
            cx.stop_propagation();
            go(member);
          }))
          .child(button("dismiss-" + member.address, "DISMISS", (_e, cx) => {
            cx.stop_propagation();
            this.dismissed[member.address] = member.since;
            cx.notify();
          }))));
  }

  // The first fit says how many working agents can be seen at all. When all can, the second gives the modules
  // to those the hook reports on, with the others' rows counted as room already taken: an agent with no state
  // has nothing to fill a module with.
  active(value, taken) {
    const working = workingOf(value);
    const all = fitWall(this.height, taken, working.length);
    if (all.hidden > 0) return { modules: [], rows: working.slice(0, all.rows), hidden: all.hidden, count: working.length };
    const hooked = working.filter((m) => m.hasState);
    const bare = working.filter((m) => !m.hasState);
    const fit = fitWall(this.height, taken + bare.length * (ROW_H + GAP), hooked.length);
    return { modules: hooked.slice(0, fit.modules), rows: [...hooked.slice(fit.modules), ...bare], hidden: 0, count: working.length };
  }

  render(cx) {
    const value = shared("livewire");
    const root = div().id("wall").relative().size_full().overflow_hidden().bg(C.bg)
      .on_size_change((size, cx) => {
        const height = size.height / zoom();
        if (height === this.height) return;
        this.height = height;
        cx.notify();
      })
      .child(backdrop());
    if (value === undefined || value === null || this.height === null) return root.child(scan());

    const now = Date.now();
    forgetSent(this.answering, value.front);
    forgetNote(this.answering, value.front);
    if (this.sent !== null && this.drawnCall(value, now)?.sent !== this.sent) this.sent = null;
    this.hold(this.drawnCall(value, now), now, cx);
    const delivered = this.delivered(value);
    const taken = this.takenAbove(value, now);
    const active = this.active(value, taken);
    const fit = fitLedger(roomUnder(this.height, taken, active.modules.length, active.rows.length), value.commits.length, value.waitLedger.agents.length);
    const samplesOf = (member) => this.traces[member.address] ?? FLAT;
    const call = this.callArea(value, now);

    const pairs = [];
    for (let i = 0; i < active.modules.length; i += 2) {
      pairs.push(h_flex().flex_none().gap(GAP)
        .children(active.modules.slice(i, i + 2).map((member) => module(value, member, samplesOf(member), now))));
    }

    const title = h_flex().h(TITLE_H).flex_none().gap(8).items_center()
      .child(glow(label(15, 600).text_color(C.coral).child("ACTIVE CYBERWARE · " + active.count)))
      .child(div().flex_1().h(1).bg(C.coral).opacity(0.6))
      // The fit keeps no room under the rows for this, so it sits on the title's line.
      .when(active.hidden > 0, (e) => e.child(mono(10).flex_none().text_color(C.dim).child("+" + active.hidden + " MORE")));

    return root
      .child(v_flex().absolute().top(0).left(0).size_full().p(PAD).gap(GAP)
        .when(call !== null, (e) => e.child(call))
        .children(delivered.shown.map((member) => this.deliveredRow(member)))
        .when(delivered.more > 0, (e) => e.child(moreLine(delivered.more)))
        .child(title)
        .children(pairs)
        .children(active.rows.map((member) => row(member, samplesOf(member), value.profiles)))
        .when(fit.titles, (e) => e.child(ledger(value, fit))))
      .child(edge("left", value.front !== null))
      .child(scan());
  }
}
