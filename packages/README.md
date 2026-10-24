# Thư viện · vùng của `dev` (trừ `ui/tokens/` của `ux`)

Theo ADR-001 và ADR-005:

| Thư mục | Nội dung |
|---|---|
| `platform/` | Lõi: tenancy, command, query, events, registry, identity. Không biết gì về "đơn hàng" |
| `sdk/` | Kiểu và hàm `define*` cho người viết module và kit |
| `agent/` | Agent và cổng LLM (thư viện); `apps/api` gắn vào |
| `modules/<id>/` | Mỗi module một package `@kitbase/mod-<id>`, `exports` chỉ gồm `manifest`, `contract`, `admin`, `storefront`; module khác chỉ import `contract`. MVP: customers, catalog, pricing, orders, shipping, payments, notifications, storefront |
| `kits/retail/` | `@kitbase/kit-retail`: chỉ dữ liệu cấu hình (module, cấu hình, luật mẫu, section, dữ liệu mẫu) |
| `connectors/<id>/` | ghn, vietqr, zns |
| `ui/` | Component React dùng chung admin và website; `tokens/` do `ux` sở hữu |
| `config/` | tsconfig, eslint, prettier dùng chung |

Chuẩn manifest: `docs/architecture/module-manifest.md`.
