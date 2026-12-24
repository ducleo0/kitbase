# ADR-006 · Xác thực, phiên đăng nhập và mời nhân viên

Trạng thái: đã duyệt (23/10/2026); §3, §4 sửa một phần bởi ADR-014
Ngày: 2026-10-23
Liên quan: ADR-001 (Hono, Postgres), ADR-002 (lệnh), ADR-003 (thành viên, vai trò, role `kitbase_sys`) · `prd-mvp.md` Q3, §5 (E01), §6 bước 1, §7 · `roadmap.md` E01

> **Ghi chú tự host (23/12/2026, #168).** Mỗi bản cài tự gửi email bằng máy chủ SMTP của khách (ADR-022 §5, đã duyệt), không có "dịch vụ email của Kitbase" hay tên miền, project Google Cloud chung như mục Hệ quả viết. Danh sách cho phép (§3) do người quản trị bản cài giữ, không phải "đội Kitbase"; ADR-022 §6 luôn bật ở production. Khôi phục bản sao lưu thu hồi mọi phiên và mã đăng nhập chưa dùng (ADR-023 §7). Đăng nhập Google dời sau M3 (`roadmap.md`), vì mỗi bản cài phải tự đăng ký ứng dụng Google. Các quyết định khác giữ nguyên.

## Bối cảnh

- **Q3 (đã duyệt):** chủ shop đăng nhập bằng **email (liên kết đăng nhập) hoặc Google** cho pilot. SĐT + OTP xem lại sau pilot.
- **E01:**
  - đăng ký, đăng nhập, đăng xuất;
  - tạo workspace;
  - mời thành viên với 2 vai trò Chủ shop / Nhân viên.
- **PRD §6 bước 1:** vào được workspace trong ≤ 3 phút. **PRD §9:** mọi bước làm được trên trình duyệt điện thoại.
- **PRD §7:** agent **không được** mời thành viên hay đổi vai trò.
- **Quy mô:** pilot khoảng 10 shop × 1–4 người ≈ 20–40 tài khoản. Sau đó hàng nghìn shop.
- **Dữ liệu cá nhân:** email, tên, ảnh đại diện, IP và trình duyệt của chủ shop và nhân viên cũng là dữ liệu cá nhân, dù ít nhạy cảm hơn dữ liệu khách mua hàng. Nơi lưu nên giống phần còn lại của hệ thống (ADR-001: chờ luật sư).
- **Ngân sách nhỏ.**

## Các phương án

### A. Ai lo phần đăng nhập

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A1. Better Auth 1.x, tự host trong `api`** | TypeScript. Gắn vào Hono bằng một route vì cùng chuẩn Web Request (tài liệu Better Auth có hướng dẫn cho Hono). Chạy trên Kysely + `pg`, cùng stack ADR-001, đặt được vào schema `auth` riêng. Có sẵn plugin liên kết đăng nhập (mặc định hết hạn 5 phút, dùng một lần, có giới hạn tần suất, lưu token dạng băm được) và đăng nhập Google. Dữ liệu nằm trong Postgres của ta. Không tốn phí theo người dùng | Thư viện còn trẻ (1.0 ra 11/2024, hiện 1.7.x), nhịp ra bản nhanh: ghim minor, đọc changelog khi nâng. Ta tự chịu trách nhiệm cấu hình an toàn | Trung bình: bảng `auth.*` thuộc thư viện; đổi sang cách khác cần chuyển dữ liệu tài khoản (email là khoá, nên chuyển được) |
| A2. Dịch vụ đăng nhập thuê ngoài (Clerk, Auth0, Firebase Auth…) | Ít code nhất; có giao diện sẵn; bảo mật do họ lo | Email và tên của chủ shop nằm ở nhà cung cấp nước ngoài: thêm một chỗ chuyển dữ liệu ra nước ngoài phải khai. Tính tiền theo người dùng hoạt động khi lớn. ID người dùng của họ thành khoá ngoại khắp nơi (khoá chặt). Phải đồng bộ người dùng qua webhook. Email tiếng Việt và luồng mời phụ thuộc tính năng của họ | Cao |
| A3. Tự viết (liên kết đăng nhập + Google OIDC bằng thư viện nhỏ, bảng phiên của ta) | Kiểm soát tối đa | Khoảng vài trăm dòng code nhạy cảm bảo mật do agent viết (token, băm, hết hạn, giới hạn tần suất, CSRF, liên kết tài khoản). Dễ sai ở chỗ khó thấy | Thấp |

### B. Phiên đăng nhập

| Phương án | Ưu | Nhược |
|---|---|---|
| **B1. Phiên lưu trong Postgres, cookie mang token mờ** (HttpOnly, Secure, SameSite=Lax) | Thu hồi được ngay (đăng xuất, xoá thành viên); đơn giản | Mỗi request tra phiên một lần (rẻ ở quy mô này) |
| B2. JWT không trạng thái | Không tra DB | Khó thu hồi; dễ cấu hình sai; không cần ở quy mô này |

### C. Nội dung email đăng nhập

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Chỉ có liên kết | Một bước bấm | Trên điện thoại, app email thường mở liên kết trong trình duyệt nhúng hoặc trình duyệt khác. Phiên rơi vào trình duyệt đó, không phải nơi chủ shop đang đứng. Xin liên kết trên máy tính mà mở email trên điện thoại cũng hỏng |
| **C2. Liên kết + mã 6 số trong cùng email** | Gõ mã vào đúng tab đang mở, trên bất kỳ thiết bị nào | Thêm một plugin (mã OTP qua email); UX thêm một ô nhập |

## Quyết định

**Nói gọn:**

- **Đăng nhập do chính Kitbase lo**, bằng một thư viện mã nguồn mở (Better Auth) chạy trong máy chủ của ta. Không thuê dịch vụ ngoài. Không tốn phí theo người dùng, và email của chủ shop, nhân viên nằm cùng chỗ với dữ liệu còn lại.
- **Hai cách đăng nhập:**
  - nhập email → nhận email có **liên kết và mã 6 số** (bấm liên kết hoặc gõ mã đều được);
  - hoặc bấm "Đăng nhập bằng Google".

  Cùng một email thì là cùng một tài khoản. Không có mật khẩu.
- **Đăng nhập một lần dùng được 30 ngày trên thiết bị đó**, tự gia hạn khi còn dùng. Đăng xuất hoặc bị xoá khỏi shop thì mất quyền ngay.
- **Mời nhân viên:**
  - Chủ shop nhập email nhân viên và chọn vai trò.
  - Nhân viên nhận email mời, bấm, đăng nhập bằng đúng email đó, là vào shop.
  - Lời mời hết hạn sau 7 ngày, huỷ được.
  - **Agent không mời được ai.**
- Gửi email cần một **tên miền** và một **dịch vụ gửi email**, chọn cùng nơi đặt máy chủ (ADR-008).

Chọn **A1 + B1 + C2** (C2 chờ PM/UX xác nhận, xem câu hỏi).

### 1. Gắn Better Auth

- Mount tại `/api/auth/*` trong `apps/api` (Hono), **cùng origin với admin** (`app.<tên miền>`). Không cần CORS; cookie là host-only.
- **Database:**
  - schema `auth` (bảng người dùng, phiên, tài khoản liên kết, xác minh);
  - truy cập bằng pool `kitbase_sys` (ADR-003);
  - SQL tạo bảng sinh bằng CLI của Better Auth, **commit thành migration** (chạy bằng `kitbase_owner` lúc deploy), không để thư viện tự tạo bảng lúc chạy.
- **Bảng `auth.*` là bảng toàn cục** (không có `workspace_id`), nằm trong `global-tables.ts`. Không phải dữ liệu nghiệp vụ, nên không đi qua Lớp lệnh.
- **Cấu hình chính** (tên tuỳ chọn cần kiểm khi dựng):

```ts
// apps/api/src/auth.ts — phác thảo
export const auth = betterAuth({
  database: sysKyselyDialect,                  // pool kitbase_sys; schema 'auth'
  emailAndPassword: { enabled: false },        // không mật khẩu
  socialProviders: { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } },
  plugins: [
    magicLink({ expiresIn: 15 * 60, storeToken: 'hashed', sendMagicLink: enqueueAuthEmail }),
    emailOTP({ /* mã 6 số, cùng email với liên kết; cần kiểm tên plugin và tuỳ chọn */ }),
  ],
  session: { expiresIn: 30 * 24 * 3600, updateAge: 24 * 3600 },   // 30 ngày, gia hạn khi dùng
  trustedOrigins: [env.APP_ORIGIN],
});
```

- **Liên kết hết hạn sau 15 phút** (thư viện mặc định 5 phút). Lý do: chủ shop trên điện thoại cần thời gian chuyển qua lại app email. Dùng một lần; token lưu dạng băm.
- **Google:** chỉ xin `openid email profile`. Tài khoản Google có email đã xác minh thì gộp với tài khoản email cùng địa chỉ (cấu hình liên kết tài khoản, cần kiểm).
- **Email đăng nhập** gửi qua hàng đợi (ADR-004, việc `auth.send_email`). Thử lại nếu dịch vụ email lỗi. Khi dev dùng Mailpit (`infra/docker-compose.yml`). Chữ trong email lấy từ `copy/vi.md`.

### 2. Phiên và bảo vệ request

- **Cookie phiên:** HttpOnly, Secure, SameSite=Lax, host-only trên `app.<tên miền>`. **Website shop chạy ở tên miền riêng** (ADR-001, câu hỏi 4), nên không bao giờ nhận cookie admin.
- **Mọi request `/api/w/:workspaceId/*`:**
  1. Lấy phiên (`auth.api.getSession`).
  2. Kiểm thành viên (`identity.member`).
  3. `withWorkspace` (ADR-003 §4).

  Kiểm thành viên mỗi request, không cache. Bị xoá khỏi shop là mất quyền ở request kế tiếp.
- **Chống CSRF:**
  - SameSite=Lax;
  - request thay đổi dữ liệu bắt buộc `Content-Type: application/json`;
  - kiểm header `Origin` khớp `APP_ORIGIN`;
  - Better Auth tự kiểm origin cho route của nó (cần kiểm).
- **Giới hạn tần suất:**
  - route đăng nhập dùng giới hạn có sẵn của Better Auth (mặc định 5 lần/phút cho liên kết đăng nhập);
  - thêm giới hạn theo email: 5 email/giờ.

  Pilot có một tiến trình `api` nên lưu trong bộ nhớ là đủ. Khi có > 1 tiến trình thì chuyển sang lưu ở Postgres.
- **Đăng xuất** xoá phiên hiện tại. Có "đăng xuất mọi thiết bị" (xoá mọi phiên của tài khoản).
- **Log đăng nhập** chỉ ghi ID tài khoản và kết quả, **không ghi email** (luật 6). Thất bại với email lạ thì ghi bản băm của email.

### 3. Đăng ký và tạo workspace

- **Lần đầu đăng nhập bằng một email chưa có** → tạo tài khoản.
  - **Pilot chỉ cho email nằm trong danh sách cho phép** (bảng `identity.signup_allowlist` do đội Kitbase quản), để kiểm soát chi phí LLM (M10) và tránh lạm dụng.
  - Người được mời làm Nhân viên luôn đăng ký được bằng email của lời mời.
- **Tài khoản chưa thuộc shop nào** → màn "Tạo shop" → lệnh `identity.create_workspace({ name })`:
  - người gọi thành Chủ shop;
  - tạo tên miền con mặc định cho website.

  Lệnh này được nền tảng chạy với `app.workspace_id` = ID workspace mới cấp, để RLS cho phép ghi.
- **Một tài khoản thuộc nhiều shop:** dữ liệu cho phép (N31). Pilot không có màn chọn shop; nếu có nhiều thì vào shop gần nhất.

### 4. Mời Nhân viên

| Bước | Lệnh / việc | Ghi chú |
|---|---|---|
| Chủ shop mời | `identity.invite_member({ email, role })` | Chỉ Chủ shop; `agent: 'forbidden'`. Từ chối nếu email đã là thành viên đang hoạt động. Ghi `identity.invitation`: email chuẩn hoá (chữ thường, bỏ khoảng trắng), vai trò, `token_hash`, hạn **7 ngày**, trạng thái, người mời. Phát `identity.member_invited` |
| Gửi email mời | Subscriber `identity.send_invitation_email` (ngoài transaction) | Liên kết `/invite/<token>`. Token 32 byte ngẫu nhiên, chỉ lưu bản băm |
| Nhân viên mở liên kết | Chưa đăng nhập → đăng nhập bằng liên kết/mã hoặc Google | Email phải **trùng** email được mời. Khác thì báo "Lời mời này gửi cho địa chỉ khác" |
| Nhận lời mời | `identity.accept_invitation({ token })` | Actor là tài khoản vừa đăng nhập. Tạo `identity.member` (`active`), lời mời chuyển `accepted`. Phát `identity.member_joined` |
| Huỷ, gửi lại | `identity.revoke_invitation`, `identity.resend_invitation` | Chỉ Chủ shop |
| Xoá thành viên, đổi vai trò | `identity.remove_member`, `identity.change_member_role` | Chỉ Chủ shop, `agent: 'forbidden'`. Không xoá hoặc hạ được Chủ shop cuối cùng (ADR-003 §6). Thành viên bị xoá không còn thuộc shop nào thì phiên của họ bị thu hồi |

Mọi bước ghi nhật ký như mọi lệnh khác (ADR-002). Chủ shop thấy ai mời ai, lúc nào.

### 5. Dữ liệu cá nhân và nơi lưu

- Mọi dữ liệu đăng nhập (email, tên, ảnh Google, IP, trình duyệt trong phiên) nằm trong Postgres của Kitbase, cùng vùng với phần còn lại. **Không có thêm bên xử lý dữ liệu nào cho tài khoản**, ngoài:
  - Google: chỉ khi người dùng chọn đăng nhập bằng Google;
  - dịch vụ gửi email: nhận địa chỉ email để gửi.
- Phiên hết hạn bị dọn hằng ngày. Xoá tài khoản theo yêu cầu thuộc E16.

## Hệ quả

**Với bạn (product owner):**

- Không tốn phí theo số người dùng. Chi phí là gửi email (pilot < 1.000 email/tháng, rất nhỏ; giá cụ thể chọn ở ADR-008).
- Bạn cần chuẩn bị trước GĐ1:
  - **tên miền** (gửi email đăng nhập và làm địa chỉ admin);
  - **một project Google Cloud** để có nút "Đăng nhập bằng Google" (màn đồng ý OAuth mang tên Kitbase);
  - **một tài khoản dịch vụ gửi email** với bản ghi DNS (SPF, DKIM, DMARC) để email không vào thư rác.

  Tech Lead và Dev sẽ ghi hướng dẫn từng bước.
- Nhân viên **phải có email** (hoặc tài khoản Google). Shop có nhân viên chỉ dùng Zalo, không có email, sẽ vướng. Đây là rủi ro của Q3, xem lại sau pilot (có thể thêm SĐT + OTP; Better Auth có plugin cho SĐT, cần kiểm).

**Với đội:**

- Dễ: không tự viết phần nhạy cảm (token, băm, OAuth); cùng database, cùng sao lưu; luồng mời đi qua Lớp lệnh nên có nhật ký và quyền sẵn.
- Khó hơn: phải theo dõi bản vá bảo mật của Better Auth (ghim minor, đọc changelog, nâng trong vòng 1 tuần khi có bản vá bảo mật); tự cấu hình đúng cookie, origin, giới hạn tần suất; tự lo email.
- Việc phải làm (E01):
  - Gắn Better Auth.
  - Migration `auth.*`, `identity.workspace`, `identity.member`, `identity.invitation`, `identity.signup_allowlist`.
  - Các lệnh `identity.*`.
  - Việc gửi email.
  - Màn đăng nhập, tạo shop, mời, nhận lời mời (UX thiết kế).
  - Test:
    - liên kết hết hạn hoặc dùng lại;
    - mã sai quá số lần;
    - email lời mời không khớp;
    - Nhân viên gọi lệnh mời bị từ chối;
    - agent không có công cụ mời;
    - thành viên bị xoá mất quyền ngay;
    - Chủ shop cuối cùng không bị xoá.

## Cần kiểm khi dựng

- Tên plugin và tuỳ chọn ở bản Better Auth 1.x đang dùng:
  - mã OTP qua email (`emailOTP`?);
  - `storeToken: 'hashed'`;
  - đặt schema `auth`;
  - thời hạn phiên (`expiresIn`, `updateAge`);
  - liên kết tài khoản Google ↔ email;
  - chặn đăng ký ngoài danh sách cho phép (hook trước khi tạo người dùng);
  - lưu giới hạn tần suất ở database.
- Better Auth chạy được với role chỉ có DML trên schema `auth` (không DDL lúc chạy).
- Trình duyệt nhúng của Gmail, Zalo, Facebook trên iOS và Android: liên kết mở ở đâu, cookie có giữ không. Đây là căn cứ cho C2.
- Google OAuth với scope cơ bản: cần xác minh thương hiệu ở mức nào trước khi người ngoài dùng được.

## Câu hỏi cho PM

1. **Email đăng nhập có cả liên kết và mã 6 số** (C2)?
   - *Đề xuất:* có. Chủ shop dùng điện thoại là chính (G8), app email thường mở liên kết sai trình duyệt. UX thiết kế màn nhập mã.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
2. **Pilot chỉ cho đăng ký theo danh sách email** do đội Kitbase thêm?
   - *Đề xuất:* có, để giữ M10 và tránh tài khoản rác. Bỏ khi mở bán.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
3. **Phiên 30 ngày** trên mỗi thiết bị?
   - *Đề xuất:* đồng ý. Điện thoại cá nhân của chủ shop; đăng xuất mọi thiết bị khi mất máy.
   - **Đã duyệt 23/10/2026:** theo đề xuất.

## Khi nào xem lại

- **Q3 mở lại** (shop pilot thấy email khó, hoặc nhân viên không có email): thêm SĐT + OTP qua SMS hoặc Zalo. Viết ADR riêng vì có chi phí tin nhắn và nhà cung cấp mới.
- **Better Auth có lỗ hổng nghiêm trọng không vá kịp, hoặc ngừng phát triển:** chuyển sang tự viết (A3) dựa trên bảng `auth.*` đã có. Email là khoá, nên không mất tài khoản.
- **Cần SSO cho doanh nghiệp, hoặc > 10.000 tài khoản hoạt động/tháng:** đánh giá lại dịch vụ thuê ngoài (A2) theo chi phí và yêu cầu pháp lý lúc đó.
