#!/bin/bash
# Evening backlog run (2 Dec 2026, Part G; macOS). launchd starts this at 20:13 daily for 7 days. It asks n8n for a backlog run
# through the agent's webhook (kind=backlog; the token goes in the X-Agent-Token header). The run guard decides: it researches
# Target Companies only (never researched first, then the oldest overdue), with no alert mail, Apify, JSearch or LinkedIn search,
# and never twice a day, while a run is going or while the agent is paused. When the guard says the backlog run is over (its 7 days
# ended, or the backlog is cleared), this job removes itself. Installed by tools/catchup/install_backlog_run.sh.
DIR="$HOME/.job-search-agent"
LOG="$HOME/Library/Logs/job-search-agent-backlog.log"
URL="${JOB_AGENT_URL:-http://localhost:5678/webhook/job-agent-run}"
LABEL="com.jobsearchagent.backlog"
UNTIL="${JOB_AGENT_BACKLOG_UNTIL:-2026-12-09}"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }
remove_self() { log "removing the evening backlog job: $1"; rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"; launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; exit 0; }

TODAY=$(date +%Y-%m-%d)
[[ "$TODAY" > "$UNTIL" ]] && remove_self "its 7 days ended ($UNTIL)"
[ "$(cat "$DIR/backlog_last_day" 2>/dev/null)" = "$TODAY" ] && exit 0
HM=$((10#$(date +%H%M)))
[ "$HM" -lt 2000 ] && exit 0                                    # launchd may start it at login or on wake: evenings only
[ -r "$DIR/token" ] || { log "no token file"; exit 0; }
on_batt() { /usr/bin/pmset -g batt 2>/dev/null | grep -q "Battery Power"; }
dark_wake() { /usr/bin/pmset -g log 2>/dev/null | grep -E "[[:space:]](DarkWake|Wake)[[:space:]]+(DarkWake from|Wake from)" | tail -1 | grep -q "DarkWake from"; }
if on_batt && dark_wake; then log "not started: on battery after a dark wake"; exit 0; fi
POWER=mains; on_batt && POWER=battery
/usr/bin/caffeinate -i -s -t 3600 &
for i in $(seq 1 10); do curl -s -m 5 -o /dev/null http://localhost:5678/healthz && break; sleep 30; done
PAGE=$(printf 'header = "X-Agent-Token: %s"\n' "$(cat "$DIR/token")" | curl -s -m 60 -G "$URL" --config - --data-urlencode "kind=backlog" --data-urlencode "power=$POWER")
case "$PAGE" in
  *"Started a live run"*)        log "backlog run started"; echo "$TODAY" > "$DIR/backlog_last_day" ;;
  *"backlog run is over"*)       remove_self "the guard says the backlog run is over ($(echo "$PAGE" | sed -e 's/<[^>]*>//g' | tr -s ' \n' ' ' | cut -c1-160))" ;;
  *"already happened today"*|*"already going"*|*"is paused"*) log "not started: $(echo "$PAGE" | sed -e 's/<[^>]*>//g' | tr -s ' \n' ' ' | cut -c1-160)"; echo "$TODAY" > "$DIR/backlog_last_day" ;;
  *)                             log "not started: $(echo "$PAGE" | sed -e 's/<[^>]*>//g' | tr -s ' \n' ' ' | cut -c1-200)" ;;
esac
exit 0
