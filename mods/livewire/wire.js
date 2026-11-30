// The wire block under the terminal: the herd's activity as one trace, the last events, and the quota left on each account.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { shared, window as appWindow } from "herdr";
import { levelOf, pushSample, perMinute, wirePinned, newSince } from "./scene.js";
import { C, FONT, TRACE_MS, SAMPLES, tracePath, pips, edge, glow, backdrop, scan, stop } from "./look.js";

const RAIL_W = 176;
const ACTIVITY_W = 232, RAM_W = 330;
const PANE_H = 116, TITLE_H = 20;
const TRACE_W = ACTIVITY_W - 16, TRACE_H = 44;
// Eight lines fill the 91 px under the title: 116 - 20 for the title, - 5 below the last line.
const LINE_H = 11, LINE_TEXT = 9.5;
const BAR_W = 2, BAR_MIN = 16, MARKER_H = 14;
const DARK = "#0a0a0a";
const WHITE = "#ffffff";

const two = (n) => String(n).padStart(2, "0");

function timeOf(at) {
  const time = new Date(at);
  return two(time.getHours()) + ":" + two(time.getMinutes()) + ":" + two(time.getSeconds());
}

function minutesAndSeconds(ms) {
  const seconds = Math.round(ms / 1000);
  return Math.floor(seconds / 60) + ":" + two(seconds % 60);
}

// A level under a hundredth moves the trace by less than a quarter px, and a level that never
// reaches a plain 0 would keep an idle herd redrawing for minutes.
const sampleOf = (events, now) => Math.round(levelOf(events, null, now) * 100) / 100;

// The newest event stands for the list: the loader only ever adds after it.
const linesKey = (value) => JSON.stringify(value.events[value.events.length - 1] ?? null);

// Where the list stands, as one string so two readings compare.
const viewOf = (scroll) => [scroll.offset().y, scroll.viewport_size().height, scroll.content_size().height].join(" ");

// The rail's thumb: thin, in the line colour, which the theme's bar would not take.
function bar(offset, viewport, content) {
  if (content <= viewport || viewport === 0) return null;
  const h = Math.max(BAR_MIN, (viewport * viewport) / content);
  const top = (offset / (content - viewport)) * (viewport - h);
  return div().absolute().right(0).top(top).w(BAR_W).h(h).bg(C.line);
}

function pane(title) {
  return v_flex().relative().h(PANE_H).min_w_0().border_t_1().border_color(C.coral)
    .child(h_flex().h(TITLE_H).flex_none().px(8).items_center().justify_between()
      .child(glow(div().flex_none().font_family(FONT.label).font_weight(600).text_size(13).text_color(C.coral).child(title))));
}

function figure(text, word) {
  return v_flex().flex_none()
    .child(div().h(19).font_family(FONT.label).font_weight(600).text_size(17).line_height("19px").text_color(C.cyan).child(text))
    .child(div().font_family(FONT.mono).font_weight(500).text_size(10).line_height("11px").text_color(C.coral).child(word));
}

function activity(value, samples, now) {
  const mean = value.waits.mean;
  return pane("HERD ACTIVITY").w(ACTIVITY_W).flex_none()
    .child(div().flex_1().min_h_0().px(8)
      .child(globalThis.window.paint_path(tracePath(samples, TRACE_W, TRACE_H), C.cyan).w(TRACE_W).h(TRACE_H)))
    .child(h_flex().flex_none().px(8).pb(6).gap(12)
      .child(figure(String(perMinute(value.events, now)), "events/min"))
      .child(figure(String(value.waits.today), "calls today"))
      .child(figure(mean === null ? "" : minutesAndSeconds(mean), "mean reply")));
}

function line(event) {
  const all = event.verb === "CALL" ? C.yellow : event.verb === "YOU" ? WHITE : null;
  return h_flex().h(LINE_H).flex_none().gap(10).items_center()
    .font_family(FONT.mono).text_size(LINE_TEXT).line_height(LINE_H + "px")
    .child(div().flex_none().whitespace_nowrap().text_color(all ?? C.dim).child(timeOf(event.at)))
    .child(div().w(26).flex_none().whitespace_nowrap().font_weight(700).text_color(all ?? C.cyan).child(event.gate))
    .child(div().w(56).flex_none().whitespace_nowrap().text_color(all ?? C.coral).child(event.verb))
    .child(div().flex_1().min_w_0().truncate().text_color(all ?? C.text).child(event.target));
}

// Oldest at the top, newest at the bottom. Scrolled up, the list stays put and the corner counts what arrived since.
function theWire(value, scroll, unseen, back) {
  const offset = scroll.offset().y;
  const thumb = bar(offset, scroll.viewport_size().height, scroll.content_size().height);
  return pane("THE WIRE").flex_1()
    // The gap under the last line sits outside the scroll area, so the last line in view is the list's end.
    .child(v_flex().relative().flex_1().min_h_0().pb(5)
      .child(v_flex().id("wire-lines").flex_1().min_h_0().overflow_y_scroll().track_scroll(scroll).px(10)
        .children(value.events.map(line)))
      .when(thumb !== null, (e) => e.child(thumb))
      .when(unseen > 0, (e) => e.child(div().id("wire-new").absolute().right(6).bottom(4).h(MARKER_H).px(4).bg(C.teal)
        .font_family(FONT.label).font_weight(700).text_size(10).line_height(MARKER_H + "px").text_color(DARK)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          back(cx);
        })
        .child("▼ " + unseen + " NEW"))));
}

