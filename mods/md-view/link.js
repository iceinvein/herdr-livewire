// A Cmd/Ctrl-click on a Markdown path opens it in a viewer pane beside the terminal, or in the tab's viewer if it has one.
import { panes, run, shared, setShared } from "herdr";
import { fileOf, viewerIn } from "./scene.js";

export async function handleLink({ link, source }) {
  const file = fileOf(link, source);
  if (file === null || source.tab === null) return "pass";
  const all = panes();
  const tabs = new Set(all.map((p) => p.tab));
  // Entries for closed tabs would otherwise pile up in the persisted value.
  const opened = Object.fromEntries(Object.entries(shared("md-view") ?? {}).filter(([tab]) => tabs.has(tab)));
  // A repeat click on the same line is a fresh request to go there, so each record carries when it was made.
  const record = { ...file, at: Date.now() };
  setShared("md-view", { ...opened, [source.tab]: record });
  if (viewerIn(all, source.tab) !== null) return "handled";
  run("pane.split", { ...(source.pane === null ? {} : { pane: source.pane }), direction: "right", mod: "md-view", props: { tab: source.tab, file: record } });
  return "handled";
}
