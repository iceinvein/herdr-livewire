// The head: the one copy that loads the board and publishes it, and the strip across the top of the window.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, shared, setShared, run, openOverlay, checking, watchFolder, window as appWindow } from "herdr";
import { gateOf } from "./herd.js";
import { stateDir } from "./load.js";
import { loadBoard } from "./loader.js";
import { tabsFold, TAB, loadOverdue } from "./scene.js";
import { C, FONT, edge, glow, glitch, backdrop, scan, stop, zoom } from "./look.js";

const BUTTONS_W = 78, RAIL_W = 432, WALL_W = 432, TAB_H = 28;

const STORED = ["history", "remembered", "waits"];
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isWaits = (value) => isRecord(value) && isRecord(value.open) && Array.isArray(value.done);
const isProfile = (value) => isRecord(value) && typeof value.label === "string" && (value.mark === undefined || typeof value.mark === "string");

// Undefined for a key that was never set, null for a value that cannot be used.
// herdr.d.ts promises null for an unset key, but the host hands back undefined.
const readStored = (key, usable) => {
  const text = localStorage.getItem(key);
  if (text === null || text === undefined) return undefined;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    // A corrupt value would keep the board from starting at all; it only loses what it remembered.
    console.error("livewire: stored " + key + " is not valid JSON, starting without it", e);
    return null;
  }
  if (!usable(value)) {
    console.error("livewire: stored " + key + " is not what the board keeps there, starting without it");
    return null;
  }
  return value;
};

const two = (n) => String(n).padStart(2, "0");

function timeOfDay(now) {
  const time = new Date(now);
  return two(time.getHours()) + ":" + two(time.getMinutes()) + ":" + two(time.getSeconds());
}

