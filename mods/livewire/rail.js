// The rail: every space as a card of its agents, drawn from what the head published, in a scroll area over the delivered log.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { shared, run, openOverlay, window as appWindow } from "herdr";
import { elapsed } from "./herd.js";
import {
  railGroups, moveIndex, dropSide, railRows, railForm, waitingOutside, groupHeight, levelOf, activeSlot, rosterLine, chipOf,
  RAIL_MACHINE_HEAD as MACHINE_HEAD, RAIL_EMPTY_ROW as EMPTY_ROW, RAIL_NEW_SPACE as NEW_SPACE, RAIL_TOP as TOP, RAIL_CARD as CARD, RAIL_AGENT as AGENT, RAIL_GAP as GROUP_GAP,
} from "./scene.js";
import { C, FONT, TRACE_MS, edge, glow, backdrop, scan, zoom, stop, panel } from "./look.js";

const PAD_LEFT = 12, PAD_RIGHT = 14;
const DARK = "#0a0a0a";
const LOOKS = {
  working: { fill: "#2ad2c947", code: C.cyan, mark: C.coral },
  done: { fill: "#1ded8324", code: C.green, mark: C.coral },
  idle: { fill: "#ff5c4d0d", code: C.dim, mark: C.coral },
  blocked: { fill: C.yellow, code: DARK, mark: C.yellow },
};
const BRIGHT_FILL = "#5ef6ff80";
const HOVER = "#ff5c4d1a";
const BRANCH_MAX = 150;
// The dormant chip line: its label, each chip, the gap between, and the "+n" for the chips that do not fit.
const DORMANT_LABEL_W = 44, CHIP_W = 28, CHIP_GAP = 4, MORE_W = 28, PLUS_W = 22;
const CARD_FILL = "#1a090c", CARD_CUT = 8, CARD_PAD = 8, SQUARE = 24;
// The delivered log under the cards: its rule, title and lines, and the room under them.
const LOG_LINES = 6, LOG_LINE = 15, LOG_TITLE = 22, LOG_BOTTOM = 10;
const LOG_H = 1 + LOG_TITLE + LOG_LINES * LOG_LINE + LOG_BOTTOM;
const FOLDS = "rail.folds";
const MARKER_H = 16, BAR_W = 2, BAR_MIN = 16;

// Undefined for a key that was never set, null for a value that cannot be used.
// herdr.d.ts promises null for an unset key, but the host hands back undefined.
function readFolds() {
  const text = localStorage.getItem(FOLDS);
  if (text === null || text === undefined) return undefined;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    console.error("livewire: stored " + FOLDS + " is not valid JSON, starting without it", e);
    return null;
  }
  const record = typeof value === "object" && value !== null && !Array.isArray(value);
  if (!record || !Object.values(value).every((folded) => typeof folded === "boolean")) {
    console.error("livewire: stored " + FOLDS + " is not what the rail keeps there, starting without it");
    return null;
  }
  return value;
}

// The addresses of the working agents with an event in the last moments, as one string so two readings compare.
function brightOf(value, now) {
  if (value === undefined || value === null) return "";
  return value.crew
    .filter((m) => m.status === "working" && !m.offline && levelOf(value.events, m.address, now) > 0.5)
    .map((m) => m.address)
    .join(" ");
}

// A press on an agent's square or chip shows it in the terminal.
// The pointer and the tint say that it can be pressed.
function goTo(element, member) {
  return element.cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: member.space });
      run("tab.select", { id: member.tab });
      run("pane.focus", { pane: member.pane });
    });
}

function square(s, member, bright) {
  const look = LOOKS[s.status] ?? LOOKS.idle;
  const fill = bright && s.status === "working" ? BRIGHT_FILL : look.fill;
  return div().relative().flex_none().size(SQUARE).flex().items_center().justify_center()
    .bg(fill).border_1().border_color(look.mark)
    .font_family(FONT.label).font_weight(700).text_size(12).text_color(look.code)
    .child(s.gate)
    .when(s.shown, (e) => e.child(div().absolute().top(-4).left(-4).size(SQUARE + 8).border_1().border_color(C.cyan)));
}

