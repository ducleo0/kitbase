import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { environmentErrorCodes } from '../../packages/platform/env.js';

// C15-S05 AC5, AC7: the install guide must match the real script, template
// and error codes. A command or variable that is not in the code is a bug of
// the guide.
const dir = new URL('../../infra/selfhost/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, dir), 'utf8');
const guide = read('HUONG-DAN-CAI.md');
const script = read('kitbase');
const template = read('kitbase.env.example');

function section(title: string | RegExp, next: string): string {
  const start =
    typeof title === 'string' ? guide.indexOf(title) : guide.search(title);
  const end = guide.indexOf(next, start + 1);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return guide.slice(start, end);
}

describe('HUONG-DAN-CAI.md matches the install package', () => {
  it('uses only ./kitbase commands the script has', () => {
    const known = new Set(
      [...script.matchAll(/^\s{4}([a-z-]+)\)/gm)].map((m) => m[1]),
    );
    const used = new Set(
      [...guide.matchAll(/\.\/kitbase ([a-z-]+)/g)].map((m) => m[1]),
    );
    expect(used.size).toBeGreaterThan(5);
    for (const command of used) expect(known, command).toContain(command);
  });

  it('explains every variable the installer fills, and only real ones', () => {
    const names = new Set(
      [...template.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]),
    );
    const table = section('Mở file `kitbase.env`', '**Không sửa**');
    const filled = [...table.matchAll(/^\| `([A-Z_]+)`\s*\|/gm)].map(
      (m) => m[1],
    );
    const installer = template
      .slice(0, template.indexOf('`./kitbase init` tự sinh'))
      .match(/^[A-Z][A-Z0-9_]*(?==)/gm);
    expect(filled.sort()).toEqual([...(installer ?? [])].sort());
    for (const name of filled) expect(names, name).toContain(name);
    for (const generated of [
      'POSTGRES_PASSWORD',
      'KITBASE_APP_DB_PASSWORD',
      'KITBASE_SYS_DB_PASSWORD',
      'AUTH_SECRET',
      'INVITATION_TOKEN_SECRET',
    ])
      expect(guide).toContain(`\`${generated}\``);
  });

  it('explains every configuration error code and nothing else', () => {
    const table = section(
      /^\| Mã\s+\| Nghĩa\s+\| Cách sửa/m,
      '### Email không gửi',
    );
    const codes = [...table.matchAll(/^\| `([a-z_0-9]+)`\s*\|/gm)].map(
      (m) => m[1],
    );
    expect(codes.sort()).toEqual([...environmentErrorCodes].sort());
  });

  it('explains the four mail-test results', () => {
    const table = section('Kết quả là một trong bốn mã', '## 8.');
    for (const code of ['sent', 'auth_failed', 'unreachable', 'rejected'])
      expect(table).toContain(`\`${code}\``);
  });

  it('states the minimum server of ADR-022 section 1', () => {
    const table = section('## 1. Máy chủ tối thiểu', '## 2.');
    for (const text of [
      'Ubuntu 24.04 LTS 64-bit',
      'x86_64',
      '2 vCPU, 2 GB RAM, 20 GB SSD',
      '2 vCPU, 4 GB RAM, 40 GB SSD',
      'từ 27 trở lên',
      '80 và 443',
      '587 hoặc 465',
    ])
      expect(table, text).toContain(text);
  });

  it('keeps the covered topics, the real-data warning and the rehearsal form', () => {
    for (const heading of [
      '## 2. Chuẩn bị tên miền',
      '## 5. Điền cấu hình',
      '## 6. Khởi chạy',
      '## 7. Gửi thử email',
      '## 8. Đăng nhập lần đầu',
      '## Khi gặp lỗi',
      '### Thiếu hoặc sai cấu hình',
      '### Email không gửi được',
      '### Tên miền chưa trỏ đúng',
      '### Cổng mạng bị chặn',
      '## Phụ lục: biên bản diễn tập cài',
    ])
      expect(guide, heading).toContain(heading);
    expect(guide).toContain('không nhập dữ liệu thật');
    expect(guide).toContain('Đỉnh RAM đo được');
  });

  it('copies both backup files on Windows and keeps SSH loss out of the interrupted cases', () => {
    expect(guide).not.toContain('backups/kitbase-*"');
    expect(guide).toContain('New-Item -ItemType Directory -Force');
    expect(guide).not.toContain('(mất SSH, Ctrl+C)');
  });

  it('ships in the install package', () => {
    expect(read('build-release.sh')).toContain('HUONG-DAN-CAI.md');
  });
});
