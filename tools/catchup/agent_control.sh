#!/bin/bash
# Run or pause the job search agent (macOS). The Run Job Agent and Pause Job Agent shortcuts call this.
#   agent_control.sh run                 start a live run now (and set the agent On if it was paused)
#   agent_control.sh pause [YYYY-MM-DD]  pause the daily runs until that date, or until you press Run
# It calls the workflow's webhook with the private token (~/.job-search-agent/token) in the X-Agent-Token
# header, shows the answer as a notification and prints it. Installed by install_catchup.sh.
DIR="$HOME/.job-search-agent"
URL="${JOB_AGENT_URL:-http://localhost:5678/webhook/job-agent-run}"
say() { osascript -e "display notification \"${1//\"/\\\"}\" with title \"Job agent\"" >/dev/null 2>&1; echo "$1"; }
[ -r "$DIR/token" ] || { say "No token on this Mac: run tools/catchup/install_catchup.sh."; exit 0; }
TOKEN=$(cat "$DIR/token")
case "${1:-}" in
  run)   ARGS=(--data-urlencode "kind=button") ;;
  pause) ARGS=(--data-urlencode "kind=pause" --data-urlencode "until=${2:-}") ;;
  *)     echo "usage: agent_control.sh run | pause [YYYY-MM-DD]"; exit 2 ;;
esac
CODE=$(printf 'header = "X-Agent-Token: %s"\n' "$TOKEN" | curl -s -m 30 -G "$URL" --config - "${ARGS[@]}" -o "$DIR/.last_reply" -w '%{http_code}')
if [ $? -ne 0 ] || [ "$CODE" = "000" ]; then say "n8n not reachable (is the Mac on and n8n running?)"; exit 0; fi
TEXT=$(sed -e 's/<[^>]*>//g' "$DIR/.last_reply" | tr -s ' \n' ' ' | sed -e 's/^ *//' -e 's/ *$//')
rm -f "$DIR/.last_reply"
case "$CODE" in
  404) say "The agent is not published in n8n, so it cannot be started or paused." ;;
  *)   case "$TEXT" in
         "Started a live run"*) say "Started. Results appear in your workbook in about 10 minutes." ;;
         *"already going"*)     say "Already running. Results appear in your workbook when it finishes." ;;
         "")                    say "n8n answered with an error ($CODE)." ;;
         *)                     say "$TEXT" ;;
       esac ;;
esac
exit 0