const CHIP_LOOKS = {
  working: { text: C.cyan, fill: "#2ad2c933", line: C.cyan },
  blocked: { text: DARK, fill: C.yellow, line: C.yellow },
  done: { text: C.green, fill: "#1ded8322", line: C.green },
};

function chip(member, now) {
  const look = CHIP_LOOKS[member.status];
  return div().flex_none().h(13).px(4).border_1().border_color(look.line).bg(look.fill)
    .font_family(FONT.label).font_weight(700).text_size(9).line_height("11px").text_color(look.text)
    .child(chipOf(member, now));
}

const agentName = (member) => div().flex_1().min_w_0().truncate()
  .font_family(FONT.label).font_weight(600).text_size(13).line_height("13px").text_color("#ffd9d2")
  .child(member.sessionName ?? member.tabName);

// Full: the square beside the name and chip over what the agent is doing. Compact: the gate, name and chip on one line.
function agentLine(s, member, bright, form, now) {
  if (form === "compact") {
    return goTo(h_flex().id("slot-" + s.address).h(AGENT.compact).flex_none().gap(6).items_center().hover((h) => h.bg(HOVER)), member)
      .child(div().flex_none().h(AGENT.compact).px(3).bg((LOOKS[s.status] ?? LOOKS.idle).fill)
        .font_family(FONT.label).font_weight(700).text_size(11).line_height(AGENT.compact + "px").text_color((LOOKS[s.status] ?? LOOKS.idle).code)
        .when(s.shown, (e) => e.border_1().border_color(C.cyan))
        .child(s.gate))
      .child(agentName(member))
      .child(chip(member, now));
  }
  const line = rosterLine(member);
  return goTo(h_flex().id("slot-" + s.address).h(AGENT.full).flex_none().gap(8).items_center().hover((h) => h.bg(HOVER)), member)
    .child(square(s, member, bright))
    .child(v_flex().flex_1().min_w_0()
      .child(h_flex().h(13).flex_none().gap(6).items_center().child(agentName(member)).child(chip(member, now)))
      .child(h_flex().h(12).flex_none().min_w_0().gap(5).items_center().font_family(FONT.mono).text_size(9).line_height("12px")
        .when(line.verb !== null, (e) => e.child(div().flex_none().font_weight(700).text_color(C.cyan).child(line.verb)))
        .child(div().flex_1().min_w_0().truncate().text_color(C.dim).child(line.text))));
}

function dormantChip(s, member) {
  return goTo(div().id("slot-" + s.address).flex_none().w(CHIP_W).h(CARD.chips).flex().justify_center().border_1().border_color(C.idle)
    .hover((h) => h.bg(HOVER).border_color(C.coral).text_color(C.coral))
    .font_family(FONT.label).font_weight(700).text_size(10).line_height((CARD.chips - 2) + "px").text_color(C.dim)
    .when(s.offline, (e) => e.opacity(0.5))
    .when(s.shown, (e) => e.border_color(C.cyan))
    .child(s.gate), member);
}

function plus(group) {
  return div().id("plus-" + group.key).flex_none().w(PLUS_W).h(CARD.chips).flex().justify_center().border_1().border_color(C.line)
    .cursor_pointer().hover((h) => h.bg(HOVER).border_color(C.teal))
    .font_family(FONT.label).font_weight(700).text_size(12).line_height((CARD.chips - 2) + "px").text_color(C.teal)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: group.space });
      openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
    })
    .child("+");
}

