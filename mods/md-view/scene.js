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

// The text split at the blank lines around a 1-based line, so the block holding it can be its own scroll child.
// A blank line inside a code fence is part of the fence, so a split never cuts one in half. Null past the end.
export function blocksAround(text, line) {
  const lines = text.split("\n");
  const at = line - 1;
  if (at < 0 || at >= lines.length) return null;
  const fenced = [];
  let open = false;
  for (const l of lines) {
    const fence = /^\s*(```|~~~)/.test(l);
    fenced.push(open || fence);
    if (fence) open = !open;
  }
  const gap = (i) => lines[i].trim() === "" && !fenced[i];
  let first = at, last = at;
  while (first > 0 && !gap(first - 1)) first--;
  while (last < lines.length - 1 && !gap(last + 1)) last++;
  const before = lines.slice(0, first).join("\n");
  return {
    before,
    block: lines.slice(first, last + 1).join("\n"),
    after: lines.slice(last + 1).join("\n"),
    start: first === 0 ? 0 : before.length + 1,
  };
}

// The editor highlights with the grammars it ships, named by their file extension. It has none for Swift, Kotlin, TOML or Zig,
// and TypeScript and SCSS read well enough with the grammar of the language they extend.
const LANGUAGES = {
  md: "markdown", markdown: "markdown",
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", mts: "js", cts: "js",
  py: "py", go: "go", rs: "rs", java: "java", rb: "rb",
  sh: "sh", bash: "sh", zsh: "sh",
  json: "json", yaml: "yaml", yml: "yaml",
  css: "css", scss: "css", html: "html", htm: "html", sql: "sql",
  c: "c", h: "c", cpp: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp", hxx: "cpp", hh: "cpp",
  lua: "lua", php: "php",
};

// The language a file is shown in: "markdown", an editor grammar, or null when the viewer cannot show it.
export function languageOf(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot === -1) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(LANGUAGES, ext) ? LANGUAGES[ext] : null;
}

// A selection made on the old text, moved inside a new text of the given length.
export function clampRange(range, length) {
  return { start: Math.min(range.start, length), end: Math.min(range.end, length) };
}

export function viewerIn(panes, tab) {
  return panes.find((p) => p.mod === "md-view" && p.tab === tab)?.pane ?? null;
}

// A click in a tab that already has a viewer changes what that viewer shows, so the latest click wins over the props it was made with.
export function shownFile(opened, props) {
  return opened?.[props.tab] ?? props.file;
}
