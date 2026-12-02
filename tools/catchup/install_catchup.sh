#!/bin/bash
# Installs the catch-up job for the daily run (macOS, no sudo):
#  - ~/.job-search-agent/catchup.sh, agent_control.sh (used by the Run and Pause shortcuts) and a private
#    token (~/.job-search-agent/token, readable only by you). --new-token replaces the token.
#  - ~/Library/LaunchAgents/com.jobsearchagent.catchup.plist: 07:50 daily (run on wake if the Mac was asleep), and at login
# Today counts as handled, so the first catch-up can happen tomorrow. Remove with: install_catchup.sh --remove
set -euo pipefail
DIR="$HOME/.job-search-agent"
PLIST="$HOME/Library/LaunchAgents/com.jobsearchagent.catchup.plist"
LABEL="com.jobsearchagent.catchup"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" "$DIR/catchup.sh" "$DIR/agent_control.sh" "$DIR/last_day"
  echo "removed the catch-up job (the token is kept in $DIR/token)"; exit 0
fi
mkdir -p "$DIR"; chmod 700 "$DIR"
cp "$(dirname "$0")/catchup.sh" "$DIR/catchup.sh"; chmod 700 "$DIR/catchup.sh"
cp "$(dirname "$0")/agent_control.sh" "$DIR/agent_control.sh"; chmod 700 "$DIR/agent_control.sh"
if [ "${1:-}" = "--new-token" ]; then rm -f "$DIR/token"; echo "new token: rebuild and re-import the workflow so n8n knows it"; fi
if [ ! -s "$DIR/token" ]; then (umask 077; openssl rand -hex 24 > "$DIR/token"); fi
chmod 600 "$DIR/token"
date +%Y-%m-%d > "$DIR/last_day"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/catchup.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>50</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/job-search-agent-catchup.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/job-search-agent-catchup.log</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: $PLIST (07:50 daily, on wake if missed, and at login)"
