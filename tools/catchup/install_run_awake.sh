#!/bin/bash
# Installs a LaunchAgent that runs run_awake.sh every 60 seconds: the Mac stays awake while a run of the agent is in
# progress (however long it takes) and is released within 90 seconds of the end. No sudo. Remove with --remove.
#   install_run_awake.sh <workflow id>      or      install_run_awake.sh --remove
set -euo pipefail
LABEL="com.jobsearchagent.runawake"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "removed $LABEL"; exit 0
fi
WF="${1:?workflow id}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# 27 Nov 2026: launchd may not run a script inside ~/Desktop (macOS privacy protection: exit 126), so the script is copied
# to ~/.job-search-agent (like the catch-up job) and run with /bin/bash from there. Run this again after changing run_awake.sh.
DEST="$HOME/.job-search-agent"
mkdir -p "$DEST"; chmod 700 "$DEST"
cp "$HERE/run_awake.sh" "$DEST/run_awake.sh"; chmod 700 "$DEST/run_awake.sh"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DEST/run_awake.sh</string><string>$WF</string></array>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/job-search-agent-runawake.log</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: $PLIST (checks every minute for a run in progress)"
