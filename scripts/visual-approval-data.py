"""Prepare the data-only approval artifact without copying image diagnostics."""

import json
import os
import sys
from pathlib import Path

MAX_DATA = 128 * 1024
FIELDS = ('id', 'kind', 'digest', 'percent')


def approval_data(report):
    """Keep every approval-relevant difference, excluding rendering diagnostics."""
    return {**{key: report[key] for key in ('pr', 'base', 'head', 'merge', 'total')},
            'changes': [{key: change[key] for key in FIELDS} for change in report['changes']]}


def prepare(source, destination, identity):
    report = json.loads(source.read_text())
    report.update(identity)
    payload = json.dumps(approval_data(report), separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    if len(payload) > MAX_DATA:
        raise ValueError(f'Oversized approval JSON: {len(payload)} bytes (limit {MAX_DATA})')
    # Keep the full diagnostics in the downloadable HTML/image review artifact.
    source.write_text(json.dumps(report), encoding='utf-8')
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(payload)
    print(f'Approval data: {len(report["changes"])} differences, {len(payload)} bytes')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]), Path(sys.argv[2]), dict(
        pr=int(os.environ['PR_NUMBER']), base=os.environ['BASE_SHA'],
        head=os.environ['HEAD_SHA'], merge=os.environ['MERGE_SHA']))
