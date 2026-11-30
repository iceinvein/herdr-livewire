#!/usr/bin/env python3
"""Livewire (Herdr layout): what each Claude Code agent is doing, written where the board reads it.

Claude Code hook, registered for twelve events with "async": true so it never holds Claude up.
On each event it rewrites ~/.local/state/colony/<HC_TERMINAL_ID>.json with the agent's latest act
and target, its counts since the last prompt, its running sub-agents, whether and why it waits on
you, its last test result, its task and its last summary, and appends notable moments (waits,
commits, pushes, failed tests, finished turns) to ~/.local/state/colony/feed.jsonl. SessionEnd
removes the agent's file. Livewire reads that folder.

Outside a Herdr terminal (no HC_TERMINAL_ID in the environment) it reads nothing and writes nothing.
"""
import fcntl, json, os, re, sys, time

term = os.environ.get("HC_TERMINAL_ID")
if not term:
    sys.exit(0)
ev = json.load(sys.stdin)

DIR = os.path.expanduser("~/.local/state/colony")
STATE = os.path.join(DIR, term + ".json")
FEED = os.path.join(DIR, "feed.jsonl")
# The feed is trimmed back to FEED_KEEP once it passes FEED_MAX, so most writes only append.
FEED_MAX, FEED_KEEP = 300, 200

name = ev.get("hook_event_name", "")
tool = ev.get("tool_name") or ""
args = ev.get("tool_input") or {}
cwd = ev.get("cwd") or ""
now = int(time.time() * 1000)
from_subagent = bool(ev.get("agent_id"))

command = str(args.get("command") or "") if tool == "Bash" else ""
# Quoted text and heredoc bodies are data, not commands: "echo 'git push'" pushes nothing.
bare = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\b", " ", command, flags=re.S)
bare = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", "''", bare)
AT = r"(?:^|[;&|(]\s*)(?:\w+=\S+\s+)*"
TEST = re.compile(AT + r"((bun|npm|pnpm|yarn|npx|bunx)\s+(run\s+)?test|vitest|jest|pytest|playwright\s+test|cargo\s+test|go\s+test|rspec|phpunit|mix\s+test|deno\s+test|dotnet\s+test|python3?\s+-m\s+(pytest|unittest)|node\s+--test)\b", re.M)
COMMIT = re.compile(AT + r"git\s+(-C\s+\S+\s+)?commit\b", re.M)
PUSH = re.compile(AT + r"git\s+(-C\s+\S+\s+)?push\b", re.M)
is_test, is_commit, is_push = bool(TEST.search(bare)), bool(COMMIT.search(bare)), bool(PUSH.search(bare))

EDIT = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
READ = {"Read", "NotebookRead"}
SEARCH = {"Grep", "Glob", "LS", "LSP", "ToolSearch"}
WEB = {"WebSearch", "WebFetch"}


def session_name():
    """The name Claude Code gave this session (the one cross-session messages use), or None.

    Claude Code keeps one <config>/sessions/<pid>.json per running session with its sessionId and name;
    it is read on every event so a /rename shows up on the next one."""
    sid = ev.get("session_id")
    if not sid:
        return None
    folder = os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"), "sessions")
    try:
        files = [n for n in os.listdir(folder) if n.endswith(".json")]
    except OSError:
        return None  # a Claude Code without session files: the board falls back to the title
    for n in files:
        try:
            with open(os.path.join(folder, n)) as f:
                d = json.load(f)
        except (OSError, ValueError):
            continue  # another session's file, mid-write or gone: not this session's
        if d.get("sessionId") == sid:
            return d.get("name") or None
    return None


def short(text, n=160):
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[: n - 1] + "…"


def rel(path):
    path = str(path or "")
    if cwd and path.startswith(cwd.rstrip("/") + "/"):
        return path[len(cwd.rstrip("/")) + 1 :]
    parts = [p for p in path.split("/") if p]
    return path if len(parts) <= 2 else "…/" + "/".join(parts[-2:])


def first_line(text):
    for line in str(text or "").splitlines():
        if line.strip():
            return short(line.strip(), 200)
    return ""


def what(t):
    """The scene for a tool call: (act, target), or None to keep the current one."""
    if t in EDIT:
        return "editing", rel(args.get("file_path") or args.get("notebook_path"))
    if t in READ:
        return "reading", rel(args.get("file_path") or args.get("notebook_path"))
    if t in SEARCH:
        return "searching", short(args.get("pattern") or args.get("query") or "", 80)
    if t == "Bash":
        return ("testing" if is_test else "running"), short(command, 80)
    if t in WEB:
        return "web", short(args.get("query") or args.get("url") or "", 80)
    if t == "Agent" or t == "Task":
        return "delegating", short(args.get("description") or "", 80)
    return None