// The space's health: the branch Herdr gives it, how long since its last commit, its latest test run.
// A long branch is cut short so the tags never run over the space's name.
function health(group, now) {
  const tag = (label, value, colour) => h_flex().flex_none().min_w_0().gap(3).items_center()
    .child(div().flex_none().font_family(FONT.label).font_weight(700).text_size(9).text_color(C.dim).child(label))
    .child(div().min_w_0().max_w(BRANCH_MAX).truncate().font_family(FONT.mono).text_size(9).text_color(colour).child(value));
  return h_flex().flex_none().gap(8).items_center()
    .when(group.branch !== null, (e) => e.child(tag("BR", group.branch, "#c9a9a4")))
    .when(group.commitAt !== null, (e) => e.child(tag("CM", elapsed(group.commitAt, now), "#c9a9a4")))
    .when(group.tests !== null, (e) => e.child(tag("TS", group.tests.ok ? "PASS" : "FAIL", group.tests.ok ? C.green : C.coral)));
}

// The line is shorter than the capitals' font size so the head keeps clear room under it for the shown agent's outline.
// The menu and the rename are the ones the spaces sidebar opens, so a space is edited the same way from either.
function name(group, size, line, colour, drag) {
  return glow(div().id("space-" + group.key).min_w_0().truncate()
    .font_family(FONT.label).font_weight(600).text_size(size).line_height(line + "px").text_color(colour)
    .on_mouse_down("left", (e, cx) => {
      stop(e, cx);
      drag.press(group.space);
    })
    .on_mouse_down("right", (e, cx) => {
      stop(e, cx);
      openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: group.space } } });
    })
    .on_click((e, cx) => {
      cx.stop_propagation();
      if (e.click_count === 2) run("space.rename", { id: group.space });
      else run("space.select", { id: group.space });
    })
    .child(group.name.toUpperCase()));
}

const mark = (open) => (open ? "▾ " : "▸ ");

// The state is shown only as Herdr gave it: a machine whose state was not read has no chip.
// A folded section's waiting agents show on its heading, so they are seen without unfolding it.
function heading(row, machines, now, toggle) {
  const state = machines.find((m) => m.name === row.machine)?.state ?? null;
  const colour = state === "ready" ? C.dim : C.coral;
  return v_flex().h(MACHINE_HEAD).flex_none().pr(PAD_RIGHT)
    .child(h_flex().h(16).w_full().min_w_0().flex_none().gap(4).items_center().justify_end()
      .font_family(FONT.label).text_size(9).line_height("9px")
      .child(div().flex_none().px(4).bg(C.teal).text_color(DARK).font_weight(700).child("REMOTE"))
      .child(div().id("fold-" + row.machine).min_w_0().truncate().font_weight(600).text_color(C.text)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          toggle(row.key, !row.folded, cx);
        })
        .child(mark(!row.folded) + row.machine))
      .when(state !== null, (e) => e.child(div().flex_none().px(3).border_1().border_color(colour)
        .font_weight(600).text_color(colour).child(state.toUpperCase().replace(/_/g, " "))))
      .when(row.waiting > 0, (e) => e.child(div().flex_none().font_weight(700).text_color(C.yellow)
        .child(row.oldest === null ? "WAITING" : elapsed(row.oldest, now))))
      .child(div().id("space-new-" + row.machine).flex_none().px(2)
        .font_weight(700).text_size(12).line_height("12px").text_color(C.teal)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("space.new", { machine: row.machine });
        })
        .child("+")))
    .child(div().w_full().h(1).flex_none().bg(C.line));
}

function newSpace() {
  return h_flex().h(NEW_SPACE).flex_none().pr(PAD_RIGHT).justify_end()
    .child(div().id("space-new").font_family(FONT.label).font_weight(600).text_size(10).line_height(NEW_SPACE + "px").text_color(C.teal)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("space.new");
      })
      .child("+ NEW SPACE"));
}

// A space with no agent: its name alone, the same height in either form.
function emptyRow(group, drag) {
  return drag.target(v_flex().relative().h(EMPTY_ROW).flex_none().pr(PAD_RIGHT).items_end().child(name(group, 12, EMPTY_ROW, C.dim, drag)), group);
}

