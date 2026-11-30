// Copied from herd-core/load.js by herd-core/sync.mjs. Edit it there and run the script again.
// Every read and keypress the herd needs from Herdr, on this computer or another machine. Only "herdr" is imported, so node can test it with a stand-in.
import { home, readTextFile, exec, hc, agents } from "herdr";

// Prints each hook state file as "S<tab>term<tab>json", on any machine.
const READ_STATES = [
  'd="$HOME/.local/state/colony"; [ -d "$d" ] && cd "$d" || exit 0',
  'for f in *.json; do [ -f "$f" ] || continue; printf "S\\t%s\\t" "$(basename "$f" .json)"; tr -d "\\n" < "$f"; echo; done',
  'exit 0',
].join("\n");

// The name goes into a file path, here and in a remote shell, so only plain names pass.
const TERM_NAME = /^[A-Za-z0-9_-]+$/;

export const stateDir = () => home() + "/.local/state/colony";

export async function readLocalStates(terms) {
  const texts = await Promise.all(terms.map((term) => readTextFile(stateDir() + "/" + term + ".json")));
  const states = {};
  terms.forEach((term, i) => { if (texts[i] !== null) states[term] = JSON.parse(texts[i]); });
  return states;
}

export async function readRemoteDump(machine) {
  const out = await exec("sh", ["-c", READ_STATES], { on: machine, timeout: 5000 }).catch((e) => {
    console.error("herd: could not read the states on " + machine, e);
    return null;
  });
  if (out === null) return null;
  if (out.code !== 0) {
    console.error("herd: reading the states on " + machine + " exited " + out.code + ": " + out.stderr);
    return null;
  }
  return out.stdout;
}

export async function readScreen(address) {
  const out = await hc(["read", address, "--lines", "40"]).catch((e) => {
    console.error("herd: could not read the screen of " + address, e);
    return null;
  });
  if (out === null) return null;
  if (out.code !== 0) {
    console.error("herd: reading the screen of " + address + " exited " + out.code + ": " + out.stderr);
    return null;
  }
  return out.stdout;
}

// herd.js's recordOf is passed in because this file imports only "herdr". Null is a terminal herdr-core could not show.
export async function readRecord(address, recordOf) {
  const out = await hc(["get", address, "--json"]).catch((e) => {
    console.error("herd: could not read the record of " + address, e);
    return null;
  });
  if (out === null) return null;
  if (out.code !== 0) {
    console.error("herd: reading the record of " + address + " exited " + out.code + ": " + out.stderr);
    return null;
  }
  try {
    return recordOf(JSON.parse(out.stdout));
  } catch (e) {
    console.error("herd: the record of " + address + " is not JSON", e);
    return null;
  }
}

export async function readState(machine, term) {
  if (!TERM_NAME.test(term)) return null;
  if (machine === null) {
    const text = await readTextFile(stateDir() + "/" + term + ".json");
    return text === null ? null : JSON.parse(text);
  }
  const out = await exec("sh", ["-c", 'cat "$HOME/.local/state/colony/$0.json" 2>/dev/null', term], { on: machine, timeout: 5000 }).catch(() => null);
  return out && out.stdout.trim() !== "" ? JSON.parse(out.stdout) : null;
}

// Enter takes Claude Code's highlighted "Yes" and Esc says no, so a key is pressed only while the agent
// still waits on the very permission prompt the person saw; a later prompt or a question would take it otherwise.
// The hook file can outlive a prompt refused in the terminal itself, so Herdr's live status must also say blocked.
// A remote read can take seconds, in which the person may answer and a new prompt appear: the agent's seq,
// noted before the read and checked again right before the key, catches that change.
// The hook files a question or a plan as a permission too, so the caller's canAnswer rule must also accept the wait;
// without a rule nothing is pressed.
// Anything that cannot be confirmed (a broken file, a refused key) presses nothing.
export async function answer(address, machine, term, yes, shownAt, canAnswer) {
  if (typeof shownAt !== "number") return false;
  const before = agents().find((a) => a.address === address);
  if (!before) return false;
  const state = await readState(machine, term).catch((e) => {
    console.error("herd: could not read the state of " + address + " before answering", e);
    return null;
  });
  if (state?.waiting?.kind !== "permission" || state.waiting.at !== shownAt) return false;
  if (typeof canAnswer !== "function" || !canAnswer(state.waiting)) return false;
  const live = agents().find((a) => a.address === address);
  if (live?.status !== "blocked" || live.seq !== before.seq) return false;
  const out = await hc(["keys", address, yes ? "enter" : "esc"]).catch((e) => {
    console.error("herd: the key for " + address + " could not be sent", e);
    return null;
  });
  if (out === null) return false;
  if (out.code !== 0) {
    console.error("herd: the key for " + address + " exited " + out.code + ": " + out.stderr);
    return false;
  }
  return true;
}

// A digit chooses an option the moment it lands, so it is sent only to the very prompt the card showed.
// A card with no turn or no menu cannot be matched to any prompt, so it sends nothing.
// Herdr's record must say blocked on the card's turn: a later turn is a prompt the person never saw,
// and an agent that is no longer blocked would take the digit as text in its input box.
// The digit must be one the menu gives a key, so a row that opens a text box or changes a setting is never chosen.
// The screen is read again and must hold the same menu with the same mark: the record can lag behind what the terminal shows.
// Reading a screen takes time, in which the person may answer and a new prompt appear, so the record is checked again right before the key.
// Only the digit is sent, never enter or esc. A record or a screen that cannot be read, or a refused key, is a failure, not a change:
// the prompt may still be there, so the card must not claim it moved on.
export async function sendOption(address, digit, shown, deps) {
  if (typeof shown.turn !== "number" || shown.menu == null) return "changed";
  const waitsOnShown = (record) => record != null && record.state === "blocked" && typeof record.turn === "number" && record.turn === shown.turn;
  // undefined marks a record that could not be read, apart from null, which is Herdr having no record.
  const readRecord = async () => {
    try {
      return await deps.record(address);
    } catch (e) {
      console.error("herd: could not read the record of " + address, e);
      return undefined;
    }
  };
  const record = await readRecord();
  if (record === undefined) return "failed";
  if (!waitsOnShown(record)) return "changed";
  if (!deps.keyedOptions(record.kind, shown.menu).includes(digit)) return "changed";
  const screen = await readScreen(address);
  if (screen === null) return "failed";
  if (!deps.sameMenu(deps.readMenu(screen), shown.menu)) return "changed";
  const latest = await readRecord();
  if (latest === undefined) return "failed";
  if (!waitsOnShown(latest)) return "changed";
  const out = await hc(["keys", address, String(digit)]).catch((e) => {
    console.error("herd: the digit for " + address + " could not be sent", e);
    return null;
  });
  if (out === null) return "failed";
  if (out.code !== 0) {
    console.error("herd: the digit for " + address + " exited " + out.code + ": " + out.stderr);
    return "failed";
  }
  return "sent";
}