function lamps(inFlight) {
  const row = h_flex().w(22).flex_none().gap(2);
  if (inFlight === null) return row;
  for (let i = 0; i < 3; i++) row.child(div().size(6).flex_none().bg(i < inFlight ? C.cyan : C.idle));
  return row;
}

const lit = (reading) => (reading === "RESET" ? 10 : reading === "NO READING" ? 0 : reading.left / 10);
const figureOf = (reading) => (typeof reading === "string" ? reading : reading.left + "%");
const weekOf = (reading) => (reading === "NO READING" ? "" : "WK " + figureOf(reading));

function ramRow(row) {
  const colour = (plain) => (row.low ? C.yellow : plain);
  const small = () => div().flex_none().whitespace_nowrap().font_family(FONT.mono).font_weight(500).text_size(9.5).text_color(C.dim);
  return h_flex().h(14).flex_none().gap(5).items_center()
    .child(div().w(46).flex_none().whitespace_nowrap().font_family(FONT.label).font_weight(700).text_size(12.5).text_color(colour(C.coral)).child(row.label))
    .child(pips(lit(row.five), colour(C.cyan), 64))
    .child(div().w(60).flex_none().whitespace_nowrap().text_right()
      .font_family(FONT.label).font_weight(700).text_size(12).text_color(row.five === "NO READING" ? C.dim : colour(C.cyan))
      .child(figureOf(row.five)))
    .child(small().w(40).child(row.resetsIn))
    .child(small().w(50).child(weekOf(row.week)))
    .child(lamps(row.inFlight));
}

function ram(value) {
  const [direct, ...gateway] = value.ram;
  const block = pane("RAM").w(RAM_W).flex_none();
  if (direct === undefined) return block;
  return block
    .when(gateway.length > 0, (e) => e.child(div().absolute().top(0).right(10).h(TITLE_H)
      .font_family(FONT.label).font_weight(700).text_size(10).line_height(TITLE_H + "px").text_color(C.teal)
      .child(value.gateway.label + " \u00b7 " + gateway.length)))
    .child(v_flex().flex_1().min_h_0().px(10).pt(2).pb(7).justify_between()
      .child(ramRow(direct))
      .when(gateway.length > 0, (e) => e.child(div().h(1).flex_none().bg(C.line)))
      .children(gateway.map(ramRow)));
}

export default class Wire {
  init(_props, cx) {
    this.samples = new Array(SAMPLES).fill(0);
    this.lines = "";
    this.scroll = ScrollHandle.new();
    this.view = "";
    // The time of the newest line when the person scrolled up, null while the list follows its end.
    this.seenAt = null;
    // Nothing is drawn that this callback did not change: a flat trace stays flat, so an idle herd
    // costs no redraw, and nothing is sampled while nobody can see the window.
    cx.timer.every(TRACE_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      const value = shared("livewire");
      if (value === undefined || value === null) return;
      const sample = sampleOf(value.events, Date.now());
      const lines = linesKey(value);
      // A spike already in the buffer still has to travel out of it, so the trace moves until every sample is flat.
      const moved = sample !== 0 || this.samples.some((s) => s !== 0);
      // The same beat notices a scroll: leaving the end unpins the list, coming back to it pins it again.
      const view = viewOf(this.scroll);
      if (view !== this.view) {
        const pinned = wirePinned(this.scroll.offset().y, this.scroll.viewport_size().height, this.scroll.content_size().height);
        if (pinned) this.seenAt = null;
        else if (this.seenAt === null) this.seenAt = value.events[value.events.length - 1]?.at ?? null;
      }
      if (!moved && lines === this.lines && view === this.view) return;
      if (moved) this.samples = pushSample(this.samples, sample, SAMPLES);
      this.lines = lines;
      this.view = view;
      cx.notify();
    });
  }

  render(_cx) {
    const value = shared("livewire");
    const root = div().id("wire").relative().size_full().overflow_hidden().bg(C.bg).child(backdrop());
    if (value === undefined || value === null) return root.child(scan());
    // A new board redraws every copy, so the lines on screen are these whether or not the timer has run since.
    this.lines = linesKey(value);
    // Followed to its end while pinned: a request that changes nothing when the last line is already in view.
    if (this.seenAt === null && value.events.length > 0) this.scroll.scroll_to_item(value.events.length - 1);
    const back = (cx) => {
      this.seenAt = null;
      this.scroll.scroll_to_item(value.events.length - 1);
      cx.notify();
    };
    return root
      .child(h_flex().absolute().top(0).left(0).size_full().pt(8).pb(8).pl(14).gap(10).items_start()
        .child(activity(value, this.samples, Date.now()))
        .child(theWire(value, this.scroll, newSince(value.events, this.seenAt), back))
        .child(ram(value)))
      // The wire block's part of the frame around the terminal: everything right of the rail.
      .child(div().absolute().top(0).bottom(0).left(RAIL_W).right(0).child(edge("top", value.front !== null)))
      .child(scan());
  }
}