function quietRow(row, toggle) {
  return h_flex().h(EMPTY_ROW).flex_none().pr(PAD_RIGHT).justify_end()
    .child(div().id(row.key).font_family(FONT.label).font_weight(600).text_size(12).line_height(EMPTY_ROW + "px").text_color(C.dim)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        toggle(row.key, row.open, cx);
      })
      .child(mark(row.open) + "QUIET · " + row.count));
}

// Pinned to the rail's edge over a group with a waiting agent that is scrolled out of view; a click brings it back.
function marker(edgeName, rows, indexes, scroll) {
  const n = indexes.reduce((sum, i) => sum + rows[i].waiting, 0);
  const target = edgeName === "top" ? indexes[indexes.length - 1] : indexes[0];
  return div().id("waiting-" + edgeName).absolute().right(PAD_RIGHT).h(MARKER_H).px(4).bg(C.yellow)
    .when(edgeName === "top", (e) => e.top(0))
    .when(edgeName === "bottom", (e) => e.bottom(LOG_H))
    .font_family(FONT.label).font_weight(700).text_size(10).line_height(MARKER_H + "px").text_color(DARK)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      scroll.scroll_to_item(target);
      cx.notify();
    })
    .child((edgeName === "top" ? "▲ " : "▼ ") + n + " WAITING");
}

// A thin thumb in the line colour; the theme's bar would not take the rail's colours.
function bar(offset, viewport, content) {
  if (content <= viewport || viewport === 0) return null;
  const h = Math.max(BAR_MIN, (viewport * viewport) / content);
  const top = (offset / (content - viewport)) * (viewport - h);
  return div().absolute().right(0).top(top).w(BAR_W).h(h).bg(C.line);
}

// A waiting agent's card is yellow, the shown agent's cyan: yellow wants you, and wins.
function card(group, members, bright, now, drag, form, width, hover) {
  const height = groupHeight(group, form);
  const waiting = group.waiting > 0;
  const shown = group.slots.some((s) => s.shown);
  const stroke = waiting ? C.yellow : shown ? C.cyan : hover.key === group.key ? C.coral : C.idle;
  const active = group.slots.filter(activeSlot);
  const dormant = group.slots.filter((s) => !activeSlot(s));
  const plusHere = form === "full" && group.machine === null;
  // The chip line is one line high, so the chips that would run past the card are counted in a "+n" instead.
  const room = width - 2 * CARD_PAD - DORMANT_LABEL_W - CHIP_GAP - (plusHere ? PLUS_W + CHIP_GAP : 0);
  const fits = Math.floor((room + CHIP_GAP) / (CHIP_W + CHIP_GAP)) >= dormant.length
    ? dormant.length
    : Math.max(0, Math.floor((room - MORE_W) / (CHIP_W + CHIP_GAP)));
  // A press on the card away from its agents shows its space, as a press on its name does.
  return drag.target(panel(width, height, CARD_CUT, stroke, CARD_FILL).id("card-" + group.key).flex_none().cursor_pointer()
    .on_hover((hovered, cx) => hover.set(group.key, hovered, cx))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: group.space });
    })
    .child(v_flex().absolute().top(0).left(0).size_full().pt(CARD.top).pl(CARD_PAD).pr(CARD_PAD).gap(CARD.gap)
      .child(h_flex().h(CARD.head).w_full().min_w_0().flex_none().gap(8).items_center()
        .child(name(group, 13, CARD.head, C.coral, drag))
        .child(div().flex_1())
        .child(health(group, now)))
      .children(active.map((s) => agentLine(s, members.get(s.address), bright.has(s.address), form, now)))
      .when(dormant.length > 0 || plusHere, (e) => e.child(h_flex().h(CARD.chips).flex_none().gap(4).items_center()
        .when(dormant.length > 0, (row) => row.child(div().flex_none().w(DORMANT_LABEL_W).font_family(FONT.label).font_weight(700).text_size(9).text_color("#6b3a36").child("DORMANT")))
        .children(dormant.slice(0, fits).map((s) => dormantChip(s, members.get(s.address))))
        .when(fits < dormant.length, (row) => row.child(div().flex_none().w(MORE_W).font_family(FONT.mono).text_size(9).text_color(C.dim).child("+" + (dormant.length - fits))))
        .when(plusHere, (row) => row.child(plus(group)))))), group);
}

