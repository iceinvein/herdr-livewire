// What every role of Livewire draws with: the colours, the two faces, and the shapes taken from the reference screens.
import { div, svg, PathBuilder } from "gpui-kit";
import { settings } from "herdr";

// Yellow means "this wants you" and is used for nothing else.
export const C = {
  bg: "#0b0406", panel: "#14070a", line: "#5c2024",
  coral: "#ff5c4d", cyan: "#5ef6ff", teal: "#2ad2c9", green: "#1ded83", yellow: "#f3e600",
  dim: "#a8524c", idle: "#4a1c20", text: "#c9fbff",
  modulePanel: "#0c2a2e", callPanel: "#1c1505",
};

// JetBrains Mono ships with Herdr, so fonts/ holds no copy of it. IBM Plex Mono in fonts/ is the terminal's, named by the layout.
export const FONT = { label: "Rajdhani", mono: "JetBrains Mono" };

// Reported sizes are window px and written lengths are not, so every role that mixes them divides by this.
export function zoom() {
  const value = settings().zoom;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error("livewire: the zoom in settings is " + JSON.stringify(value) + ", not a number above 0");
  }
  return value;
}

// facts.trace_ms
export const TRACE_MS = 200;
export const SAMPLES = 60;

// What stops a press at an element. A press that reaches the window would start dragging it or take the keyboard from the terminal.
export const stop = (_e, cx) => cx.stop_propagation();

const layer = (path, colour) => globalThis.window.paint_path(path, colour).absolute().top(0).left(0).size_full();

// Alternate samples go below the middle so a run of activity reads as a signal, not as a hill.
export function tracePath(samples, w, h) {
  const mid = h / 2;
  const y = (i) => mid + (i % 2 === 0 ? -1 : 1) * samples[i] * mid;
  const path = PathBuilder.stroke(1);
  if (samples.length === 0) return path.move_to(0, mid).line_to(w, mid).build();
  if (samples.length === 1) return path.move_to(0, y(0)).line_to(w, y(0)).build();
  const step = w / (samples.length - 1);
  path.move_to(0, y(0));
  for (let i = 1; i < samples.length; i++) path.line_to(i * step, y(i));
  return path.build();
}

// The stroke is 1 px wide and centred on the line, so the outline sits half a px inside the box to stay whole.
const cutOutline = (builder, w, h, cut) => builder
  .move_to(0.5, 0.5).line_to(w - 0.5, 0.5).line_to(w - 0.5, h - cut).line_to(w - cut, h - 0.5).line_to(0.5, h - 0.5)
  .close().build();

function cutPanel(w, h, cut) {
  return cutOutline(PathBuilder.stroke(1), w, h, cut);
}

// facts.cut_corner
export function panel(w, h, cut, stroke, fill) {
  return div().relative().w(w).h(h)
    .child(layer(cutOutline(PathBuilder.fill(), w, h, cut), fill))
    .child(layer(cutPanel(w, h, cut), stroke));
}

export function slantPlate(w, h, slant, fill) {
  const path = PathBuilder.fill().move_to(0, 0).line_to(w, 0).line_to(w - slant, h).line_to(0, h).close().build();
  return div().relative().flex_none().w(w).h(h).child(layer(path, fill));
}

const MARK = 8;

export function brackets(size, colour) {
  const bar = () => div().absolute().w(MARK).h(1).bg(colour);
  const post = () => div().absolute().w(1).h(MARK).bg(colour);
  return div().relative().flex_none().w(size).h(size)
    .child(bar().top(0).left(0)).child(post().top(0).left(0))
    .child(bar().top(0).right(0)).child(post().top(0).right(0))
    .child(bar().bottom(0).left(0)).child(post().bottom(0).left(0))
    .child(bar().bottom(0).right(0)).child(post().bottom(0).right(0));
}

export function pips(n, colour, width) {
  const lit = Math.round(n);
  const row = div().flex().flex_none().w(width).h(7).gap(2);
  for (let i = 0; i < 10; i++) row.child(div().flex_1().h_full().bg(i < lit ? colour : C.idle));
  return row;
}

export function keyBox(text, colour) {
  return div().flex().flex_none().items_center().justify_center().min_w(30).h(30).px(6)
    .border_1().border_color(colour).rounded(4)
    .font_family(FONT.label).font_weight(700).text_size(17).text_color(colour).child(text);
}

// One of the four lines that frame the terminal while a call is up. Off is the same element with no thickness.
export function edge(side, on) {
  const thick = on ? 2 : 0;
  const line = div().absolute().bg(C.yellow);
  if (side === "top") return line.top(0).left(0).w_full().h(thick);
  if (side === "bottom") return line.bottom(0).left(0).w_full().h(thick);
  if (side === "left") return line.top(0).left(0).h_full().w(thick);
  if (side === "right") return line.top(0).right(0).h_full().w(thick);
  throw new Error("livewire: an edge is on the top, right, bottom or left, not " + JSON.stringify(side));
}

// facts.glow is false: the app has no text shadow and no blur, so the glow is dropped and there is nothing to branch to.
export function glow(element) {
  return element;
}

// Each pattern is a picture the app draws once and keeps; as a path it was rebuilt on every redraw of its block.
// A picture cannot say "repeat to the edges", so tiles are laid past the widest screen and the tallest block and
// their layer clips the rest. A tile is a whole number of both gaps (14 and 3) each way, so the pattern runs on
// across the joins. It is no larger because the app drew nothing for a picture 2600 wide or 840 tall.
const ART = "mods/livewire/art/";
const TILE_W = 1960, TILE_H = 420, ACROSS = 2, DOWN = 6;

function pattern(file, colour) {
  const tiles = div().absolute().top(0).left(0).size_full().overflow_hidden();
  for (let row = 0; row < DOWN; row++) {
    for (let column = 0; column < ACROSS; column++) {
      tiles.child(svg(ART + file).absolute().top(row * TILE_H).left(column * TILE_W).w(TILE_W).h(TILE_H).text_color(colour));
    }
  }
  return tiles;
}

// facts.dot_grid
// Goes in first, under everything the block draws.
export function backdrop() {
  return pattern("dots.svg", "#ff5c4d1f");
}

// facts.scanlines
// Goes in last, over everything the block draws. It has no handler, so clicks fall through to what is under it.
export function scan() {
  return pattern("scan.svg", "#ffffff09");
}

// One beat in twenty a space appears before the element and the one after it goes, so the element steps sideways
// for a quarter second every five seconds and its neighbours stay where they are. Every frames() shares one clock.
const BEATS = 20;
const BEAT_MS = 250;
const LEAD = Array.from({ length: BEATS }, (_, i) => (i === BEATS - 1 ? " " : ""));
const TRAIL = Array.from({ length: BEATS }, (_, i) => (i === BEATS - 1 ? "" : " "));

// facts.glitch
export function glitch(element) {
  const space = (beats) => div().flex_none().whitespace_nowrap().font_family(FONT.mono).text_size(5).frames(beats, BEAT_MS);
  return div().flex().flex_none().items_center().child(space(LEAD)).child(element).child(space(TRAIL));
}
