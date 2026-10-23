# Hạ tầng · vùng của `dev`

Giai đoạn 0–1: `docker-compose.yml` cho môi trường dev gồm Postgres 18 và Mailpit (bắt email đăng nhập khi dev). Không có Redis: hàng đợi chạy trên Postgres (ADR-001, ADR-004).

Sau này: IaC cho staging và production, chốt nơi đặt máy chủ ở ADR-008.