const two = (n) => String(n).padStart(2, "0");
const clock = (at) => {
  const time = new Date(at);
  return two(time.getHours()) + ":" + two(time.getMinutes());
};

// Every finished turn, newest first, under the cards so it stays in view while they scroll.
function deliveredLog(delivered) {
  return v_flex().absolute().left(0).right(0).bottom(0).h(LOG_H).pl(PAD_LEFT).pr(PAD_RIGHT).bg(C.bg)
    .child(div().h(1).w_full().flex_none().bg(C.coral))
    .child(h_flex().h(LOG_TITLE).flex_none().items_center()
      .child(div().font_family(FONT.label).font_weight(700).text_size(13).text_color(C.coral).child("DELIVERED")))
    .children(delivered.map((entry) => h_flex().h(LOG_LINE).flex_none().min_w_0().gap(6).items_center()
      .font_family(FONT.mono).text_size(9).line_height(LOG_LINE + "px")
      .child(div().flex_none().text_color(C.dim).child(clock(entry.at)))
      .child(div().flex_none().w(20).font_weight(700).text_color(C.green).child(entry.gate ?? ""))
      .child(div().flex_1().min_w_0().truncate().text_color("#c9a9a4").child(entry.text))));
}

// Where the scroll area stands, as one string so two readings compare.
function viewOf(scroll) {
  return [scroll.offset().y, scroll.viewport_size().height, scroll.content_size().height].join(" ");
}

