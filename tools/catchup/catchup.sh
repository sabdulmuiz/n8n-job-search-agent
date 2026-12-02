#!/bin/bash
# Catch-up for the daily run (macOS). launchd starts this at 07:50, again when the Mac wakes if it was asleep
# then, and at login. It asks n8n for a run through the agent's webhook (kind=catchup; the token goes in the
# X-Agent-Token header). The workflow's run guard starts a live run only if the agent is On (Dashboard control
# table), no live run happened today and none is going, so it never runs twice.
# Installed by tools/catchup/install_catchup.sh into ~/.job-search-agent/.
DIR="$HOME/.job-search-agent"
LOG="$HOME/Library/Logs/job-search-agent-catchup.log"
URL="${JOB_AGENT_URL:-http://localhost:5678/webhook/job-agent-run}"
NOT_BEFORE="${JOB_AGENT_NOT_BEFORE:-0750}"     # HHMM: before this the daily schedule has not had its turn
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

TODAY=$(date +%Y-%m-%d)
[ "$(cat "$DIR/last_day" 2>/dev/null)" = "$TODAY" ] && exit 0          # already handled today
[ "$((10#$(date +%H%M)))" -lt "$((10#$NOT_BEFORE))" ] && exit 0         # too early: the 07:43 run comes first
[ -r "$DIR/token" ] || { log "no token file; run tools/catchup/install_catchup.sh"; exit 0; }
TOKEN=$(cat "$DIR/token")

# 2 Dec 2026 (A3): on battery after a dark wake (the Mac is half asleep: no network, timers paused), do not start.
# Check every 3 minutes until a full wake or the charger is connected; give up at 12:00 with a log line.
# pmset is only read here; its settings and keep-awake are left alone.
on_batt() { /usr/bin/pmset -g batt 2>/dev/null | grep -q "Battery Power"; }
dark_wake() { /usr/bin/pmset -g log 2>/dev/null | grep -E "[[:space:]](DarkWake|Wake)[[:space:]]+(DarkWake from|Wake from)" | tail -1 | grep -q "DarkWake from"; }
GIVE_UP="${JOB_AGENT_GIVE_UP:-1200}"
while on_batt && dark_wake; do
  if [ "$((10#$(date +%H%M)))" -ge "$((10#$GIVE_UP))" ]; then log "not started: Mac never fully woke (on battery after a dark wake until 12:00)"; echo "$TODAY" > "$DIR/last_day"; exit 0; fi
  sleep 180
done
POWER=mains; on_batt && POWER=battery

/usr/bin/caffeinate -i -s -t 2700 &   # hold the Mac awake (on power, also in a dark wake) while it waits and the run goes

# after a wake, wait for the network and n8n (up to 10 minutes)
for i in $(seq 1 20); do
  curl -s -m 5 -o /dev/null http://localhost:5678/healthz && curl -s -m 8 -o /dev/null https://graph.microsoft.com && break
  sleep 30
done

PAGE=$(printf 'header = "X-Agent-Token: %s"\n' "$TOKEN" | curl -s -m 60 -G "$URL" --config - --data-urlencode "kind=catchup" --data-urlencode "power=$POWER")
case "$PAGE" in
  *"Started a live run"*)   log "catch-up run started"; echo "$TODAY" > "$DIR/last_day" ;;
  *"already happened today"*) log "daily run already done today"; echo "$TODAY" > "$DIR/last_day" ;;
  *"already going"*)        log "a run is going; nothing to do"; echo "$TODAY" > "$DIR/last_day" ;;
  *"is paused"*)            log "the agent is paused; nothing to do"; echo "$TODAY" > "$DIR/last_day" ;;
  *)                        log "not started: $(echo "$PAGE" | sed -e 's/<[^>]*>//g' | tr -s ' \n' ' ' | cut -c1-200)" ;;
esac
exit 0
