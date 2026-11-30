// Pure parts of the viewer, kept free of "herdr" imports so node can test them.

// A path with a line or range after it, as an agent writes one: a.md:5, a.md:5:3, a.md:5-12, a.md#L5-L12.
const SUFFIX = /(?::\d+(?:[:-]\d+)?|#L\d+(?:-L?\d+)?)$/;

// The file a click names and the machine it is on, or null when it cannot be read from here.
// Herdr resolves local paths itself; for a remote terminal it leaves path null and only the raw text is known.
export function fileOf(link, source) {
  if (link.kind !== "file") return null;
  const at = typeof link.line === "number" ? { line: link.line } : {};
  if (source.machine === null) return link.path === null ? null : { path: link.path, machine: null, ...at };
  const raw = link.raw.replace(SUFFIX, "");
  // The remote home folder is not known here, and a URI is not a path.
  if (raw.startsWith("~") || /^[a-z]+:/i.test(raw)) return null;
  if (raw.startsWith("/")) return { path: raw, machine: source.machine, ...at };
  if (source.cwd === null) return null;
  return { path: source.cwd.replace(/\/$/, "") + "/" + raw.replace(/^\.\//, ""), machine: source.machine, ...at };
}

// Where a 1-based line sits in the text, as offsets for highlight_range, or null past the end.
export function lineRange(text, line) {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", start);
    if (next === -1) return null;
    start = next + 1;
  }
  let end = text.indexOf("\n", start);
  if (end === -1) end = text.length;
  if (end > start && text[end - 1] === "\r") end--;
  return { start, end };
}

export function viewerIn(panes, tab) {
  return panes.find((p) => p.mod === "md-view" && p.tab === tab)?.pane ?? null;
}

// A click in a tab that already has a viewer changes what that viewer shows, so the latest click wins over the props it was made with.
export function shownFile(opened, props) {
  return opened?.[props.tab] ?? props.file;
}
