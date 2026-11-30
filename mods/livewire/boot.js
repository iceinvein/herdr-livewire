// The boot: four lines over the whole window for two seconds when the layout opens.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, closeOverlay, checking } from "herdr";
import { C, FONT, glow, stop } from "./look.js";

const OPEN_MS = 2000;
const BUTTONS = ["left", "right", "middle", "back", "forward"];
// Nine tenths strength, so the window shows faintly through.
const COVER = C.bg + "e6";

export default class Boot {
  init(given, cx) {
    this.agents = given.agents;
    this.gateway = given.gateway;
    if (checking()) return;
    if (!Number.isInteger(this.agents)) throw new Error("livewire: the boot was given " + JSON.stringify(this.agents) + " agents, not a count");
    const gateway = this.gateway;
    if (gateway !== null && (typeof gateway?.label !== "string" || (gateway.accounts !== "NO READING" && !Number.isInteger(gateway.accounts)))) {
      throw new Error("livewire: the boot was given the gateway " + JSON.stringify(gateway) + ", not a label with a count or \"NO READING\", or null");
    }
    // The boot closes itself: a head that reloads while it is up would otherwise leave a window that stops every press.
    const overlay = props().overlay;
    cx.timer.after(OPEN_MS, () => closeOverlay(overlay));
  }

  line(text, colour) {
    return glow(div().flex_none().whitespace_nowrap().text_color(colour).child(text));
  }

  render() {
    let root = div().id("boot").relative().size_full().bg(COVER);
    // Every button: a press that fell through would land on the board under the boot.
    for (const button of BUTTONS) root = root.on_mouse_down(button, stop);
    const lines = v_flex().absolute().top(0).bottom(0).left_1_4().justify_center().gap(6)
      .font_family(FONT.label).font_weight(700).text_size(18)
      .child(this.line("HERDR//LIVE", C.coral))
      .child(this.line("JACKING IN \u00b7 " + this.agents + " AGENTS FOUND", C.cyan));
    // Null is no gateway published, which is not the same as one that could not be read.
    if (this.gateway?.accounts === "NO READING") lines.child(this.line(this.gateway.label + " NO READING", C.coral));
    else if (this.gateway !== null) lines.child(this.line(this.gateway.label + " \u00b7 " + this.gateway.accounts + " ACCOUNTS \u00b7 OK", C.cyan));
    lines.child(this.line("LINK ESTABLISHED", C.coral));
    return root.child(lines);
  }
}