export default class Head {
  init(props, cx) {
    this.profiles = props.profiles ?? {};
    if (!isRecord(this.profiles) || !Object.values(this.profiles).every(isProfile)) {
      throw new Error("livewire: the head's profiles prop is " + JSON.stringify(props.profiles) + ", not { <config folder>: { label, mark? } }");
    }
    this.value = null;
    // The tab strip's measured width and the folded tab under the pointer.
    this.tabsWidth = null;
    this.hoveredTab = null;
    this.published = null;
    this.loading = null;
    this.again = false;
    this.first = true;
    this.kept = { history: {}, remembered: {}, open: {}, done: [], seen: {}, events: [], firstSeen: [], lastSent: 0, read: null };
    this.stored = {};
    if (checking()) return;
    const restored = { history: readStored("history", isRecord), remembered: readStored("remembered", isRecord), waits: readStored("waits", isWaits) };
    const waits = restored.waits ?? { open: {}, done: [] };
    this.kept = {
      ...this.kept,
      history: restored.history ?? {},
      remembered: restored.remembered ?? {},
      open: waits.open,
      done: waits.done,
      // A copy is made anew each time its layout is shown, and an answer sent before that is not news to it.
      lastSent: shared("livewire-sent")?.at ?? 0,
    };
    this.stored = this.storable();
    // Forgetting that an unusable value is stored makes the next write replace it, so it is not logged again on every start.
    for (const key of STORED) {
      if (restored[key] === null) delete this.stored[key];
    }
    cx.spawn(async (cx) => {
      try {
        await this.load();
      } catch (e) {
        console.error("livewire: the first load failed", e);
      }
      cx.notify();
    });
    cx.timer.every(3000, (cx) => {
      if (this.unseen()) return;
      cx.spawn(async (cx) => {
        try {
          await this.load();
        } catch (e) {
          console.error("livewire: the 3 s load failed", e);
        }
        cx.notify();
      });
    });
    // The clock's: the time shows seconds, and nothing else in the head changes that often.
    cx.timer.every(1000, (cx) => {
      if (appWindow()?.visible === false) return;
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          await watchFolder(stateDir());
        } catch (e) {
          // A watch that rejects tends to reject at once every time, so retrying would spin.
          console.error("livewire: cannot watch the state files, loading every 3 s only", e);
          return;
        }
        if (this.unseen()) continue;
        try {
          await this.load();
        } catch (e) {
          console.error("livewire: loading after a state file change failed", e);
        }
        cx.notify();
      }
    });
  }

  // What happens while nobody can see the window has no times anyone read, so the load after a skipped one starts over.
  unseen() {
    if (appWindow()?.visible !== false) return false;
    this.first = true;
    return true;
  }

  storable() {
    return {
      history: JSON.stringify(this.kept.history),
      remembered: JSON.stringify(this.kept.remembered),
      waits: JSON.stringify({ open: this.kept.open, done: this.kept.done }),
    };
  }

  // A request during a read may follow a change that read already missed, so it earns one more read;
  // any number of requests during the same read share that one.
  // A load that never finishes is dropped, and what it would bring back late is not used.
  load() {
    if (this.loading) {
      if (!loadOverdue(this.loadingSince, Date.now())) {
        this.again = true;
        return this.loading;
      }
      console.error("livewire: a load has run " + Math.round((Date.now() - this.loadingSince) / 1000) + " s without finishing, so it is dropped and a fresh one starts");
      // The dropped load counted nothing, so the fresh one is the first again.
      this.first = true;
    }
    const token = {};
    this.loadToken = token;
    this.loadingSince = Date.now();
    this.loading = (async () => {
      try {
        do {
          this.again = false;
          await this.read(token);
        } while (this.again && this.loadToken === token);
      } finally {
        if (this.loadToken === token) this.loading = null;
      }
    })();
    return this.loading;
  }

  async read(token) {
    const first = this.first;
    this.first = false;
    let loaded;
    try {
      loaded = await loadBoard(this.kept, Date.now(), first, {
        pick: shared("livewire-pick") ?? null,
        sent: shared("livewire-sent") ?? null,
        gateway: shared("livewire-gateway") ?? null,
        profiles: this.profiles,
      });
    } catch (e) {
      // The load that failed counted nothing, so the next one is still the first.
      if (first && this.loadToken === token) this.first = true;
      throw e;
    }
    if (this.loadToken !== token) return;
    this.kept = loaded.kept;
    this.value = loaded.value;
    const storable = this.storable();
    for (const key of STORED) {
      if (storable[key] !== this.stored[key]) localStorage.setItem(key, storable[key]);
    }
    this.stored = storable;
    // Every copy redraws on a shared value, so the same board is not published twice.
    const text = JSON.stringify(loaded.value);
    if (text === this.published) return;
    const firstPublish = this.published === null;
    this.published = text;
    setShared("livewire", loaded.value);
    if (firstPublish) this.boot(loaded.value);
  }

  // Once per switch to the layout: a copy made anew starts with an empty sessionStorage, and a reloaded one keeps it.
  boot(value) {
    if (shared("layout") !== "livewire") return;
    const booted = sessionStorage.getItem("livewire-booted");
    if (booted !== null && booted !== undefined) return;
    sessionStorage.setItem("livewire-booted", String(Date.now()));
    // A size of 1 is the whole window.
    openOverlay({
      mod: "livewire", props: { role: "boot", agents: value.crew.length, gateway: value.gateway }, kind: "window", frame: "none", key: "livewire-boot",
      width: 1, height: 1, at: { x: 0, y: 0 },
    });
  }

  figure(count, word, colour) {
    return v_flex().flex_none().font_family(FONT.label).text_color(colour)
      .child(div().font_weight(700).text_size(20).child(String(count)))
      .child(div().font_weight(600).text_size(11).child(word));
  }

  tab(all, space, tab, folded) {
    // A tab whose agent waits carries the same yellow as its slot, so the strip says where to look.
    const waiting = (this.value?.crew ?? []).some((m) => m.tab === tab.id && m.status === "blocked" && !m.offline);
    const tone = tab.active ? C.cyan : C.coral;
    const plate = waiting ? C.yellow : tone;
    const named = !folded || tab.active || this.hoveredTab === tab.id;
    return h_flex().id("tab-" + tab.id).relative().flex_none().h(TAB_H).pl(4).pr(10).gap(TAB.gap).items_center()
      .border_1().border_color(tab.active ? C.cyan : C.line).bg(tab.active ? C.modulePanel : C.panel)
      .when(!tab.active, (e) => e.hover((h) => h.border_color(C.coral)))
      .font_family(FONT.label).font_weight(600).text_size(14).text_color(tone)
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        if (e.click_count === 2) run("tab.rename", { id: tab.id });
      })
      .on_click(() => run("tab.select", { id: tab.id }))
      // A folded tab shows its name while the pointer is on it, so a gate alone never hides which tab it is.
      .on_hover((hovered, cx) => {
        if (!folded) return;
        if (hovered) this.hoveredTab = tab.id;
        else if (this.hoveredTab === tab.id) this.hoveredTab = null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: space.id } } });
      })
      .child(div().flex_none().px(TAB.gatePad / 2).h(18).line_height("18px").bg(plate).text_color(C.bg)
        .font_family(FONT.mono).font_weight(700).text_size(11).child(gateOf(all, space.id, tab.id)))
      .when(named, (e) => e.child(div().max_w(TAB.nameMax).truncate().child(tab.name.toUpperCase())))
      // The shown tab opens onto the terminal below it, as a tab does.
      .when(tab.active, (e) => e.child(div().absolute().left(0).right(0).bottom(-1).h(2).bg(C.cyan)));
  }

  render() {
    const value = this.value;
    const all = spaces();
    const space = all.find((s) => s.active);
    const tabs = space?.tabs ?? [];

    const folded = tabsFold(tabs.map((tab) => ({ gate: gateOf(all, space.id, tab.id), name: tab.name.toUpperCase(), active: tab.active })), this.tabsWidth);
    // A tab can close under the pointer, which then never leaves it.
    if (!tabs.some((tab) => tab.id === this.hoveredTab)) this.hoveredTab = null;

    const add = h_flex().id("tab-new").size(TAB_H).flex_none().items_center().justify_center()
      .border_1().border_color(C.line)
      .font_family(FONT.label).font_weight(700).text_size(16).text_color(C.coral)
      .on_mouse_down("left", stop)
      .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
      .child("+");

    const strip = h_flex().absolute().top(0).left(0).right(0).bottom(0).min_w_0().pr(14).gap(22).items_center().overflow_hidden()
      .child(div().w(BUTTONS_W).flex_none())
      .child(glitch(glow(div().flex_none().font_family(FONT.label).font_weight(700).text_size(17).text_color(C.coral).child("HERDR//LIVE"))));
    if (value !== null) {
      const { working, waiting, delivered, dormant } = value.figures;
      strip.child(h_flex().flex_none().gap(20).items_center()
        .child(this.figure(working, "WORKING", C.cyan))
        .child(this.figure(waiting, "NEED YOU", waiting > 0 ? C.yellow : C.dim))
        .child(this.figure(delivered, "DELIVERED", C.green))
        .child(this.figure(dormant, "DORMANT", C.dim)));
    }
    strip
      // The tabs take the spare width and are the part that clips, so the figures and the time stay whole.
      .child(h_flex().id("tabs").flex_1().min_w_0().gap(TAB.after).items_center().overflow_hidden()
        .on_size_change((size, cx) => {
          const width = size.width / zoom();
          if (width === this.tabsWidth) return;
          this.tabsWidth = width;
          cx.notify();
        })
        .children(tabs.map((tab) => this.tab(all, space, tab, folded)))
        .child(add))
      .child(div().flex_none().font_family(FONT.label).font_weight(700).text_size(20).text_color(C.coral).child(timeOfDay(Date.now())));

    return div().id("head").relative().size_full().bg(C.bg)
      .child(backdrop())
      .child(strip)
      .child(div().absolute().bottom(0).left(0).right(0).h(1).bg(C.coral))
      // The header's part of the frame around the terminal: from the rail's right edge to the wall's left edge.
      .child(div().absolute().top(0).bottom(0).left(RAIL_W).right(WALL_W).child(edge("bottom", value !== null && value.front !== null)))
      .child(scan());
  }
}
