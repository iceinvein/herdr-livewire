// The strip on top of a terminal pane: whose it is and how it stands, from what the head published and from panes().
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, props, shared, run, home, window as appWindow } from "herdr";
import { paneHead, paneMember, stripFit } from "./scene.js";
import { C, FONT, pips, slantPlate, glow, stop, zoom } from "./look.js";

const STRIP_H = 30, RULE_H = 1, PLATE_W = 44, PLATE_SLANT = 9, PIPS_W = 48, SESSION_MAX = 220, FOLDER_MAX = 280;
const DARK = "#0a0a0a";
// plate and code are the gate plate's fill and text; chip and chipText the status chip's fill and text.
const TONES = {
  focus: { fill: "#5ef6ff1f", main: C.cyan, plate: C.cyan, code: DARK, dim: C.dim, chip: null, chipText: C.teal, key: C.cyan },
  plain: { fill: "#ff5c4d1f", main: C.coral, plate: C.coral, code: DARK, dim: C.dim, chip: null, chipText: C.teal, key: C.cyan },
  wait: { fill: C.yellow, main: DARK, plate: DARK, code: C.yellow, dim: DARK, chip: DARK, chipText: C.yellow, key: DARK },
};

const label = (size, weight) => div().flex_none().whitespace_nowrap().font_family(FONT.label).font_weight(weight).text_size(size);

function key(id, icon, colour, command, args) {
  return div().id(id).flex().flex_none().items_center().justify_center().w(20).h(18)
    .border_1().border_color(colour).rounded(3)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run(command, args);
    })
    .child(svg("mods/pane/" + icon + ".svg").size(12).text_color(colour));
}

const value = (text, colour) => div().min_w_0().truncate().font_family(FONT.mono).font_weight(500).text_size(10).text_color(colour).child(text);

// The shrink weights decide what gives way: the leading folders first, then the repo, then the folder's own name.
function folder(f, tone, text) {
  // Its own clipped box, so a long folder is cut inside it and never drawn over the pieces beside it.
  const line = h_flex().flex_none().max_w(FOLDER_MAX).overflow_hidden().gap(4).items_center().child(label(9, 700).text_color(tone.dim).child("DIR"));
  if (f.kind === "worktree") {
    return line
      .child(value(f.repo, text).flex_shrink(10))
      .child(label(9, 700).px(3).bg(C.teal).text_color(DARK).child("WT"))
      .child(value(f.worktree, text).flex_shrink(1));
  }
  const cut = f.path.lastIndexOf("/") + 1;
  return line.child(h_flex().min_w_0()
    .when(cut > 0, (e) => e.child(value(f.path.slice(0, cut), text).flex_shrink(100)))
    .child(value(f.path.slice(cut), text).flex_shrink(1)));
}

function memory(mem, tone, waiting) {
  const lit = pips(mem / 10, waiting ? C.yellow : tone.main, PIPS_W);
  return h_flex().flex_none().gap(5).items_center()
    .child(label(10, 700).text_color(tone.dim).child("MEM"))
    // Lit and unlit pips are both dark against the yellow strip, so there they sit on a dark plate.
    .child(waiting ? div().flex_none().p(2).bg(DARK).child(lit) : lit)
    .child(label(11, 700).text_color(tone.main).child(Math.round(mem) + "%"));
}

export default class Pane {
  init(_props, cx) {
    // The strip's width, for stripFit; null until the first layout reports it.
    this.width = null;
    // The wait clock's: the chip counts seconds only while this pane's agent waits, and nothing else in the strip moves.
    cx.timer.every(1000, (cx) => {
      if (appWindow()?.visible === false) return;
      const member = this.member();
      // With no known start the chip shows no time, so nothing on the strip changes.
      if (member === null || member.status !== "blocked" || member.waitSince === null) return;
      cx.notify();
    });
  }

  // Null before the head's first publish, and for a pane that holds no live agent of this computer.
  member() {
    const value = shared("livewire");
    if (value === undefined || value === null) return null;
    return paneMember(value.crew, props()?.pane);
  }

  render(_cx) {
    const pane = panes().find((p) => p.pane === props()?.pane);
    if (!pane) return div();
    const id = pane.pane;
    const member = this.member();
    // A member is only found in a published board, which carries the layout's profiles.
    const head = paneHead(member, pane, Date.now(), home(), member === null ? {} : shared("livewire").profiles);
    const tone = TONES[head.tone];
    const waiting = head.tone === "wait";

    const row = h_flex().h(STRIP_H - RULE_H).w_full().min_w_0().flex_none().pr(8).gap(9).items_center().overflow_hidden().bg(tone.fill);
    if (head.gate !== null && head.gate !== "") {
      row.child(slantPlate(PLATE_W, STRIP_H - RULE_H, PLATE_SLANT, tone.plate)
        .child(h_flex().absolute().top(0).left(0).h_full().pl(10).items_center()
          .font_family(FONT.label).font_weight(700).text_size(13).text_color(tone.code).child(head.gate)));
    } else {
      row.child(div().w(1).flex_none());
    }
    row.child(glow(div().flex_none().max_w(240).truncate()
      .font_family(FONT.label).font_weight(700).text_size(15).text_color(tone.main).child(head.name.toUpperCase())));
    const fit = stripFit(head, this.width);
    if (head.profile !== null && fit.profile) {
      row.child(div().flex_none().whitespace_nowrap().font_family(FONT.label).font_weight(600).text_size(12).text_color(tone.dim).child("// " + head.profile));
    }
    if (head.chip !== null) {
      row.child(label(10.5, 700).px(6).h(16).flex().items_center().border_1().border_color(waiting ? DARK : tone.chipText)
        .when(tone.chip !== null, (e) => e.bg(tone.chip)).text_color(tone.chipText).child(head.chip));
    }
    // A piece that does not fit is left out whole (stripFit); one that does sits in its own clipped box.
    const text = waiting ? DARK : C.text;
    if (head.session !== null && fit.session) {
      row.child(h_flex().flex_none().max_w(SESSION_MAX).overflow_hidden().gap(4).items_center()
        .child(label(9, 700).text_color(tone.dim).child("SESSION"))
        .child(value(head.session, text).flex_shrink(1)));
    }
    if (head.folder !== null && fit.folder) row.child(folder(head.folder, tone, text));
    row.child(div().flex_1().min_w(8).h(0).border_t(1).border_dashed().border_color(tone.dim));
    if (head.branch !== null && fit.branch) {
      row.child(div().flex_none().whitespace_nowrap().font_family(FONT.mono).font_weight(500).text_size(9).text_color(tone.dim).child(head.branch));
    }
    if (head.mem !== null) row.child(memory(head.mem, tone, waiting));
    row
      .child(key("split-" + id, "split-right", tone.key, "pane.split", { direction: "right", pane: id }))
      .child(key("zoom-" + id, pane.zoomed ? "unzoom" : "zoom", tone.key, "pane.zoom", { pane: id }))
      .child(key("close-" + id, "close", tone.key, "pane.close", { pane: id }));

    return v_flex().id("pane-head-" + id).size_full().bg(C.bg)
      .on_size_change((size, cx) => {
        const width = size.width / zoom();
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .on_mouse_down("left", stop)
      .on_click(() => run("pane.focus", { pane: id }))
      .child(row)
      .child(div().h(RULE_H).w_full().flex_none().bg(waiting ? C.yellow : tone.main));
  }
}
