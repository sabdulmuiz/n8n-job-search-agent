#!/usr/bin/env python3
"""Makes the two macOS Shortcuts for the agent, signed so you can add them with a double-click:

    python3 tools/catchup/make_shortcuts.py OUTPUT_FOLDER

  Run Job Agent.shortcut    runs ~/.job-search-agent/agent_control.sh run
  Pause Job Agent.shortcut  asks "Pause until?" (a date, or until you press Run), then runs
                            ~/.job-search-agent/agent_control.sh pause [YYYY-MM-DD]
The shortcuts hold no token: the script reads ~/.job-search-agent/token (install_catchup.sh puts it there).
Shortcuts needs Settings > Advanced > Allow Running Scripts. Needs macOS 12 or later (the shortcuts command).
"""
import plistlib
import subprocess
import sys
import uuid
from pathlib import Path

SCRIPT = '"$HOME/.job-search-agent/agent_control.sh"'


def uid():
    return str(uuid.uuid4()).upper()


def shell(script, var=None):
    """Run Shell Script; var = (uuid, output name) inserted where the script has \\ufffc."""
    p = {'Shell': '/bin/zsh', 'UUID': uid(), 'Script': script}
    if var:
        at = script.index('\ufffc')
        p['Script'] = {'Value': {'string': script, 'attachmentsByRange': {f'{{{at}, 1}}': {'OutputUUID': var[0], 'Type': 'ActionOutput', 'OutputName': var[1]}}},
                       'WFSerializationType': 'WFTextTokenString'}
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.runshellscript', 'WFWorkflowActionParameters': p}


def shortcut(actions, color, glyph):
    return {'WFWorkflowClientVersion': '2607.0.2', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
            'WFWorkflowIcon': {'WFWorkflowIconStartColor': color, 'WFWorkflowIconGlyphNumber': glyph},
            'WFWorkflowImportQuestions': [], 'WFWorkflowInputContentItemClasses': [], 'WFWorkflowTypes': ['MenuBar'],
            'WFWorkflowOutputContentItemClasses': [], 'WFWorkflowHasShortcutInputVariables': False, 'WFWorkflowActions': actions}


def run_job_agent():
    return shortcut([shell(f'{SCRIPT} run')], 4292093695, 59511)


def pause_job_agent():
    g, ask, fmt = uid(), uid(), uid()
    menu = lambda mode, **kw: {'WFWorkflowActionIdentifier': 'is.workflow.actions.choosefrommenu',
                               'WFWorkflowActionParameters': {'GroupingIdentifier': g, 'WFControlFlowMode': mode, **kw}}
    items = ['Pick a date', 'Until I press Run']
    return shortcut([
        menu(0, WFMenuPrompt='Pause until? (pick a date, or pause until you press Run)', WFMenuItems=items),
        menu(1, WFMenuItemTitle=items[0]),
        {'WFWorkflowActionIdentifier': 'is.workflow.actions.ask',
         'WFWorkflowActionParameters': {'UUID': ask, 'WFAskActionPrompt': 'Pause until?', 'WFInputType': 'Date'}},
        {'WFWorkflowActionIdentifier': 'is.workflow.actions.format.date',
         'WFWorkflowActionParameters': {'UUID': fmt, 'WFDateFormatStyle': 'Custom', 'WFDateFormat': 'yyyy-MM-dd',
                                        'WFDate': {'Value': {'string': '\ufffc', 'attachmentsByRange': {'{0, 1}': {'OutputUUID': ask, 'Type': 'ActionOutput', 'OutputName': 'Provided Input'}}},
                                                   'WFSerializationType': 'WFTextTokenString'}}},
        shell(f'{SCRIPT} pause \ufffc', (fmt, 'Formatted Date')),
        menu(1, WFMenuItemTitle=items[1]),
        shell(f'{SCRIPT} pause'),
        menu(2),
    ], 4251333119, 59446)


def main(out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, wf in (('Run Job Agent', run_job_agent()), ('Pause Job Agent', pause_job_agent())):
        raw = out / f'{name}.unsigned.shortcut'
        signed = out / f'{name}.shortcut'
        with open(raw, 'wb') as f:
            plistlib.dump(wf, f, fmt=plistlib.FMT_BINARY)
        subprocess.run(['shortcuts', 'sign', '--mode', 'anyone', '--input', str(raw), '--output', str(signed)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        raw.unlink()
        print('wrote', signed)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
