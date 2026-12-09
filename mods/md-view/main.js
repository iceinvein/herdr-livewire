// A Markdown or code file shown in a pane, following the latest file clicked in its tab and reloading when a local file changes.
// Markdown is rendered, or shown as source on request; code is shown in Herdr's read-only editor.
import { div } from "gpui-kit";
import { h_flex, v_flex, TextView, ScrollHandle, Editor, EditorState } from "gpui-base";
import { props as given, shared, readTextFile, watchFolder, theme, settings, checking } from "herdr";
import { shownFile, lineRange, blocksAround, languageOf, clampRange } from "./scene.js";

const isFile = (f) => typeof f === "object" && f !== null && typeof f.path === "string" && (f.machine === null || typeof f.machine === "string") && (f.line === undefined || Number.isInteger(f.line)) && (f.at === undefined || typeof f.at === "number");

const folderOf = (path) => path.slice(0, path.lastIndexOf("/")) || "/";
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

export default class MarkdownView {
  init() {
    // A mod pane's props come from props(), not init's argument.
    const props = given();
    const none = props === null || props === undefined || Object.keys(props).length === 0;
    // A pane opened without props (a command typed by hand, or herdr-app check) has no file to show and says so.
    if (!none && (typeof props.tab !== "string" || !isFile(props.file))) {
      throw new Error("md-view: props are " + JSON.stringify(props) + ", not { tab, file: { path, machine } }");
    }
    this.props = none ? null : props;
    this.key = null;
    this.current = null;
    this.text = null;
    this.problem = null;
    this.watch = null;
    this.scroll = ScrollHandle.new();
    this.scrolledTo = null;
    // Per pane, and kept across Markdown clicks: the reader chose it.
    this.source = false;
    this.code = null;
    this.codeLanguage = null;
    this.codeKey = null;
    this.selectedFor = null;
  }

  // Code is drawn from an editor state, which only a load task or a click can make, never render.
  showCode(language) {
    if (this.code !== null && this.codeLanguage === language) {
      // set_value puts the cursor at the top and scrolls there, so a save of the shown file would throw the reader back to line 1.
      const kept = this.codeKey === this.key ? this.code.selected_range() : null;
      this.code.set_value(this.text);
      if (kept !== null) this.code.set_selected_range(clampRange(kept, this.text.length));
      this.codeKey = this.key;
      return;
    }
    this.code?.release();
    const t = theme();
    this.code = EditorState.new({
      language, value: this.text, readonly: true, font_family: settings().font_family,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
    });
    this.codeLanguage = language;
    this.codeKey = this.key;
    this.selectedFor = null;
  }

  codeLanguageFor(file) {
    const language = languageOf(file.path);
    if (language === null) throw new Error("md-view: " + file.path + " is neither Markdown nor a language the viewer knows");
    return language === "markdown" && !this.source ? null : language;
  }

  // Each open (a new file, or Reload) gets its own token, so a load or watch loop from an earlier open stops instead of piling up.
  open(file, cx) {
    const token = {};
    this.current = token;
    this.key = (file.machine ?? "") + ":" + file.path;
    this.text = null;
    this.problem = null;
    this.watch?.cancel();
    this.watch = null;
    if (checking()) return;
    const folder = folderOf(file.path);
    const name = nameOf(file.path);
    cx.spawn(async (cx) => {
      for (;;) {
        // The watch starts before the read, so a save made during the read still wakes it.
        // watchFolder works on this computer only, so a remote file is read once per click or Reload.
        let watch = file.machine === null ? watchFolder(folder) : null;
        this.watch = watch;
        await this.load(file, token);
        if (this.current !== token) return;
        const language = this.codeLanguageFor(file);
        if (this.text !== null && language !== null) this.showCode(language);
        cx.notify();
        if (watch === null) return;
        for (;;) {
          let changed;
          try {
            changed = await watch;
          } catch (e) {
            console.error("md-view: cannot watch " + folder + ", showing the file as last read", e);
            return;
          }
          if (this.current !== token) return;
          // A changed path can name the file through another spelling (/tmp and /private/tmp), so a match on the name is enough; a false match costs one read.
          if (changed.includes(folder) || changed.some((p) => p === file.path || nameOf(p) === name)) break;
          this.watch = watchFolder(folder);
          watch = this.watch;
        }
      }
    });
  }

  async load(file, token) {
    let text, problem = null;
    try {
      text = await readTextFile(file.path, { on: file.machine });
      if (text === null) problem = "No file at " + file.path;
    } catch (e) {
      problem = "Cannot read " + file.path + ": " + (e?.message ?? String(e));
    }
    if (this.current !== token) return;
    this.text = problem === null ? text : null;
    this.problem = problem;
  }

