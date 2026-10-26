#!/usr/bin/env python3
"""Read-only PR evidence. No automatic QA verdict or GitHub mutations."""
import argparse
import json
import subprocess
import sys


def gh(*args):
    result = subprocess.run(['gh', *args], capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError('gh ' + ' '.join(args[:3]) + ': ' + result.stderr.strip())
    return json.loads(result.stdout)


def snapshot(ref):
    pr = gh('pr', 'view', ref, '--json',
            'number,url,title,state,isDraft,headRefName,headRefOid,baseRefName,files')
    sha = pr['headRefOid']
    result = {'pr': pr, 'ci': [], 'limitations': [], 'qa_verdict': 'NOT_EVALUATED'}
    try:
        runs = gh('run', 'list', '--branch', pr['headRefName'], '--event',
                  'pull_request', '--limit', '100', '--json',
                  'databaseId,headSha,status,conclusion,url,workflowName,event,createdAt')
        if len(runs) == 100:
            result['limitations'].append('Danh sách CI có thể bị giới hạn ở 100 run.')
        for run in runs:
            if run['headSha'] != sha:
                continue
            detail = gh('run', 'view', str(run['databaseId']), '--json', 'jobs')
            run['jobs'] = [
                {key: job.get(key) for key in ('name', 'status', 'conclusion', 'url')}
                | {'steps': [{key: step.get(key) for key in ('name', 'status', 'conclusion')}
                             for step in job.get('steps', [])]}
                for job in detail['jobs']
            ]
            result['ci'].append(run)
        if not result['ci']:
            result['limitations'].append('Không tìm thấy CI pull_request đúng SHA; cần kiểm tra trực tiếp hoặc chạy local.')
        current = gh('pr', 'view', ref, '--json', 'headRefOid')['headRefOid']
        if current != sha:
            result['limitations'].append('PR đổi SHA khi lấy dữ liệu; lấy snapshot mới trước nghiệm thu.')
    except RuntimeError as error:
        result['limitations'].append(str(error))
    result['limitations'].append('Không suy ra đủ phạm vi từ CI xanh. Kiểm workflow, job/step bỏ qua, run mới nhất và tiêu chí độc lập; file list có thể bị giới hạn bởi GitHub.')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['pr'])
    parser.add_argument('ref', help='Số PR, URL hoặc nhánh')
    args = parser.parse_args()
    try:
        print(json.dumps(snapshot(args.ref), ensure_ascii=False, indent=2))
    except (RuntimeError, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
