#!/bin/bash
# Keeps a Mac awake from 07:30 to 14:00 (no sudo), so the 07:43 run, the 07:50 catch-up and the 09:00, 10:11 and 11:15 Claude Code tasks (with the 13:30 pack fallback) can finish.
# Pair it with a scheduled wake, which needs sudo and which you run yourself:
#   sudo pmset repeat wakeorpoweron MTWRFSU 07:30:00
# If the Mac was asleep at 07:30, launchd starts this when it wakes. After 3.5 hours, normal sleep settings apply.
# A scheduled wake can be a "dark wake" (screen off), which -i alone does not hold: the Mac slept again after
# 30 seconds on 6 Nov 2026. -u turns it into a full wake (lid open), and -s holds the Mac awake on power.
# Keep the lid open and the charger in; with the lid closed a MacBook cannot fully wake without a display.
# Remove with: install_keepawake.sh --remove
set -euo pipefail
LABEL="com.jobsearchagent.keepawake"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "removed $LABEL"; exit 0
fi
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>/usr/bin/caffeinate -u -t 120 &amp; exec /usr/bin/caffeinate -i -s -t 23400</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>30</integer></dict>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: $PLIST (awake 07:30-14:00, or for 6.5 hours after a later wake)"