export default class Rail {
  init(_props, cx) {
    this.height = null;
    this.width = null;
    // The card under the pointer, outlined so it reads as something to press.
    this.hovered = null;
    this.bright = "";
    this.scroll = ScrollHandle.new();
    this.view = "";
    this.shownSpace = null;
    this.folds = readFolds() ?? {};
    // The space whose name was pressed, and the space the pointer is over while it is held.
    this.pressed = null;
    this.over = null;
    // facts.slot_flash
    // The same beat notices a scroll, which moves the waiting markers and the bar.
    cx.timer.every(TRACE_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      const bright = brightOf(shared("livewire"), Date.now());
      const view = viewOf(this.scroll);
      if (bright === this.bright && view === this.view) return;
      this.bright = bright;
      this.view = view;
      cx.notify();
    });
  }

  dropDrag(cx) {
    if (this.pressed === null) return;
    this.pressed = null;
    this.over = null;
    cx.notify();
  }

  // As in the spaces sidebar: a press on a name picks the space up, a space of the same machine under the pointer is
  // where it lands, and a release there moves it. A release on the space it started from is a click, not a move.
  dragOf(spaces) {
    return {
      press: (space) => {
        this.pressed = space;
        this.over = space;
      },
      target: (element, group) => {
        const side = this.over === group.space ? dropSide(spaces, this.pressed, group.space) : null;
        return element
          .on_mouse_move((_e, cx) => {
            if (this.pressed === null) return;
            const over = group.space === this.pressed || moveIndex(spaces, this.pressed, group.space) !== null ? group.space : null;
            if (over === this.over) return;
            this.over = over;
            cx.notify();
          })
          .on_mouse_up("left", (_e, cx) => {
            const index = this.pressed === null ? null : moveIndex(spaces, this.pressed, group.space);
            if (index !== null && this.over === group.space) run("space.move", { id: this.pressed, index });
            this.dropDrag(cx);
          })
          .when(this.pressed === group.space && this.over !== null && this.over !== group.space, (e) => e.opacity(0.5))
          .when(side !== null, (e) => e.child(div().absolute().left(0).right(0).h(2).bg(C.cyan)
            .when(side === "above", (line) => line.top(0))
            .when(side === "below", (line) => line.bottom(0))));
      },
    };
  }

  toggle(key, folded, cx) {
    this.folds = { ...this.folds, [key]: folded };
    localStorage.setItem(FOLDS, JSON.stringify(this.folds));
    cx.notify();
  }

  render(_cx) {
    const value = shared("livewire");
    // A release anywhere else, or the pointer leaving the rail, drops a drag with no move.
    const root = div().id("rail").relative().size_full().overflow_hidden().bg(C.bg)
      .on_mouse_up("left", (_e, cx) => this.dropDrag(cx))
      .on_hover((hovered, cx) => {
        if (!hovered) this.dropDrag(cx);
        // A card can vanish under the pointer, which then never leaves it.
        if (!hovered && this.hovered !== null) {
          this.hovered = null;
          cx.notify();
        }
      })
      .on_size_change((size, cx) => {
        const height = size.height / zoom();
        const width = size.width / zoom();
        if (height === this.height && width === this.width) return;
        this.height = height;
        this.width = width;
        cx.notify();
      })
      .child(backdrop());
    if (value === undefined || value === null || this.height === null) return root.child(scan());

    const now = Date.now();
    const rows = railRows(railGroups(value.spaces, value.crew), this.folds);
    // The cards scroll above the delivered log, so only the room above it counts.
    const form = railForm(rows, this.height - LOG_H);
    const cardWidth = this.width - PAD_LEFT - PAD_RIGHT;
    const members = new Map(value.crew.map((m) => [m.address, m]));
    const bright = new Set(this.bright === "" ? [] : this.bright.split(" "));
    const toggle = (key, folded, cx) => this.toggle(key, folded, cx);
    const drag = this.dragOf(value.spaces);
    // A card that is no longer drawn cannot be under the pointer.
    if (this.hovered !== null && !rows.some((row) => row.kind === "group" && row.group.key === this.hovered)) this.hovered = null;
    const hover = {
      key: this.hovered,
      set: (key, hovered, cx) => {
        const next = hovered ? key : this.hovered === key ? null : this.hovered;
        if (next === this.hovered) return;
        this.hovered = next;
        cx.notify();
      },
    };
    const drawn = rows.map((row) => {
      if (row.kind === "group") return card(row.group, members, bright, now, drag, form, cardWidth, hover);
      if (row.kind === "empty") return emptyRow(row.group, drag);
      if (row.kind === "quiet") return quietRow(row, toggle);
      if (row.kind === "heading") return heading(row, value.machines, now, toggle);
      return newSpace();
    });

    // A folded machine has no group for the shown space, so its heading is what comes into view.
    const shown = value.crew.find((m) => m.shown);
    if (shown !== undefined && shown.space !== this.shownSpace) {
      const at = rows.findIndex((row) => row.kind === "group" && row.group.space === shown.space);
      const index = at === -1 ? rows.findIndex((row) => row.kind === "heading" && row.machine === shown.machine) : at;
      if (index !== -1) {
        this.scroll.scroll_to_item(index);
        this.shownSpace = shown.space;
      }
    }

    const offset = this.scroll.offset().y;
    const viewport = this.scroll.viewport_size().height;
    const outside = viewport === 0 ? { above: [], below: [] } : waitingOutside(rows, form, offset, offset + viewport);
    const thumb = bar(offset, viewport, this.scroll.content_size().height);

    return root
      .child(v_flex().id("rail-rows").absolute().top(0).left(0).right(0).bottom(LOG_H).overflow_y_scroll().track_scroll(this.scroll)
        .pt(TOP).pb(TOP).pl(PAD_LEFT)
        .children(drawn.map((row, i) => row.when(i > 0, (e) => e.mt(rows[i - 1].kind === "heading" ? 0 : GROUP_GAP[form])))))
      .when(thumb !== null, (e) => e.child(thumb))
      .when(outside.above.length > 0, (e) => e.child(marker("top", rows, outside.above, this.scroll)))
      .when(outside.below.length > 0, (e) => e.child(marker("bottom", rows, outside.below, this.scroll)))
      .child(deliveredLog(value.delivered))
      .child(edge("right", value.front !== null))
      .child(scan());
  }
}
