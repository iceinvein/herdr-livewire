// Split by role because one mod folder serves every block of the layout, so they all share one copy of the core.
import { View } from "gpui-kit";
import { props } from "herdr";
import Head from "./head.js";
import Rail from "./rail.js";
import Wire from "./wire.js";
import Wall from "./wall.js";
import Boot from "./boot.js";
import Pane from "./pane.js";

const ROLES = { head: Head, rail: Rail, wire: Wire, wall: Wall, boot: Boot, pane: Pane };

export default class Livewire extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const name = pr.role ?? "wall";
    const Role = ROLES[name];
    if (!Role) throw new Error('livewire: no role "' + name + '"');
    this.role = new Role();
    this.role.init(pr, cx);
  }

  render(cx) {
    return this.role.render(cx);
  }
}