  render(cx) {
    const t = theme();
    if (this.props === null) return div().size_full().p(16).bg(t.background).text_color(t.muted).child("No file was given to this pane.");
    const file = shownFile(shared("md-view"), this.props);
    if (!isFile(file)) throw new Error("md-view: the file for tab " + this.props.tab + " is " + JSON.stringify(file));
    if ((file.machine ?? "") + ":" + file.path !== this.key) this.open(file, cx);
    const markdown = languageOf(file.path) === "markdown";
    const language = this.codeLanguageFor(file);

    const head = h_flex().id("md-head").flex_none().h(30).px(12).gap(8).items_center()
      .bg(t.chrome).border_b_1().border_color(t.border).text_size(12)
      .child(div().flex_none().font_weight(600).text_color(t.foreground).child(nameOf(file.path)))
      .when(file.line !== undefined, (e) => e.child(div().flex_none().text_color(t.accent).child("line " + file.line)))
      .child(div().flex_1().min_w_0().truncate().text_color(t.muted).child((file.machine === null ? "" : file.machine + ":") + folderOf(file.path)))
      .when(markdown, (e) => e.child(div().id("md-source").flex_none().px(6).rounded(4)
        .text_color(this.source ? t.foreground : t.accent).when(this.source, (s) => s.bg(t.selection))
        .hover((h) => h.text_color(t.foreground)).child("Source")
        .on_click((_e, cx) => {
          this.source = !this.source;
          if (this.source && this.text !== null) this.showCode("markdown");
          cx.notify();
        })))
      .child(div().id("md-reload").flex_none().px(6).text_color(t.accent).hover((h) => h.text_color(t.foreground)).child("Reload")
        .on_click((_e, cx) => {
          this.key = null;
          cx.notify();
        }));

    let parts;
    if (this.problem !== null) parts = [div().p(16).text_color(t.blocked).child(this.problem)];
    else if (this.text === null) parts = [div().p(16).text_color(t.muted).child("Loading…")];
    else if (language !== null) return v_flex().id("md-view").size_full().bg(t.background).text_color(t.foreground)
      .child(head)
      .child(this.codeView(file, language, cx));
    else parts = this.parts(file, t);

    return v_flex().id("md-view").size_full().bg(t.background).text_color(t.foreground)
      .child(head)
      .child(v_flex().id("md-scroll").flex_1().min_h_0().overflow_y_scroll().track_scroll(this.scroll).px(20).py(14).children(parts));
  }

  codeView(file, language, cx) {
    // The load task makes the state; until it has, the text is ready but the editor is not.
    if (this.code === null || this.codeLanguage !== language) return div().p(16).text_color(theme().muted).child("Loading…");
    // Once per click, like the Markdown scroll, so the reader's own selection is not taken back on every render.
    const target = this.key + ":" + (file.line ?? "") + ":" + (file.at ?? "");
    if (file.line !== undefined && this.selectedFor !== target) {
      this.selectedFor = target;
      const at = lineRange(this.text, file.line);
      const code = this.code;
      // The editor refuses changes during render, so the selection waits for the frame to end.
      // Selecting scrolls the line into view. The editor paints the selection band only while it has the keyboard,
      // but the keyboard stays in the terminal the reader clicked from, so until they click here only the line number lights up.
      if (at !== null) cx.timer.after(0, () => {
        if (this.code === code) code.set_selected_range(at);
      });
    }
    return Editor.new(this.code).font_family(settings().font_family).flex_1().min_h(0);
  }

  // A clicked line's block is its own child of the scroll area, because scroll_to_item is the only way to bring a place into view.
  parts(file, t) {
    const whole = () => [TextView.markdown("md-text", this.text).selectable(true)];
    if (file.line === undefined) return whole();
    const split = blocksAround(this.text, file.line);
    const at = lineRange(this.text, file.line);
    if (split === null || at === null) return whole();
    const parts = [];
    if (split.before !== "") parts.push(TextView.markdown("md-before", split.before).selectable(true));
    const index = parts.length;
    parts.push(TextView.markdown("md-block", split.block).selectable(true).highlight_range(at.start - split.start, at.end - split.start, t.selection));
    if (split.after !== "") parts.push(TextView.markdown("md-after", split.after).selectable(true));
    // Once per click: scrolling on every render would pull the view back each time the reader scrolls away.
    const target = this.key + ":" + file.line + ":" + (file.at ?? "");
    if (this.scrolledTo !== target) {
      this.scrolledTo = target;
      this.scroll.scroll_to_item(index);
    }
    return parts;
  }
}