def last_assistant_text(path):
    """The last assistant text in a transcript, for Claude Code versions whose Stop has no message."""
    try:
        with open(path) as f:
            lines = f.readlines()
    except OSError:
        return ""
    for line in reversed(lines):
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("type") != "assistant":
            continue
        content = (entry.get("message") or {}).get("content")
        if isinstance(content, str) and content.strip():
            return content
        for block in reversed(content or []):
            if block.get("type") == "text" and block.get("text", "").strip():
                return block["text"]
    return ""


def post(kind, text=""):
    with open(FEED, "a") as f:
        f.write(json.dumps({"at": now, "term": term, "kind": kind, "text": text}) + "\n")
    with open(FEED) as f:
        lines = f.readlines()
    if len(lines) > FEED_MAX:
        tmp = FEED + ".tmp"
        with open(tmp, "w") as f:
            f.writelines(lines[-FEED_KEEP:])
        os.replace(tmp, FEED)


os.makedirs(DIR, exist_ok=True)
with open(os.path.join(DIR, ".lock"), "w") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    if name == "SessionEnd":
        if os.path.exists(STATE):
            os.remove(STATE)
        sys.exit(0)
    try:
        with open(STATE) as f:
            s = json.load(f)
    except (OSError, ValueError):
        s = {}
    for key, empty in (("edits", 0), ("commands", 0), ("failures", 0), ("files", []), ("subs", 0), ("waiting", None)):
        s.setdefault(key, empty)

    def act(a, target=""):
        if s.get("act") != a or s.get("target") != target:
            s["act"], s["target"], s["actAt"] = a, target, now

    def wait(kind, text):
        s["waiting"] = {"kind": kind, "text": text, "at": now}
        post("waiting", text)

    if name == "SubagentStart":
        s["subs"] += 1
    elif name == "SubagentStop":
        s["subs"] = max(0, s["subs"] - 1)
    elif name == "PermissionRequest":
        # A subagent's request blocks its parent too, so it is the parent's wait.
        target = command or rel(args.get("file_path")) or short(args.get("url") or args.get("query") or "", 80)
        wait("permission", f"Allow {tool}: {short(target, 120)}?" if target else f"Allow {tool}?")
    elif name == "Notification":
        # idle_prompt is Claude's reminder after a finished turn: the turn's "done" already said it.
        if not s["waiting"] and ev.get("notification_type") != "idle_prompt":
            wait("other", short(ev.get("message") or "Waiting for you", 200))
    elif from_subagent:
        pass  # a subagent's own tool calls: its parent's note stays on what the parent is doing
    elif name == "UserPromptSubmit":
        s.update(prompt=first_line(ev.get("prompt")), promptAt=now, edits=0, commands=0, failures=0, files=[], waiting=None)
        act("thinking")
    elif name == "PreToolUse":
        s["waiting"] = None
        if tool == "AskUserQuestion":
            questions = args.get("questions") or [{}]
            wait("question", short(questions[0].get("question") or "A question for you", 200))
        elif tool == "ExitPlanMode":
            wait("plan", "Plan ready for review")
        scene = what(tool)
        if scene:
            act(*scene)
    elif name == "PostToolUse":
        s["waiting"] = None
        if tool in EDIT:
            s["edits"] += 1
            path = rel(args.get("file_path") or args.get("notebook_path"))
            if path and path not in s["files"]:
                s["files"] = (s["files"] + [path])[-50:]
        if tool == "Bash":
            s["commands"] += 1
        if is_test:
            s["tests"] = {"ok": True, "at": now}
        if is_commit:
            s["commitAt"] = now
            post("commit", short(command, 120))
        if is_push:
            s["pushAt"] = now
            post("push", short(command, 120))
    elif name == "PostToolUseFailure":
        s["waiting"] = None
        s["failures"] += 1
        if is_test:
            s["tests"] = {"ok": False, "at": now}
            post("tests_failed", short(command, 120))
    elif name == "PreCompact":
        act("compacting")
    elif name == "SessionStart":
        if ev.get("source") != "compact":
            s.update(subs=0, waiting=None)
            act("done")
    elif name == "Stop":
        text = ev.get("last_assistant_message") or last_assistant_text(ev.get("transcript_path") or "")
        s.update(subs=0, waiting=None, summary=first_line(text), summaryAt=now)
        act("done")
        post("done", s["summary"])

    s["cwd"], s["t"] = cwd, now
    session = session_name()
    if session:
        s["session"] = session
    else:
        s.pop("session", None)
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f)
    os.replace(tmp, STATE)
