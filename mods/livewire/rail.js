// The rail: every space as a group of slots, one per agent, drawn from what the head published, in a scroll area.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { shared, run, openOverlay, window as appWindow } from "herdr";
import { elapsed } from "./herd.js";
import {
  railGroups, moveIndex, dropSide, railRows, railForm, waitingOutside, groupHeight, levelOf,
  RAIL_MACHINE_HEAD as MACHINE_HEAD, RAIL_EMPTY_ROW as EMPTY_ROW, RAIL_NEW_SPACE as NEW_SPACE, RAIL_SLOT as SLOT, RAIL_SLOT_GAP as SLOT_GAP, RAIL_ROW as ROW, RAIL_TOP as TOP, RAIL_HEAD, RAIL_GAP as GROUP_GAP,
} from "./scene.js";
import { C, FONT, TRACE_MS, brackets, edge, glow, backdrop, scan, zoom, stop } from "./look.js";

const PAD_LEFT = 12, PAD_RIGHT = 14;
const DARK = "#0a0a0a";
const LOOKS = {
  working: { fill: "#2ad2c947", code: C.cyan, mark: C.coral },
  done: { fill: "#1ded8324", code: C.green, mark: C.coral },
  idle: { fill: "#ff5c4d0d", code: C.dim, mark: C.coral },
  blocked: { fill: C.yellow, code: DARK, mark: C.yellow },
};
const BRIGHT_FILL = "#5ef6ff80";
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

function slot(s, member, bright) {
  const look = s.offline ? LOOKS.idle : LOOKS[s.status] ?? LOOKS.idle;
  const fill = bright && s.status === "working" && !s.offline ? BRIGHT_FILL : look.fill;
  return brackets(SLOT, look.mark).id("slot-" + s.address)
    .flex().items_center().justify_center().bg(fill)
    .font_family(FONT.label).font_weight(700).text_size(13).text_color(look.code)
    .when(s.offline, (e) => e.opacity(0.5))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: member.space });
      run("tab.select", { id: member.tab });
      run("pane.focus", { pane: member.pane });
    })
    .child(s.gate)
    .when(s.shown, (e) => e.child(div().absolute().top(-5).left(-5).w(SLOT + 10).h(SLOT + 10).border_2().border_color(C.cyan)));
}

function plus(group) {
  return brackets(SLOT, C.coral).id("plus-" + group.key)
    .flex().items_center().justify_center().opacity(0.7)
    .font_family(FONT.label).font_weight(500).text_size(20).text_color(C.teal)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: group.space });
      openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
    })
    .child("+");
}

// Rows of four, the first one full, each against the rail's right side.
function rows(squares) {
  const lines = [];
  for (let i = 0; i < squares.length; i += ROW) lines.push(h_flex().flex_none().gap(SLOT_GAP).children(squares.slice(i, i + ROW)));
  return v_flex().flex_none().gap(SLOT_GAP).items_end().children(lines);
}

const agentSlots = (group, members, bright) => group.slots.map((s) => slot(s, members.get(s.address), bright.has(s.address)));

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

function count(group, now) {
  const waiting = group.waiting > 0;
  const colour = waiting ? C.yellow : C.teal;
  return h_flex().h(9).flex_none().gap(5).items_center()
    .font_family(FONT.label).font_weight(500).text_size(9).line_height("9px").text_color(colour)
    .child(waiting ? "WAITING" : "AGENTS")
    .when(waiting && group.oldest !== null, (e) => e.child(elapsed(group.oldest, now)))
    .child(div().px(4).bg(colour).text_color(DARK).font_weight(700).child(String(waiting ? group.waiting : group.slots.length)));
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
    .when(edgeName === "bottom", (e) => e.bottom(0))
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

// The short line that ties a group to the terminal's side of the rail, level with the middle of its last row of slots.
const tick = () => div().absolute().right(0).bottom(SLOT / 2).w(10).h(1).bg(C.coral).opacity(0.7);

function full(group, members, bright, now, drag) {
  // Another machine's group has no space on this computer to start an agent in.
  const squares = group.machine === null ? [plus(group)] : [];
  return drag.target(v_flex().relative().h(groupHeight(group, "full")).flex_none().pr(PAD_RIGHT).items_end()
    .child(v_flex().h(RAIL_HEAD.full).w_full().min_w_0().flex_none().items_end()
      .child(name(group, 14, 10, C.coral, drag))
      .child(count(group, now)))
    .child(rows([...squares, ...agentSlots(group, members, bright)]))
    .child(tick()), group);
}

function compact(group, members, bright, now, drag) {
  const waiting = group.waiting > 0;
  return drag.target(v_flex().relative().h(groupHeight(group, "compact")).flex_none().pr(PAD_RIGHT).items_end()
    .child(h_flex().h(RAIL_HEAD.compact).w_full().min_w_0().flex_none().gap(6).items_start().justify_end()
      .child(name(group, 12, 9, C.coral, drag))
      .when(waiting && group.oldest !== null, (e) => e.child(div().flex_none()
        .font_family(FONT.label).font_weight(700).text_size(12).line_height("9px").text_color(C.yellow).child(elapsed(group.oldest, now)))))
    .child(rows(agentSlots(group, members, bright)))
    .child(tick()), group);
}

// Where the scroll area stands, as one string so two readings compare.
function viewOf(scroll) {
  return [scroll.offset().y, scroll.viewport_size().height, scroll.content_size().height].join(" ");
}

export default class Rail {
  init(_props, cx) {
    this.height = null;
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
      })
      .on_size_change((size, cx) => {
        const height = size.height / zoom();
        if (height === this.height) return;
        this.height = height;
        cx.notify();
      })
      .child(backdrop());
    if (value === undefined || value === null || this.height === null) return root.child(scan());

    const now = Date.now();
    const rows = railRows(railGroups(value.spaces, value.crew), this.folds);
    const form = railForm(rows, this.height);
    const members = new Map(value.crew.map((m) => [m.address, m]));
    const bright = new Set(this.bright === "" ? [] : this.bright.split(" "));
    const draw = form === "full" ? full : compact;
    const toggle = (key, folded, cx) => this.toggle(key, folded, cx);
    const drag = this.dragOf(value.spaces);
    const drawn = rows.map((row) => {
      if (row.kind === "group") return draw(row.group, members, bright, now, drag);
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
      .child(v_flex().id("rail-rows").absolute().top(0).left(0).size_full().overflow_y_scroll().track_scroll(this.scroll)
        .pt(TOP).pb(TOP).pl(PAD_LEFT)
        .children(drawn.map((row, i) => row.when(i > 0, (e) => e.mt(rows[i - 1].kind === "heading" ? 0 : GROUP_GAP[form])))))
      .when(thumb !== null, (e) => e.child(thumb))
      .when(outside.above.length > 0, (e) => e.child(marker("top", rows, outside.above, this.scroll)))
      .when(outside.below.length > 0, (e) => e.child(marker("bottom", rows, outside.below, this.scroll)))
      .child(edge("right", value.front !== null))
      .child(scan());
  }
}
