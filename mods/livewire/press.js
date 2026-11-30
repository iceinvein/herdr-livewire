// The one way an answer leaves the wall: every rule that can stop a key is checked here, before the sender is called.
import { holdKey, pressable } from "./scene.js";

export async function press(state, call, digit, now, send) {
  if (call === null || call.remote) return "ignored";
  if (digit === null || !call.keys.includes(digit)) return "ignored";
  if (typeof call.turn !== "number") return "ignored";
  const key = holdKey(call);
  if (!pressable(state.held, key, now)) {
    // A key held down or repeating from the call before would otherwise fire the moment this hold ran out.
    if (state.held !== null && state.held.key === key) state.held.at = now;
    return "ignored";
  }
  if (state.inFlight || state.sentKey === key) return "ignored";
  // Marked before the await: the sender keeps no memory, so only this stops a second press sending a second digit.
  state.inFlight = true;
  let result;
  try {
    result = await send(call.address, digit, { turn: call.turn, menu: call.menu });
  } catch (e) {
    console.error("livewire: answering " + call.address + " failed", e);
    result = "failed";
  }
  state.inFlight = false;
  if (result === "sent") {
    state.sentKey = key;
    state.note = null;
  } else {
    // Kept against the address and turn, not the menu: after "changed" the head publishes the menu as it now is,
    // and the note has to be read beside it.
    state.note = { reason: result, address: call.address, turn: call.turn };
  }
  return result;
}

// "Sent" belongs to the call as it was published when the answer left. Once the head publishes no call or another one,
// a prompt that reads the same is a new prompt and must be answerable.
export function forgetSent(state, front) {
  if (state.sentKey !== null && (front === null || holdKey(front) !== state.sentKey)) state.sentKey = null;
}

// The note says why an answer to one call was refused, so it lasts while that call is in front and no longer.
export function forgetNote(state, front) {
  const note = state.note;
  if (note !== null && (front === null || front.address !== note.address || front.turn !== note.turn)) state.note = null;
}
