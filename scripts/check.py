#!/usr/bin/env python3
"""Run explicit checks, keep full logs outside the repo, emit compact JSON."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ('lint', 'typecheck', 'test', 'e2e')


def plan(scope, only=None):
    if scope == 'repo':
        if only:
            raise ValueError('--only chỉ dùng với product')
        return [('hooks', ['bash', '.claude/hooks/test-hooks.sh']),
                ('workflow-tools', [sys.executable, '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_*.py'])]
    package = ROOT / 'package.json'
    if not package.exists():
        raise ValueError('Thiếu package.json; chưa thể kiểm sản phẩm. Không thay bằng scope repo để báo PASS sản phẩm.')
    scripts = json.loads(package.read_text()).get('scripts', {})
    selected = only or PRODUCT
    missing = [name for name in selected if not scripts.get(name)]
    if missing:
        raise ValueError('Thiếu script bắt buộc: ' + ', '.join(missing))
    return [(name, ['pnpm', 'run', name]) for name in selected]


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def execute(scope, commands):
    sha = git('rev-parse', 'HEAD')
    dirty = bool(git('status', '--porcelain'))
    logdir = Path(tempfile.mkdtemp(prefix='kitbase-check-'))
    results = []
    for name, command in commands:
        path = logdir / (name + '.log')
        with path.open('w') as log:
            try:
                code = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT).returncode
            except OSError as error:
                log.write(str(error))
                code = 127
        results.append({'check': name, 'exit_code': code, 'log': str(path)})
    changed = sha != git('rev-parse', 'HEAD') or bool(git('status', '--porcelain'))
    report = {'scope': scope, 'head_sha': sha, 'worktree_dirty': dirty,
              'valid_clean_sha_evidence': not dirty and not changed,
              'results': results, 'qa_verdict': 'NOT_EVALUATED'}
    (logdir / 'summary.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scope', choices=['repo', 'product'])
    parser.add_argument('--only', nargs='+', choices=PRODUCT)
    args = parser.parse_args()
    try:
        report = execute(args.scope, plan(args.scope, args.only))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return int(any(item['exit_code'] != 0 for item in report['results']))
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
