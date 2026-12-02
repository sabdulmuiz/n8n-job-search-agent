#!/bin/bash
# Installs the evening backlog run (2 Dec 2026, Part G; macOS, no sudo): ~/.job-search-agent/backlog_run.sh and
# ~/Library/LaunchAgents/com.jobsearchagent.backlog.plist, 20:13 daily. It uses the catch-up job's token (install_catchup.sh first).
# It removes itself when its 7 days end or the backlog is cleared. Remove by hand with: install_backlog_run.sh --remove
set -euo pipefail
DIR="$HOME/.job-search-agent"
LABEL="com.jobsearchagent.backlog"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" "$DIR/backlog_run.sh" "$DIR/backlog_last_day"; echo "removed the evening backlog job"; exit 0
fi
[ -s "$DIR/token" ] || { echo "no token: run tools/catchup/install_catchup.sh first"; exit 1; }
cp "$(dirname "$0")/backlog_run.sh" "$DIR/backlog_run.sh"; chmod 700 "$DIR/backlog_run.sh"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/backlog_run.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>20</integer><key>Minute</key><integer>13</integer></dict>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/job-search-agent-backlog.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/job-search-agent-backlog.log</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: $PLIST (20:13 daily until it removes itself)"
