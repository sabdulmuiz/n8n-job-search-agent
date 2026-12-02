#!/bin/bash
# Keeps the "Refresh notes" link running (tools/refresh_notes_server.mjs, score-v33): http://localhost:5681/refresh-notes?date=YYYY-MM-DD
# It listens on 127.0.0.1 only. launchd starts it at login and restarts it if it stops.
# Usage: install_refresh_notes.sh    Remove: install_refresh_notes.sh --remove
set -euo pipefail
LABEL="com.jobsearchagent.refreshnotes"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "removed $LABEL"; exit 0
fi
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NODE="$(command -v node)"
LOG="$HOME/Library/Logs/job-agent-refresh-notes.log"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$REPO/tools/refresh_notes_server.mjs</string></array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: $PLIST (http://localhost:5681/refresh-notes?date=YYYY-MM-DD; log $LOG)"
