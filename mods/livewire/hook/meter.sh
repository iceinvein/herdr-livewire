#!/usr/bin/env bash
# Livewire meter (Herdr layout): context use and rate limits per terminal, from Claude Code's status line.
#
# Feed it the status line's JSON on stdin. Inside a Herdr terminal (HC_TERMINAL_ID set, and safe as
# a file name: it becomes one, so an id with a slash or a leading dot is refused) it leaves
# ~/.local/state/herdr-meter/<HC_TERMINAL_ID>.json holding
#   { t, config_dir, context_used_pct, five_hour: { used_pct, resets_at }, seven_day: { used_pct, resets_at } }
# which Livewire reads: a session's limits are visible nowhere else on disk. One jq call parses the
# input, builds the record and compares it with the file already there, printing nothing when only
# the timestamp would change, so an idle session rewrites nothing. A key is left out when its figure
# is absent or not a number; resets_at arrives as epoch seconds and is passed on as such.
# It never writes to stdout, so it cannot change what a status line shows, and a failed write costs
# one stderr line. Outside Herdr it reads its input and does nothing.

# Read stdin whatever happens, so the writer of a pipe into this script never meets a closed pipe.
meter_input=$(cat)

[[ "$HC_TERMINAL_ID" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || exit 0

meter_file="$HOME/.local/state/herdr-meter/$HC_TERMINAL_ID.json"
# jq reads the old file itself: a file of any size, or one that is not JSON,
# then compares unequal and is replaced. One that cannot be read counts as absent.
meter_old=(--arg old "")
[ -f "$meter_file" ] && [ -r "$meter_file" ] && meter_old=(--rawfile old "$meter_file")
meter=$(jq -n -c \
  "${meter_old[@]}" --arg config_dir "$CLAUDE_CONFIG_DIR" --arg input "$meter_input" '
  def figure($key):
    (tostring | try tonumber catch null)
    | if . == null or isnan or isinfinite then {} else {($key): .} end;
  def window($limit):
    ($limit.used_percentage | figure("used_pct")) + ($limit.resets_at | figure("resets_at")) | select(length > 0);
  ($input | try fromjson catch null | if type == "object" then . else {} end) as $in
  | (try $in.rate_limits.five_hour catch null) as $five
  | (try $in.rate_limits.seven_day catch null) as $seven
  | ( {config_dir: $config_dir}
      + ((try $in.context_window.used_percentage catch null) | figure("context_used_pct"))
      + ({five_hour: window($five)} // {})
      + ({seven_day: window($seven)} // {}) ) as $meter
  | ($old | try fromjson catch null) as $prev
  | if ($prev | type) == "object" and ($prev | del(.t)) == $meter then empty
    else {t: (now * 1000 | floor)} + $meter end' 2>/dev/null)
if [ -n "$meter" ]; then
  meter_tmp="$meter_file.tmp.$$"
  # a directory at the file's path would swallow the rename, so it is a failed write.
  { [ ! -d "$meter_file" ] && mkdir -p "${meter_file%/*}" && printf '%s\n' "$meter" > "$meter_tmp" && mv "$meter_tmp" "$meter_file"; } 2>/dev/null ||
    { rm -f "$meter_tmp"; printf 'livewire meter: could not write %s\n' "$meter_file" >&2; }
fi
exit 0
