#!/usr/bin/env bash
# End-to-end test in a real n8n (needs Node 24+ and n8n installed; see test/README.md).
# Usage: N8N_BIN=/path/to/n8n/bin/n8n test/run_e2e.sh live|dry
set -euo pipefail
MODE="${1:-live}"
cd "$(dirname "$0")/.."
node src/build.mjs >/dev/null
node test/check_run_guard.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_links_hunter.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_markets.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_scoring.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_drafts.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_tracks.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_sponsor.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_board_seen.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_score_v18.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_careers.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_pay.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_refresh_notes.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_mark_sent.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_sources.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_shared_formulas.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_c2.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_v24.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_budget.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_c3.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_picks.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1121.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1127.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1127pm2.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1128.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1129.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1202.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_fix_1203.mjs | grep -E '^FAIL|PASSED|FAILED'
python3 test/check_cv_symbols.py | grep -E '^FAIL|^SKIP|PASSED|FAILED'
python3 test/check_ats.py | grep -E '^FAIL|^SKIP|PASSED|FAILED'
node test/check_inbox.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_outlook_drafts.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_summary.mjs | grep -E '^FAIL|PASSED|FAILED'
node test/check_v34.mjs | grep -E '^FAIL|PASSED|FAILED'
node tools/check_workbook.mjs --file sample-data/job_search_tracker_template.xlsx | grep -E '^FAIL|PASSED|FAILED'
node test/make_test_workflow.mjs "$MODE" >/dev/null
export N8N_USER_FOLDER="${N8N_USER_FOLDER:-$PWD/test/build/n8nhome}" N8N_DIAGNOSTICS_ENABLED=false
# own task-runner port, so the test can run while a normal n8n (port 5679) is up
export N8N_RUNNERS_BROKER_PORT="${N8N_RUNNERS_BROKER_PORT:-5689}"
node "$N8N_BIN" import:workflow --input="test/build/test_$MODE.json" >/dev/null 2>&1
node "$N8N_BIN" execute --id="jsatest$MODE" --rawOutput > "test/build/run_$MODE.json" 2> "test/build/run_$MODE.err"
node test/check_e2e.mjs "test/build/run_$MODE.json" "$MODE"
