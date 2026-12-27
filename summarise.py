"""Turns a Touchstone report.json into latest.json, latest.md and a line for history.csv."""
import csv
import json
import os
import sys
from datetime import datetime, timezone

report = json.load(open(sys.argv[1]))
out = sys.argv[2]
run = report['run']
css, touchstone, label = (os.environ.get(k, '') for k in ('CSS_REF', 'TOUCHSTONE_REF', 'LABEL'))
finished = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%MZ')


def outcome(test):
    return str(test['outcome']).split(':')[-1]


counts = {k: run[k] for k in ('tests', 'passed', 'failed', 'cantTell', 'inapplicable', 'mustFailures', 'conformant')}
problems = [{'id': t['id'], 'level': t['level'], 'outcome': outcome(t), 'reason': t['reason'], 'detail': t['detail']}
            for t in report['tests'] if outcome(t) in ('failed', 'cantTell')]
by_outcome = {}
for t in report['tests']:
    by_outcome.setdefault(outcome(t), []).append(t['id'])

with open(os.path.join(out, 'latest.json'), 'w') as f:
    json.dump({'finished': finished, 'css': css, 'touchstone': touchstone, 'label': label, 'counts': counts,
               'problems': problems, 'tests': by_outcome}, f, indent=1)

with open(os.path.join(out, 'row.csv'), 'w', newline='') as f:
    csv.writer(f, lineterminator='\n').writerow(
        [finished, css[:9], touchstone[:9], *(counts[k] for k in ('tests', 'passed', 'failed', 'cantTell',
                                                                  'inapplicable', 'mustFailures')), label])

with open(os.path.join(out, 'latest.md'), 'w') as f:
    f.write(f'# LWS conformance: {counts["passed"]} of {counts["tests"]} passed\n\n')
    f.write(f'{label}. Server `{css[:9]}`, Touchstone `{touchstone[:9]}`, {finished}.\n\n')
    f.write(f'- Passed: {counts["passed"]}\n- Failed: {counts["failed"]}\n- Could not tell: {counts["cantTell"]}\n'
            f'- Does not apply: {counts["inapplicable"]}\n- MUST tests not met: {counts["mustFailures"]}\n\n')
    if problems:
        f.write('| Level | Test | Outcome |\n|---|---|---|\n')
        for p in sorted(problems, key=lambda p: (['MUST', 'SHOULD', 'MAY'].index(p['level']), p['id'])):
            f.write(f'| {p["level"]} | `{p["id"]}` | {p["outcome"]} |\n')
