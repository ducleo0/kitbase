# Gói cài tự host (C15-S02, ADR-022)

File trong thư mục này là nguồn của gói cài giao cho khách. Hướng dẫn cài cho người cài là `HUONG-DAN-CAI.md` (C15-S05).

| File                                                                                  | Vào gói cài         | Vai trò                                                                                                                        |
| ------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `Dockerfile`, `Dockerfile.dockerignore`, `image-entrypoint.sh`, `tsconfig.image.json` | Không (thành image) | Image `kitbase:<phiên bản>`, lệnh `migrate` (`bootstrap`, `--database`), `api`, `workers`, `check-config`, `jobs`, `mail-test` |
| `compose.yaml`                                                                        | Có                  | Sáu dịch vụ: `postgres`, `migrate`, `api`, `workers`, `backup`, `caddy`; chỉ `caddy` mở cổng 80/443                            |
| `Caddyfile`                                                                           | Có                  | HTTPS Let's Encrypt theo `KITBASE_DOMAIN`                                                                                      |
| `kitbase.env.example`                                                                 | Có                  | Mẫu cấu hình; `./kitbase init` sinh bí mật                                                                                     |
| `HUONG-DAN-CAI.md`                                                                    | Có                  | Hướng dẫn cài tiếng Việt, mục "Khi gặp lỗi", mẫu biên bản diễn tập (C15-S05)                                                   |
| `kitbase`                                                                             | Có                  | `init`, `check`, `up`, `down`, `status`, `logs`, `jobs`, `mail-test`, `backup`, `backup verify`, `restore`, `restore --drill`  |
| `kitbase-backup.sh`                                                                   | Có                  | Script của dịch vụ `backup` (ADR-023 §6): `pg_dump -Fc` bằng role `kitbase_backup`, kiểm bản sao lưu                           |
| `kitbase-restore.sh`                                                                  | Có                  | Bước database của `./kitbase restore` (ADR-023 §7), chạy một lần trong image Postgres bằng quyền migration                     |
| `release.json`                                                                        | Có (sinh lúc build) | Phiên bản, build, ngày, `minUpgradeFrom`, digest image (ADR-023 §1)                                                            |
| `compose.ci.yaml`, `smoke.sh`                                                         | Không               | Chạy thử trong CI và trên máy: Caddy `tls internal`, Mailpit, cổng loopback riêng                                              |
| `build-release.sh`                                                                    | Không               | Tạo `kitbase-<v>-image-amd64.tar.gz`, `kitbase-<v>-install.tar.gz`, `SHA256SUMS`                                               |

## Chạy thử trên máy dev

Cần Docker đang chạy và `pnpm install`. Không đụng stack dev (`infra/docker-compose.yml`): dự án compose `kitbase-smoke-*`, cổng `127.0.0.1:18080/18443/15439/18025`, volume xoá khi xong.

```sh
infra/selfhost/smoke.sh                 # build image rồi chạy toàn bộ
SMOKE_SKIP_BUILD=1 infra/selfhost/smoke.sh   # dùng lại image kitbase:0.0.0-smoke
SMOKE_KEEP=1 infra/selfhost/smoke.sh    # giữ container và thư mục cài để xem
```

## Tạo gói cho máy chủ thật

Bản phát hành chỉ build từ tag `v<phiên bản>` trên cây sạch. Gói thử từ nhánh: `KITBASE_ALLOW_UNTAGGED=1`, không giao cho khách.

```sh
KITBASE_ALLOW_UNTAGGED=1 infra/selfhost/build-release.sh 0.5.0-rc1 /tmp/kitbase-release
```

## Ghi chú cho người phát triển

Trên macOS không có `flock`, script dùng thư mục khoá (`mkdir`) và lấy lại khoá ngay khi tiến trình giữ khoá đã chết; hành vi "đợi một phút" chỉ có trên máy chủ Linux. Chỉ ảnh hưởng máy dev.
