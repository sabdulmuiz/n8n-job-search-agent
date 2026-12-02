#!/bin/bash
# Holds the Mac awake while a run of the agent is in progress, and lets it sleep again within 90 seconds of the end.
# launchd starts this every 60 seconds (install_run_awake.sh). It reads n8n's database read-only: an execution of the
# workflow with no end time, started in the last 3 hours, is a run in progress. Then it holds the Mac for 90 seconds
# (caffeinate -i -s: no idle sleep, and no system sleep on power); the next check renews it. It never starts or stops a run.
#   run_awake.sh <workflow id> [database]
WF="${1:?workflow id}"
DB="${2:-$HOME/.n8n/database.sqlite}"
[ -r "$DB" ] || exit 0
RUNNING=$(/usr/bin/sqlite3 -readonly "file:$DB?mode=ro" \
  "select count(*) from execution_entity where workflowId='$WF' and stoppedAt is null and status in ('new','running','waiting') and startedAt > datetime('now','-3 hours');" 2>/dev/null || echo 0)
if [ "${RUNNING:-0}" -gt 0 ]; then exec /usr/bin/caffeinate -i -s -t 90; fi
