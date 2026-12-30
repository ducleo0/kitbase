# Hướng dẫn cài Kitbase lên máy chủ của bạn

Dành cho người biết dùng máy chủ Linux ở mức cơ bản (đăng nhập SSH, gõ lệnh, sửa file văn bản). Làm theo thứ tự, cài xong trong khoảng một giờ.

> **Cảnh báo dữ liệu thật.** Bản cài này đã có **sao lưu** (bằng tay và tự động mỗi ngày, mục "Sao lưu"), **khôi phục** (mục "Khôi phục") và **cập nhật phiên bản** (mục "Cập nhật phiên bản"). Sao lưu theo lịch tự bật khi `./kitbase up`; kiểm bằng `./kitbase status`. Chép bản sao lưu ra khỏi máy chủ là việc người cài tự làm, xem mục ["Chép bản sao lưu ra khỏi máy chủ"](#chép-bản-sao-lưu-ra-khỏi-máy-chủ). **Khi bản cài chưa bật sao lưu theo lịch và chưa chép được bản sao lưu ra khỏi máy chủ thì không nhập dữ liệu thật của khách hàng hay doanh nghiệp.** Máy chủ hỏng hoặc xoá nhầm ổ đĩa thì dữ liệu có thể mất nếu chưa chép bản sao lưu ra ngoài.

## Mục lục

1. [Máy chủ tối thiểu](#1-máy-chủ-tối-thiểu)
2. [Chuẩn bị tên miền](#2-chuẩn-bị-tên-miền)
3. [Chuẩn bị máy chủ](#3-chuẩn-bị-máy-chủ)
4. [Tải gói và kiểm tra](#4-tải-gói-và-kiểm-tra)
5. [Điền cấu hình](#5-điền-cấu-hình)
6. [Khởi chạy](#6-khởi-chạy)
7. [Gửi thử email](#7-gửi-thử-email)
8. [Đăng nhập lần đầu, tạo doanh nghiệp, mời thành viên, cài bộ Khởi đầu](#8-đăng-nhập-lần-đầu)
9. [Lệnh dùng hằng ngày](#9-lệnh-dùng-hằng-ngày)
10. [Việc định kỳ và biên bản bàn giao](#9b-việc-định-kỳ-và-biên-bản-bàn-giao)
11. [Khi gặp lỗi](#khi-gặp-lỗi)
12. [Sao lưu](#sao-lưu)
13. [Chép bản sao lưu ra khỏi máy chủ](#chép-bản-sao-lưu-ra-khỏi-máy-chủ)
14. [Khôi phục](#khôi-phục)
15. [Cập nhật phiên bản](#cập-nhật-phiên-bản)
16. [Quay về bản trước khi nâng cấp](#quay-về-bản-trước-khi-nâng-cấp)
17. [Dọn bản cũ](#dọn-bản-cũ)
18. [Tình trạng và gói dấu vết lỗi](#tình-trạng-và-gói-dấu-vết-lỗi)
19. [Phụ lục: biên bản diễn tập vận hành](#phụ-lục-biên-bản-diễn-tập-vận-hành)

## 1. Máy chủ tối thiểu

| Mục          | Yêu cầu                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hệ điều hành | **Ubuntu 24.04 LTS 64-bit**. Đây là bản duy nhất được kiểm và hỗ trợ. Linux khác có Docker như dưới có thể chạy nhưng không được hỗ trợ                                                                 |
| CPU          | x86_64 (amd64). Máy ARM chưa hỗ trợ                                                                                                                                                                     |
| Tối thiểu    | 2 vCPU, 2 GB RAM, 20 GB SSD                                                                                                                                                                             |
| Khuyến nghị  | 2 vCPU, 4 GB RAM, 40 GB SSD                                                                                                                                                                             |
| Phần mềm     | Docker Engine từ 27 trở lên kèm Docker Compose v2, `openssl`, `curl`; tài khoản có quyền `sudo`                                                                                                         |
| Mạng         | Có **địa chỉ IP công khai**. Cổng **80 và 443 mở chiều vào** từ Internet. Chiều ra mở cổng **443** (xin chứng chỉ HTTPS, tải Docker Hub) và **cổng SMTP** của nhà cung cấp email của bạn (587 hoặc 465) |

Không hỗ trợ: Windows, máy không có Docker, dùng Postgres có sẵn của bạn (Kitbase tự dựng database riêng), máy chỉ có IP nội bộ không nhận kết nối từ Internet.

## 2. Chuẩn bị tên miền

Bắt buộc có một tên miền (hoặc tên miền con) công khai, ví dụ `app.tiemlan.vn`. Chưa có thì mua một tên miền (khoảng vài trăm nghìn đồng một năm) hoặc dùng tên miền con của tên miền bạn đã có.

1. Vào trang quản lý tên miền, thêm **bản ghi A**: tên `app` (hoặc tên bạn chọn), giá trị là **địa chỉ IP công khai** của máy chủ.
2. **Chỉ khai bản ghi A (IPv4). Đừng khai bản ghi AAAA (IPv6)** nếu bạn chưa bật IPv6 cho Docker (xem mục "Khi gặp lỗi", lỗi "nhiều người cùng bị báo thử lại sau").
3. Chờ vài phút tới vài giờ cho bản ghi có hiệu lực. Kiểm tra từ máy khác:

   ```sh
   dig +short app.tiemlan.vn
   ```

   Kết quả phải đúng IP của máy chủ. Chưa đúng thì chưa cài tiếp, vì Kitbase không xin được chứng chỉ HTTPS.

Cũng nên mở cổng 80 và 443 ở bảng điều khiển của nhà cung cấp máy chủ (tường lửa đám mây) nếu có.

## 3. Chuẩn bị máy chủ

Đăng nhập SSH vào máy chủ.

**Cài Docker Engine và Compose v2** theo trang chính thức cho Ubuntu: <https://docs.docker.com/engine/install/ubuntu/> (cách "apt repository"). Rồi cài thêm công cụ cần dùng và cho tài khoản của bạn quyền dùng Docker:

```sh
sudo apt-get install -y openssl curl
sudo usermod -aG docker "$USER"
```

Đăng xuất SSH rồi đăng nhập lại (để quyền nhóm `docker` có hiệu lực), kiểm tra:

```sh
docker --version
docker compose version
docker info > /dev/null && echo "Docker chạy tốt"
```

`docker --version` phải từ 27 trở lên.

Nếu máy chủ bật tường lửa `ufw`:

```sh
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

Máy chủ có thể tự khởi động lại; Docker tự chạy lại cùng máy, Kitbase tự chạy lại theo (không cần làm gì thêm).

## 4. Tải gói và kiểm tra

Đội Kitbase giao cho bạn ba file của một bản phát hành (thay `<v>` bằng số phiên bản, ví dụ `0.5.0`):

- `kitbase-<v>-image-amd64.tar.gz`: chương trình Kitbase.
- `kitbase-<v>-install.tar.gz`: file cài đặt và hướng dẫn này.
- `SHA256SUMS`: mã kiểm để biết file tải về không bị hỏng hay bị sửa.

Đặt cả ba vào cùng một thư mục trên máy chủ (ví dụ `~/kitbase-tai-ve`), rồi:

```sh
cd ~/kitbase-tai-ve
sha256sum -c SHA256SUMS
```

Mỗi file phải ghi `OK`. Có file `FAILED` thì tải lại file đó, đừng cài tiếp.

Giải nén vào thư mục cài `/opt/kitbase` và đặt file chương trình cạnh đó:

```sh
sudo mkdir -p /opt/kitbase
sudo chown "$USER" /opt/kitbase
tar -xzf kitbase-<v>-install.tar.gz --strip-components=1 -C /opt/kitbase
cp kitbase-<v>-image-amd64.tar.gz /opt/kitbase/
cd /opt/kitbase
ls
```

Phải thấy: `Caddyfile`, `HUONG-DAN-CAI.md`, `compose.yaml`, `kitbase`, `kitbase.env.example`, `release.json` và file image. Mọi lệnh `./kitbase ...` dưới đây chạy trong thư mục `/opt/kitbase`.

## 5. Điền cấu hình

Tạo file cấu hình. Lệnh này tự sinh các mật khẩu và khoá bí mật (database, đăng nhập, lời mời):

```sh
./kitbase init
```

Mở file `kitbase.env` bằng trình soạn thảo (ví dụ `nano kitbase.env`) và điền **mười ba** mục sau. Mỗi dòng dạng `TÊN=giá trị`, **không có khoảng trắng quanh dấu `=`**.

| Mục                          | Ý nghĩa bằng lời thường                                                                                                                                                                                                                       | Ví dụ                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `KITBASE_DOMAIN`             | Tên miền bạn đã trỏ về máy chủ ở bước 2. Không có `https://`, không phải địa chỉ IP                                                                                                                                                           | `app.tiemlan.vn`         |
| `KITBASE_ADMIN_EMAIL`        | Email của người quản trị bản cài, thường là chủ doanh nghiệp. Đây là **email duy nhất đăng ký được mà không cần lời mời**; người khác vào bằng lời mời                                                                                        | `lan@tiemlan.vn`         |
| `SMTP_HOST`                  | Tên máy chủ gửi email của nhà cung cấp email bạn dùng (Google Workspace, Zoho, máy chủ email riêng...). Lấy trong phần hướng dẫn "SMTP" của nhà cung cấp                                                                                      | `smtp.gmail.com`         |
| `SMTP_PORT`                  | Cổng gửi email. Thường 587 (đi với `starttls`) hoặc 465 (đi với `tls`)                                                                                                                                                                        | `587`                    |
| `SMTP_SECURITY`              | Cách mã hoá: `starttls` hoặc `tls`. Không có chế độ không mã hoá                                                                                                                                                                              | `starttls`               |
| `SMTP_USER`                  | Tên đăng nhập máy chủ email, thường là địa chỉ email                                                                                                                                                                                          | `no-reply@tiemlan.vn`    |
| `SMTP_PASSWORD`              | Mật khẩu máy chủ email (với Gmail/Google Workspace là "mật khẩu ứng dụng"). Mật khẩu có ký tự `$`, `#` hoặc khoảng trắng thì đặt trong dấu nháy đơn: `SMTP_PASSWORD='mat khau#$'`                                                             |                          |
| `MAIL_FROM_ADDRESS`          | Địa chỉ hiện ở ô "Từ" của email đăng nhập và lời mời. Thường trùng `SMTP_USER`; có nhà cung cấp chỉ cho gửi từ địa chỉ của chính họ                                                                                                           | `no-reply@tiemlan.vn`    |
| `MAIL_FROM_NAME`             | Tên người gửi hiện ra (không bắt buộc, để trống thì là `Kitbase`)                                                                                                                                                                             | `Tiệm Lan`               |
| `KITBASE_BACKUP_DIR`         | Thư mục chứa bản sao lưu (không bắt buộc). Để trống thì dùng thư mục `backups` cạnh `kitbase.env`. Muốn để sang ổ gắn thêm thì ghi đường dẫn tuyệt đối, chỉ gồm chữ không dấu, số, `.`, `_`, `-`, `/`. Bản sao lưu chứa toàn bộ dữ liệu khách | `/mnt/o-sao-luu/kitbase` |
| `KITBASE_BACKUP_HOURS`       | Giờ tự sao lưu mỗi ngày, giờ Việt Nam (không bắt buộc). Để trống là `3`, tức 03:00. Nhiều lần trong ngày thì cách nhau dấu phẩy                                                                                                               | `3,14`                   |
| `KITBASE_BACKUP_KEEP`        | Số bản tự sao lưu giữ lại (không bắt buộc). Để trống là `14`. Bản tự sao lưu cũ hơn tự xoá; bản tạo bằng `./kitbase backup` không bị xoá                                                                                                      | `14`                     |
| `KITBASE_OFFSITE_CONFIGURED` | Đặt `yes` sau khi đã thiết lập chép bản sao lưu ra ngoài máy chủ (hoặc `no` nếu chưa; không bắt buộc)                                                                                                                                         | `yes`                    |

**Không sửa** các dòng `POSTGRES_PASSWORD`, `KITBASE_APP_DB_PASSWORD`, `KITBASE_SYS_DB_PASSWORD`, `KITBASE_BACKUP_DB_PASSWORD`, `AUTH_SECRET`, `INVITATION_TOKEN_SECRET` do `init` sinh. Đổi mật khẩu database sau khi đã chạy sẽ làm bản cài không kết nối được database. Chạy `./kitbase init` lần nữa không ghi đè file đã có.

File `kitbase.env` chứa bí mật: quyền `600`, **đừng gửi qua chat, email, đừng đưa lên kho mã**.

Kiểm tra cấu hình (chưa khởi chạy gì):

```sh
./kitbase check
```

Kết quả `kitbase.env: ok` là đạt. Lỗi thì in `TÊN_BIẾN: mã_lỗi` (không in giá trị); tra mã ở mục "Khi gặp lỗi".

## 6. Khởi chạy

```sh
./kitbase up
```

Lệnh tự: kiểm cấu hình, nạp chương trình vào Docker (lần đầu mất vài phút), kéo Postgres và Caddy từ Docker Hub, chạy migration, rồi mở cho người dùng. Lần đầu Caddy xin chứng chỉ HTTPS nên có thể chờ thêm một chút. Xong sẽ in:

```
Kitbase is running: https://app.tiemlan.vn
```

Kiểm tra:

```sh
./kitbase status
```

Các dịch vụ `postgres`, `api`, `workers`, `caddy` phải ở trạng thái chạy (`running`/`Up`); `migrate` ở trạng thái đã thoát (`exited (0)`), đó là bình thường. Mở `https://<tên miền của bạn>` bằng **điện thoại** (dùng 4G/5G để chắc chắn đi qua Internet): thấy trang "Đăng nhập Kitbase", ổ khoá HTTPS, không có cảnh báo chứng chỉ.

Chạy `./kitbase up` lần nữa trên bản cài đang chạy là an toàn, không mất dữ liệu.

## 7. Gửi thử email

Kitbase gửi mã đăng nhập và lời mời bằng email, nên thử trước:

```sh
./kitbase mail-test lan@tiemlan.vn
```

(thay bằng email của bạn). Kết quả là một trong bốn mã:

| Mã            | Nghĩa                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `sent`        | Máy chủ email đã nhận thư. Kiểm hộp thư (cả thư rác)                                                    |
| `auth_failed` | Sai tên đăng nhập hoặc mật khẩu: kiểm `SMTP_USER`, `SMTP_PASSWORD`                                      |
| `unreachable` | Không kết nối được máy chủ email: kiểm `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, cổng chiều ra bị chặn |
| `rejected`    | Máy chủ email từ chối người gửi, người nhận hoặc nội dung: kiểm `MAIL_FROM_ADDRESS`                     |

Sửa `kitbase.env` rồi chạy lại `./kitbase mail-test ...` (không cần `up` lại để thử). Khi đã `sent` và nhận được thư, sửa xong thì chạy `./kitbase up` để các dịch vụ nhận cấu hình mới.

## 8. Đăng nhập lần đầu

Làm trên **điện thoại** hoặc máy tính, mở `https://<tên miền của bạn>`.

1. **Đăng nhập:** nhập email đã khai ở `KITBASE_ADMIN_EMAIL`, Kitbase gửi một mã đăng nhập (không có mật khẩu). Mở email, nhập mã (hết hạn sau 15 phút; hết hạn thì bấm "Gửi mã mới"). Lần đầu là đăng ký luôn.
2. **Tạo doanh nghiệp:** nhập tên doanh nghiệp (tối đa 80 ký tự, ví dụ "Tiệm Bánh Cô Ba") rồi bấm "Tạo doanh nghiệp". Bạn là **Chủ** của doanh nghiệp này.
3. **Cài bộ Khởi đầu:** vào màn **Ứng dụng** (từ trang chủ bấm "Xem bộ ứng dụng"), chọn bộ **Khởi đầu**, bấm "Xem trước khi cài" để xem sẽ thêm gì (Liên hệ và Công việc), rồi bấm "Duyệt và cài bộ Khởi đầu". Lần cài này không hoàn tác được. Chỉ Chủ cài được.
4. **Mời thành viên:** vào mục thành viên, bấm "Mời thành viên", nhập email người được mời rồi "Gửi lời mời". Người được mời nhận email, bấm "Nhận lời mời" và phải đăng nhập bằng **đúng email đó**. Lời mời có hạn 7 ngày.
5. **Thử nhanh:** Chủ và một Nhân viên cùng tạo một liên hệ và một công việc trên điện thoại.

Người không có tài khoản và không có lời mời, hoặc email khác `KITBASE_ADMIN_EMAIL`, sẽ thấy "Bản cài này chỉ dành cho người được mời": đúng như thiết kế, đăng ký luôn đóng. Người đã có tài khoản trong bản cài thì tạo thêm doanh nghiệp được.

## 9. Lệnh dùng hằng ngày

Chạy trong `/opt/kitbase`:

| Lệnh                               | Việc làm                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `./kitbase status`                 | Xem tình trạng dịch vụ, chứng chỉ HTTPS, sao lưu, cảnh báo (mục "Tình trạng và gói dấu vết lỗi")                                     |
| `./kitbase report [--since <giờ>]` | Tạo gói dấu vết lỗi để gửi đội hỗ trợ; `--since` lấy nhật ký trong N giờ gần nhất, mặc định 24 (mục "Tình trạng và gói dấu vết lỗi") |
| `./kitbase logs`                   | Xem nhật ký; thêm tên dịch vụ (`api`, `workers`, `backup`, `caddy`, `postgres`, `migrate`) và `--tail 100` để lọc                    |
| `./kitbase check`                  | Kiểm lại `kitbase.env`                                                                                                               |
| `./kitbase down`                   | Dừng Kitbase, **giữ dữ liệu**                                                                                                        |
| `./kitbase up`                     | Chạy (lại) sau khi sửa cấu hình                                                                                                      |
| `./kitbase jobs`                   | Xem việc nền đang lỗi chưa xử lý (ví dụ email mời chưa gửi được)                                                                     |
| `./kitbase mail-test <email>`      | Gửi thử email                                                                                                                        |
| `./kitbase backup`                 | Sao lưu toàn bộ database ngay (xem mục "Sao lưu")                                                                                    |
| `./kitbase backup verify <file>`   | Kiểm một bản sao lưu còn đọc được                                                                                                    |
| `./kitbase restore <file>`         | Thay toàn bộ dữ liệu bằng một bản sao lưu (xem mục "Khôi phục")                                                                      |
| `./kitbase restore --drill <file>` | Diễn tập khôi phục một bản sao lưu mà không đụng tới Kitbase đang chạy                                                               |
| `./kitbase rollback`               | Quay về bản ngay trước lần nâng cấp (xem mục "Quay về bản trước khi nâng cấp")                                                       |
| `./kitbase cleanup [--manual]`     | Dọn database tạm và bản sao lưu cũ (xem mục "Dọn bản cũ")                                                                            |

**Không bao giờ** chạy `docker compose down -v`, `docker volume rm` hay `docker system prune --volumes`: sẽ xoá database (`postgres-data`) và chứng chỉ HTTPS (`caddy-data`). Mất chứng chỉ thì phải xin lại, mà Let's Encrypt giới hạn số lần xin mỗi tuần. Không dùng `docker compose config` vì lệnh này in ra bí mật.

## 9b. Việc định kỳ và biên bản bàn giao

| Nhịp                 | Việc                                                        | Ghi                                                                                      |
| -------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Mỗi tuần (tối thiểu) | Chạy `./kitbase status`, đọc phần `WARNINGS` và `Reminders` | Bản cài không tự gửi cảnh báo ra ngoài, nên sao lưu hỏng chỉ thấy khi có người chạy lệnh |
| Mỗi tuần (tối thiểu) | Chép bản sao lưu ra khỏi máy chủ                            | Xem mục "Chép bản sao lưu ra khỏi máy chủ"                                               |
| Mỗi tháng            | `./kitbase restore --drill <file>` với bản mới nhất         | Lệnh tình trạng nhắc khi quá 35 ngày                                                     |
| Sau mỗi lần cập nhật | Chạy `./kitbase status`                                     |                                                                                          |

### Biên bản bàn giao

| Mục                                                      | Ghi |
| -------------------------------------------------------- | --- |
| Ngày bàn giao                                            |     |
| Người chịu trách nhiệm vận hành                          |     |
| Tên miền                                                 |     |
| Email quản trị (`KITBASE_ADMIN_EMAIL`)                   |     |
| Nhà cung cấp máy chủ                                     |     |
| Nhà cung cấp email (SMTP, không ghi mật khẩu)            |     |
| Thư mục sao lưu                                          |     |
| Nơi chép ra ngoài và ai chép                             |     |
| Nhịp chép (tối thiểu mỗi tuần một lần, thứ mấy)          |     |
| Nhịp kiểm `status` (tối thiểu mỗi tuần một lần, thứ mấy) |     |
| Ngày chép ra ngoài đầu tiên                              |     |

Biên bản này chứa thông tin của bản cài, giữ riêng, không dán vào issue công khai.

**Bí mật:** bản này chưa có lệnh đổi mật khẩu database hay khoá bí mật; không sửa các dòng do `init` sinh sau lần chạy đầu (mục 5).

## Khi gặp lỗi

Bắt đầu bằng `./kitbase status` và `./kitbase logs --tail 100`. Nhật ký không in bí mật hay địa chỉ email của người dùng.

### Chủ báo không vào được, và bốn lỗi thường gặp khác

Mọi lệnh dưới đây chạy trong `/opt/kitbase`.

#### Chủ báo không đăng nhập được

Làm theo thứ tự, mục tiêu trong 5 phút biết phần nào hỏng.

1. Hỏi Chủ thấy gì: trang không mở; mở được nhưng không nhận mã; hay báo lỗi gì. Tự mở `https://<tên miền>` bằng điện thoại dùng 4G/5G.
2. Chạy `./kitbase status`, đọc phần `WARNINGS`.
3. Chạy `./kitbase report` để gom dấu vết **trước khi sửa gì**; file nằm trong `/opt/kitbase/reports`.
4. Tra bảng "Status báo → Phần hỏng → Làm gì" dưới đây.
5. Vẫn không được: gửi file report cho đội hỗ trợ.

**Status báo → Phần hỏng → Làm gì**

| Status báo                                        | Phần hỏng               | Làm gì                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status.service_down` kèm tên dịch vụ             | Dịch vụ đó              | Chạy `./kitbase up`, rồi `./kitbase logs <dịch vụ> --tail 100`. Tên dịch vụ lệnh in ra: `web and API (api)`, `background jobs (workers)`, `database (postgres)`, `HTTPS (caddy)`, `backup service (backup)`; tham số `<dịch vụ>` là `api`, `workers`, `postgres`, `caddy` hoặc `backup` |
| `status.database_unreadable`                      | Database                | Chạy `./kitbase up`, `./kitbase logs postgres --tail 100`                                                                                                                                                                                                                               |
| `status.https_down` hoặc `status.cert_expiring`   | HTTPS                   | Xem mục "Chứng chỉ HTTPS sắp hết hạn" bên dưới                                                                                                                                                                                                                                          |
| `No warnings.` nhưng không mở được trang          | Tên miền hoặc cổng mạng | Xem mục "Tên miền chưa trỏ đúng", "Cổng mạng bị chặn"                                                                                                                                                                                                                                   |
| `No warnings.`, trang mở được nhưng không nhận mã | Email                   | Chạy `./kitbase mail-test <email của Chủ>`, xem mục "Email không gửi được"                                                                                                                                                                                                              |
| Màn báo "Bản cài này chỉ dành cho người được mời" | Chủ gõ sai email        | Dùng đúng email đã đăng ký                                                                                                                                                                                                                                                              |
| Báo thử lại sau                                   | Nhiều người cùng thử    | Chờ rồi thử lại; xem mục "Nhiều người cùng bị báo thử lại sau dù mỗi người chỉ thử ít lần"                                                                                                                                                                                              |

#### Sao lưu thất bại vì ổ đầy

**Dấu hiệu:** `./kitbase backup` in `backup: backup.disk_low: ...`; `./kitbase status` có `! status.disk_low` và/hoặc `! status.backup_stale`; dòng `Last failed:` kèm `(code backup.disk_low)`. Không bản cũ nào bị xoá khi sao lưu lỗi.

**Cách sửa:**

1. Chạy `df -h` xem ổ nào đầy.
2. Chép bản sao lưu ra ngoài (xem mục ["Chép bản sao lưu ra khỏi máy chủ"](#chép-bản-sao-lưu-ra-khỏi-máy-chủ)) rồi chạy `./kitbase cleanup --manual`: lệnh xoá bản `-manual`, `pre-upgrade`, `pre-restore` cũ, mỗi loại giữ 2 bản mới nhất; lệnh liệt kê trước và bắt gõ tên miền.
3. Còn thiếu chỗ thì gắn thêm ổ hoặc tăng ổ, đặt `KITBASE_BACKUP_DIR` là đường dẫn tuyệt đối trên ổ đó, tạo sẵn thư mục thuộc tài khoản chạy `./kitbase`:

   ```sh
   sudo mkdir -p /mnt/o-sao-luu/kitbase && sudo chown "$USER" /mnt/o-sao-luu/kitbase
   ```

   rồi chạy `./kitbase up`. Bản cũ ở thư mục cũ không tự chuyển theo, giữ nguyên thư mục cũ (cần cho `rollback`).

4. Chạy `./kitbase backup` phải thành công, rồi chạy `./kitbase status`.

#### Cập nhật dừng giữa chừng (máy tắt, Ctrl+C, mất SSH)

**Mất SSH** không làm dừng `upgrade`, `rollback` hay `restore`: lệnh vẫn chạy tiếp trên máy chủ đến hết (lỗi thì tự quay về như bình thường). Đăng nhập lại, đợi vài phút rồi chạy `cd /opt/kitbase && ./kitbase status` và xem file log như bước 1 bên dưới. Chạy lại lệnh khi lệnh trước chưa xong sẽ báo `ops.busy`. Các bước dưới đây dành cho khi lệnh bị dừng thật (máy tắt, `kill`).

**Dấu hiệu:** lệnh `upgrade` không in dòng `Upgrade finished`; người dùng không vào được; `./kitbase status` có `! status.service_down`; file log mới nhất `reports/upgrade-<thời điểm>.log` không tới bước cuối.

**Cách sửa:**

1. Đợi khoảng một phút; chạy `cd /opt/kitbase && ./kitbase status`, xem dòng `Version:`; xem log bằng `sudo sh -c 'tail -n 20 /opt/kitbase/reports/upgrade-*.log'`.
2. `Version` vẫn là bản **cũ**: chạy `./kitbase up` để chạy lại bản cũ, kiểm `./kitbase status`, rồi chạy lại `sudo ./kitbase upgrade` từ thư mục gói mới đã giải nén.
3. `Version` đã là bản **mới** mà Kitbase không chạy: chạy `./kitbase up`; vẫn không được thì `sudo ./kitbase rollback` (xem mục "Quay về bản trước khi nâng cấp"; thay đổi sau khi nâng sẽ mất).
4. Lệnh in mã `upgrade.*` thì tra bảng ở mục "Cập nhật phiên bản".

#### Việc nền ngừng

**Dấu hiệu:** `! status.service_down: background jobs (workers) is not running.`; hoặc lời mời không tới nơi, phần `Unresolved background job failures` khác `none`.

**Cách sửa:**

1. Chạy `./kitbase up`.
2. Chạy `./kitbase status`.
3. Vẫn hỏng thì chạy `./kitbase logs workers --tail 100`, `./kitbase jobs`, `./kitbase report` rồi gửi đội hỗ trợ.

#### Chứng chỉ HTTPS sắp hết hạn

**Dấu hiệu:** `! status.cert_expiring: HTTPS certificate expires in <N> days.` (dưới 14 ngày); dòng `HTTPS certificate:` cho ngày hết hạn. Caddy tự gia hạn, còn cảnh báo nghĩa là gia hạn đang lỗi.

**Cách sửa:**

1. Chạy `./kitbase logs caddy --tail 100`.
2. Kiểm tên miền còn trỏ đúng (`dig +short <tên miền>`), cổng 80 và 443 còn mở.
3. Chạy `./kitbase down` rồi `./kitbase up` (dừng khoảng một phút, giữ nguyên dữ liệu).
4. Chạy `./kitbase status`; còn cảnh báo thì gửi file report.

Không xoá volume `caddy-data`.

### Mã trong tình trạng và gói dấu vết lỗi

`./kitbase status` in các dòng `! <mã>: ...` khi có vấn đề; các mã đó và mã của `./kitbase report` được giải nghĩa như sau (xem thêm mục "Tình trạng và gói dấu vết lỗi"):

| Mã                            | Nghĩa                                                           | Cách xử lý                                                                                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status.service_down`         | Một dịch vụ không chạy (mã nêu rõ dịch vụ)                      | Chạy `./kitbase up`; xem `./kitbase logs <dịch vụ> --tail 100`; còn lỗi thì gửi file report                                                                                                     |
| `status.database_unreadable`  | Không đọc được database                                         | Chạy `./kitbase up`, xem `./kitbase logs postgres --tail 100`; còn lỗi thì gửi file report                                                                                                      |
| `status.https_down`           | Không đọc được chứng chỉ HTTPS trong khi Caddy đang chạy        | Xem `./kitbase logs caddy --tail 100`; kiểm tên miền và cổng 80/443                                                                                                                             |
| `status.cert_expiring`        | Chứng chỉ HTTPS sắp hết hạn (dưới 14 ngày)                      | Caddy tự gia hạn; kiểm tên miền và cổng 80/443; còn cảnh báo thì gửi file report                                                                                                                |
| `status.backup_stale`         | Chưa có bản sao lưu thành công gần đây                          | Chạy `./kitbase backup`; lỗi thì xem bảng ở mục "Sao lưu"                                                                                                                                       |
| `status.disk_low`             | Ổ chứa thư mục sao lưu gần đầy                                  | Giải phóng chỗ hoặc đặt `KITBASE_BACKUP_DIR` sang ổ khác rồi `./kitbase up`                                                                                                                     |
| `custom.scale`                | Một doanh nghiệp có bảng với trường tự thêm vượt mức hỗ trợ     | Dữ liệu không hỏng; lọc hoặc sắp xếp theo trường tự thêm trên bảng đó có thể chậm dần; gửi file `./kitbase report` cho nhà cung cấp                                                             |
| `alert.<loại>`                | Cảnh báo đang mở loại `<loại>`                                  | Xem chi tiết trong `./kitbase status` và `./kitbase logs --tail 100`; còn mở thì gửi file report                                                                                                |
| `status.offsite_not_declared` | Chưa khai báo đã chép bản sao lưu ra khỏi máy chủ               | Chép một bản ra nơi khác, đặt `KITBASE_OFFSITE_CONFIGURED=yes` trong `kitbase.env`, chạy `./kitbase status`                                                                                     |
| `status.drill_due`            | Chưa diễn tập khôi phục trong 35 ngày                           | Chạy `./kitbase restore --drill <file>` với một bản sao lưu                                                                                                                                     |
| `status.render_unavailable`   | Không hiển thị được bảng tình trạng, chỉ in danh sách container | Chạy `./kitbase up`; còn lỗi thì gửi file report cho nhà cung cấp                                                                                                                               |
| `report.failed`               | Không tạo được gói dấu vết lỗi                                  | Kiểm chỗ trống; lệnh chạy bằng `sudo` trả file về cho chủ thư mục cài, nhưng nếu `reports` vẫn thuộc root thì chạy `sudo chown -R "$USER" /opt/kitbase/reports` rồi chạy lại `./kitbase report` |
| `report.filter_failed`        | Không lọc được nhật ký để đưa vào gói                           | Chạy lại `./kitbase report`; vẫn lỗi thì gửi kết quả `./kitbase status` cho nhà cung cấp                                                                                                        |

### Thiếu hoặc sai cấu hình

**Dấu hiệu:** `./kitbase check` hoặc `./kitbase up` dừng ngay, in các dòng `TÊN_BIẾN: mã_lỗi`, **không có container nào được tạo**. Sửa `kitbase.env`, chạy lại `./kitbase check` rồi `./kitbase up`.

| Mã                          | Nghĩa                                                                                                      | Cách sửa                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `missing`                   | Chưa điền                                                                                                  | Điền giá trị cho biến đó                                                                                             |
| `invalid_format`            | Sai dạng (email không có `@`, tên miền có `https://` hoặc là địa chỉ IP, dòng không phải `TÊN=giá trị`...) | Sửa theo ví dụ ở mục 5. Mật khẩu có ký tự đặc biệt thì đặt trong dấu nháy đơn                                        |
| `invalid_value`             | Giá trị không nằm trong các lựa chọn cho phép                                                              | `SMTP_SECURITY` chỉ nhận `starttls` hoặc `tls`                                                                       |
| `too_short`                 | Quá ngắn (thường với các khoá bí mật)                                                                      | Đừng tự gõ các khoá do `init` sinh; xoá dòng sai rồi nhờ người hỗ trợ, hoặc dùng bản `kitbase.env` gốc do `init` tạo |
| `too_long`                  | Quá dài                                                                                                    | Rút gọn (ví dụ `MAIL_FROM_NAME` tối đa 100 ký tự)                                                                    |
| `out_of_range`              | Số ngoài khoảng cho phép                                                                                   | `SMTP_PORT` từ 1 đến 65535                                                                                           |
| `not_allowed_in_production` | Giá trị chỉ dùng được khi chạy thử trên máy dev (địa chỉ `localhost`, IP, chế độ đăng ký mở)               | Dùng tên miền công khai thật; bỏ `SIGNUP_ALLOWLIST_ENABLED=false` nếu có                                             |
| `must_differ`               | Hai khoá bí mật trùng nhau (`INVITATION_TOKEN_SECRET` và `AUTH_SECRET`)                                    | Dùng đúng file do `init` tạo, không chép khoá này sang khoá kia                                                      |
| `e2e_only`                  | Biến chỉ dành cho kiểm thử tự động                                                                         | Xoá dòng đó khỏi `kitbase.env`                                                                                       |

### Email không gửi được

**Dấu hiệu:** `./kitbase mail-test` ra `auth_failed`, `unreachable` hoặc `rejected`; hoặc màn đăng nhập báo chưa gửi được mã; hoặc lời mời báo "Đã lưu lời mời nhưng chưa gửi được email".

- Chạy `./kitbase mail-test <email>` và làm theo bảng ở mục 7.
- `unreachable` thường do cổng SMTP chiều ra bị nhà cung cấp máy chủ chặn (nhiều nhà cung cấp chặn cổng 25 và có khi cả 587/465 trên máy mới). Hỏi nhà cung cấp mở cổng, hoặc dùng cổng khác của nhà cung cấp email.
- Lời mời chưa gửi được: Kitbase tự thử lại; xem `./kitbase jobs`. Khi đã sửa được SMTP, Chủ bấm "Gửi lại" ở lời mời.
- Mã đăng nhập không được thử lại tự động (mã chỉ sống 15 phút): sửa SMTP rồi bấm gửi lại mã trên màn đăng nhập.

### Tên miền chưa trỏ đúng

**Dấu hiệu:** `./kitbase up` dừng ở bước chờ `caddy`, hoặc trình duyệt báo không kết nối được / chứng chỉ không hợp lệ; `./kitbase logs caddy` có dòng nói không xin được chứng chỉ.

- `dig +short <tên miền>` phải ra đúng IP công khai của máy chủ (và không có bản ghi AAAA trỏ nơi khác).
- Bản ghi mới tạo có thể cần chờ tới vài giờ.
- Sửa xong chạy lại `./kitbase up`. Caddy tự thử lại; đừng xoá volume `caddy-data` (xem mục 9).

### Cổng mạng bị chặn

**Dấu hiệu:** mở `https://<tên miền>` từ điện thoại 4G bị treo rồi hết giờ; hoặc `./kitbase logs caddy` báo không xin được chứng chỉ dù tên miền đã đúng.

- Cổng **80 và 443 chiều vào** phải mở cả ở `ufw` (`sudo ufw status`) lẫn ở tường lửa của nhà cung cấp máy chủ. Cổng 80 cần để Let's Encrypt xác nhận tên miền.
- Chiều ra: cổng **443** (Let's Encrypt, Docker Hub) và cổng SMTP.
- Kiểm từ máy khác: `curl -I http://<tên miền>` phải trả về chuyển hướng sang `https://`.

### Nhiều người cùng bị báo "thử lại sau" dù mỗi người chỉ thử ít lần

**Dấu hiệu:** nhiều người dùng đăng nhập qua IPv6 cùng bị chặn xin mã (báo hết lượt, mã lỗi 429) khi một người bấm nhiều lần.

**Nguyên nhân:** khi máy chủ nhận kết nối IPv6, Docker chuyển vào Caddy qua `docker-proxy` và Caddy thấy địa chỉ của mạng Docker thay cho IP thật, nên mọi người vào bằng IPv6 dùng chung một hạn mức.

**Cách xử lý:** chỉ khai bản ghi A (IPv4) cho tên miền, không khai bản ghi AAAA (khuyến nghị). Dev/Tech Lead chưa xác nhận cách bật IPv6 cho Docker (`ipv6`, `ip6tables` trong `daemon.json`), nên chưa dùng cách đó.

### Việc khác

| Dấu hiệu                                                                                                      | Cách xử lý                                                                                                 |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `./kitbase up` báo `Docker is not installed`, `Docker Compose v2 is not installed` hoặc `cannot reach Docker` | Cài Docker (mục 3); đăng nhập SSH lại sau khi `usermod -aG docker`; hoặc thử `sudo systemctl start docker` |
| `image kitbase:<v> not found and no kitbase-<v>-image-*.tar.gz here`                                          | Chép file `kitbase-<v>-image-amd64.tar.gz` vào `/opt/kitbase`                                              |
| `api did not become ready` (hoặc `workers`, `caddy`)                                                          | Đọc các dòng nhật ký script in ngay phía trên; xem thêm `./kitbase logs api --tail 100`                    |
| Máy chủ khởi động lại                                                                                         | Không cần làm gì, Kitbase tự chạy lại; kiểm bằng `./kitbase status`                                        |
| Sửa `kitbase.env` mà không thấy đổi                                                                           | Chạy `./kitbase up` lại để dịch vụ nhận cấu hình mới                                                       |

Vẫn không xử lý được: chạy `./kitbase report` rồi gửi cho đội hỗ trợ file trong `/opt/kitbase/reports` (kèm kết quả `./kitbase status`). Gói report đã lọc dữ liệu cá nhân và bí mật. **Đừng gửi file `kitbase.env`** hay log thô: log thô có thể chứa dữ liệu cá nhân.

## Sao lưu

Chạy trong `/opt/kitbase` khi Kitbase đang chạy:

```sh
./kitbase backup
```

Lệnh sao lưu toàn bộ database (mọi doanh nghiệp trên bản cài) vào thư mục `KITBASE_BACKUP_DIR` (mặc định `/opt/kitbase/backups`), không dừng Kitbase. Xong sẽ in đường dẫn file `.dump`, giờ Việt Nam, phiên bản và dung lượng, kèm lệnh kiểm:

```sh
./kitbase backup verify /opt/kitbase/backups/<tên file>.dump
```

`Backup is valid` là bản sao lưu đọc lại được. Mỗi file `.dump` đi kèm một file `.json` cùng tên; chép hoặc chuyển thì chép cả hai. Thư mục sao lưu chỉ người quản trị máy chủ đọc được (quyền `700`, file `600`): bản sao lưu chứa toàn bộ dữ liệu khách, **đừng gửi qua chat, email**.

Lỗi thì in `backup: <mã>: <lý do>`:

| Mã                      | Nghĩa                                                                                        | Cách sửa                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `backup.db_unreachable` | Không kết nối được database                                                                  | Chạy `./kitbase status`; Kitbase chưa chạy thì `./kitbase up` rồi sao lưu lại     |
| `backup.disk_low`       | Ổ chứa thư mục sao lưu gần đầy; lệnh dừng, không xoá file nào                                | Giải phóng chỗ trống hoặc đặt `KITBASE_BACKUP_DIR` sang ổ khác rồi `./kitbase up` |
| `backup.dump_failed`    | Đọc database không thành công                                                                | Xem `./kitbase logs postgres --tail 100`, gửi cho đội hỗ trợ                      |
| `backup.usage`          | Lệnh sao lưu gọi sai (loại sao lưu không hợp lệ); thường chỉ gặp khi tự gọi script bên trong | Dùng `./kitbase backup` hoặc `./kitbase backup verify <file>`                     |
| `backup.verify_failed`  | Bản sao lưu không đọc lại được, thiếu file `.json` hoặc đã bị đổi                            | Không dùng bản đó; sao lưu lại bằng `./kitbase backup`                            |

### Sao lưu tự động

Kitbase tự sao lưu mỗi ngày lúc 03:00 giờ Việt Nam, không cần ai chạy lệnh, và giữ 14 bản tự sao lưu gần nhất: có bản mới thành công thì bản tự sao lưu cũ nhất bị xoá. Đổi giờ hoặc số bản bằng `KITBASE_BACKUP_HOURS`, `KITBASE_BACKUP_KEEP` trong `kitbase.env` rồi `./kitbase up`. Tên file tự sao lưu kết thúc bằng `-scheduled.dump`; bản tạo bằng `./kitbase backup` (`-manual.dump`) và bản `pre-restore` do lệnh khôi phục tạo không bao giờ bị xoá tự động, muốn bỏ thì tự xoá cả file `.dump` lẫn `.json`.

- Sao lưu tự động thất bại thì **không xoá bản cũ nào**; lỗi ghi lại với cùng mã như bảng trên. Xem bằng `./kitbase logs backup --tail 100`.
- Ổ gần đầy thì vẫn thử sao lưu nhưng dừng khi ổ còn dưới 1 GB trống, để database không bị đầy ổ.
- Máy chủ hoặc Kitbase tắt đúng giờ sao lưu (kể cả lúc đang khôi phục, mục "Khôi phục") thì khi chạy lại **không sao lưu bù**; lần kế tiếp chạy đúng giờ, nhật ký ghi `backup.missed` (đã lỡ một lần). Muốn có bản ngay thì chạy `./kitbase backup`.

| Mã                      | Nghĩa                                                                  | Cách sửa                                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backup.missed`         | Đã lỡ giờ sao lưu vì máy chủ hoặc Kitbase không chạy lúc đó            | Chạy `./kitbase backup` nếu cần bản ngay                                                                                                                        |
| `ops.busy`              | Đang có một thao tác khác chạy (sao lưu, khôi phục, nâng cấp, dọn dẹp) | Đợi thao tác đó xong rồi chạy lại. Mất SSH thì lệnh trước vẫn đang chạy: đợi nó xong. Nếu vừa bị ngắt bằng Ctrl+C hoặc `kill`, đợi khoảng một phút rồi chạy lại |
| `backup.config`         | `KITBASE_BACKUP_HOURS` hoặc `KITBASE_BACKUP_KEEP` sai dạng             | Sửa theo ví dụ ở mục 5, `./kitbase check` rồi `./kitbase up`                                                                                                    |
| `backup.dir_unwritable` | Không ghi được vào thư mục sao lưu                                     | Kiểm `KITBASE_BACKUP_DIR` có tồn tại và thuộc người chạy lệnh                                                                                                   |

Chép bản sao lưu ra khỏi máy chủ: xem mục ["Chép bản sao lưu ra khỏi máy chủ"](#chép-bản-sao-lưu-ra-khỏi-máy-chủ). Cập nhật phiên bản: xem mục "Cập nhật phiên bản".

## Chép bản sao lưu ra khỏi máy chủ

- Bản sao lưu nằm cùng máy chủ: máy hoặc ổ hỏng thì mất theo. Ổ gắn thêm cùng nhà cung cấp chỉ chống hỏng ổ, không chống mất máy chủ. Kitbase không tự gửi đi đâu. **Nhịp tối thiểu: mỗi tuần một lần**; máy hỏng hẳn thì mất dữ liệu tới lần chép gần nhất. Ghi nơi chép và người chịu trách nhiệm vào biên bản bàn giao (mục 9b).
- Bản sao lưu chứa toàn bộ dữ liệu khách, không mã hoá: nơi chép ra chỉ người có trách nhiệm vào được; không gửi qua chat, email, không để trong thư mục chia sẻ.
- Lệnh chạy trên **MÁY KHÁC** (máy của người cài hoặc máy dự phòng), **không chạy trên máy chủ**. Tài khoản `<tài khoản>` là tài khoản SSH đã chạy `./kitbase` (chủ của thư mục sao lưu; file quyền `600` nên tài khoản khác không đọc được).

**Cách 1** (Linux, macOS):

```sh
mkdir -p ~/kitbase-sao-luu && chmod 700 ~/kitbase-sao-luu
rsync -av --exclude='.*' --exclude='*.partial' <tài khoản>@app.tiemlan.vn:/opt/kitbase/backups/ ~/kitbase-sao-luu/
```

Không thêm `--delete`: để máy bên ngoài giữ cả bản cũ đã bị máy chủ tự xoá; tự xoá bớt khi cần.

**Cách 2** (Windows PowerShell, hoặc máy không có rsync):

```powershell
New-Item -ItemType Directory -Force kitbase-sao-luu | Out-Null
scp "<tài khoản>@app.tiemlan.vn:/opt/kitbase/backups/kitbase-*.dump" "<tài khoản>@app.tiemlan.vn:/opt/kitbase/backups/kitbase-*.json" kitbase-sao-luu/
```

Máy không phải Windows thì thay dòng đầu bằng `mkdir -p kitbase-sao-luu`.

Nếu đã đặt `KITBASE_BACKUP_DIR` thì thay `/opt/kitbase/backups` bằng thư mục đó.

Kiểm bản đã chép (file không bị cắt cụt): so mã trong trường `"sha256"` của file `.json` với mã của file `.dump`: `sha256sum <tên file>.dump` (Linux), `shasum -a 256 <tên file>.dump` (macOS), `Get-FileHash <tên file>.dump` (PowerShell; chữ hoa thường không quan trọng). Xem mã trong file `.json`: `grep sha256 <tên file>.json` (PowerShell: `Select-String sha256 <tên file>.json`).

Làm xong lần chép đầu: trên máy chủ, đặt `KITBASE_OFFSITE_CONFIGURED=yes` trong `kitbase.env`, chạy `./kitbase status`, dòng phải là `Off-site: declared`. Đây là tự khai: lệnh không kiểm việc chép có thật sự chạy mỗi tuần.

Kèm theo: `kitbase.env` không nằm trong bản sao lưu. Khôi phục lên máy mới không cần file cũ (bí mật mới do `init` sinh), chỉ cần nhớ tên miền, email quản trị và thông tin SMTP (ghi vào biên bản bàn giao, không ghi mật khẩu).

## Khôi phục

Khôi phục **thay toàn bộ dữ liệu** của bản cài (mọi doanh nghiệp, thành viên, vai trò, liên hệ, việc, nhật ký, module và bộ đã cài) bằng dữ liệu ở thời điểm của một bản sao lưu. Mọi thay đổi sau thời điểm đó mất. Không khôi phục riêng một doanh nghiệp hay một bản ghi được.

Chạy trong `/opt/kitbase`, chép file `.dump` **và** file `.json` cùng tên vào một thư mục trên máy chủ (ví dụ `~/khoi-phuc/`):

```sh
./kitbase restore ~/khoi-phuc/<tên file>.dump
```

Lệnh làm theo thứ tự:

1. Kiểm bản sao lưu: có file `.json`, đúng SHA-256, đọc được, đúng là bản sao lưu Kitbase, phiên bản khôi phục được vào bản đang cài. Sai thì dừng ngay, **chưa đổi gì**.
2. In thời điểm sao lưu (giờ Việt Nam), phiên bản, số doanh nghiệp sẽ bị thay, rồi bắt **gõ tên miền của bản cài** để xác nhận. Gõ sai hoặc bỏ trống thì không đổi gì.
3. Dừng Kitbase, gồm cả sao lưu tự động (người dùng không vào được trong lúc khôi phục, giờ sao lưu tự động rơi vào lúc này ghi `backup.missed`), **tự sao lưu dữ liệu hiện tại** (loại `pre-restore`) để khôi phục nhầm vẫn quay lại được.
4. Khôi phục vào một database mới, chạy migration và kiểm khởi động trên đó. Lỗi ở bước này thì xoá database mới, bật lại Kitbase trên dữ liệu cũ **không bị đụng tới**.
5. Đăng xuất mọi người, huỷ mã đăng nhập chưa dùng; đổi sang database mới; bật Kitbase (sao lưu tự động chạy lại theo lịch); sao lưu ngay một bản mới làm mốc.

Sau khi khôi phục **mọi người đăng nhập lại bằng email**; liên kết, mã đăng nhập gửi trước lúc khôi phục không dùng được nữa. Email mời đã gửi trước thời điểm sao lưu không bị gửi lại. Database cũ được giữ một bản (tên `kitbase_before_restore_<thời điểm>`), lần khôi phục thành công sau sẽ xoá.

**Khôi phục nhầm:** khôi phục lại bản `pre-restore` mà lệnh in ở dòng `Data before the restore`.

**Máy chủ mới (máy cũ hỏng):**

1. Dựng máy chủ mới theo mục 1, 3, 4 (cùng phiên bản Kitbase với bản sao lưu, hoặc mới hơn).
2. Đổi bản ghi A của tên miền sang địa chỉ IP máy mới, kiểm `dig +short app.tiemlan.vn` (mục 2).
3. `./kitbase init` rồi điền `kitbase.env` (mục 5), cùng tên miền và email quản trị như cũ.
4. Từ **MÁY ĐANG GIỮ** bản sao lưu, chép cả hai file lên:

   ```sh
   ssh <tài khoản>@app.tiemlan.vn 'mkdir -p -m 700 ~/khoi-phuc'
   scp ~/kitbase-sao-luu/<tên file>.dump ~/kitbase-sao-luu/<tên file>.json <tài khoản>@app.tiemlan.vn:khoi-phuc/
   ```

5. Trên máy mới, **không cần** `./kitbase up` trước: `cd /opt/kitbase && ./kitbase restore ~/khoi-phuc/<tên file>.dump`.
6. Chủ đăng nhập trên điện thoại qua HTTPS, kiểm dữ liệu đúng tới thời điểm sao lưu.
7. Thiết lập lại việc chép bản sao lưu ra ngoài cho máy mới; xoá `~/khoi-phuc`.

**Diễn tập** (nên làm mỗi tháng một lần với bản sao lưu mới nhất): `./kitbase restore --drill <file>` khôi phục vào một database tạm trong lúc Kitbase vẫn chạy, in thời gian khôi phục, số doanh nghiệp, số bảng, rồi xoá database tạm. Không dừng gì, không đổi dữ liệu.

Lỗi thì in `restore: <mã>: <lý do>` hoặc `kitbase: <mã>: <lý do>`:

| Mã                              | Nghĩa                                                                               | Cách sửa                                                                                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restore.not_found`             | Không thấy file hoặc người chạy lệnh không đọc được                                 | Kiểm đường dẫn; chạy bằng đúng người quản trị máy chủ                                                                                                           |
| `restore.not_kitbase`           | Thiếu file `.json` đi kèm, file `.json` sai dạng, hoặc không phải database Kitbase  | Chép cả file `.json` cùng tên; dùng file do `./kitbase backup` tạo                                                                                              |
| `restore.checksum`              | File bị cắt cụt hoặc bị sửa                                                         | Dùng bản sao lưu khác, hoặc chép lại từ nơi lưu ngoài máy chủ                                                                                                   |
| `restore.backup_newer`          | Bản sao lưu của Kitbase mới hơn bản đang cài                                        | Cài (nâng) Kitbase lên phiên bản lệnh in ra rồi khôi phục lại                                                                                                   |
| `restore.backup_too_old`        | Bản sao lưu quá cũ so với bản đang cài                                              | Cài đúng phiên bản lệnh in ra, khôi phục ở đó, rồi nâng lần lượt                                                                                                |
| `restore.not_confirmed`         | Không gõ đúng tên miền; không đổi gì                                                | Chạy lại và gõ đúng tên miền trong `KITBASE_DOMAIN`                                                                                                             |
| `restore.current_backup_failed` | Không sao lưu được dữ liệu hiện tại; không đổi gì, Kitbase chạy lại                 | Xem mục "Sao lưu". Database hiện tại hỏng hẳn thì chạy lại với `--skip-current-backup` (mất dữ liệu hiện tại)                                                   |
| `restore.failed`                | Khôi phục lỗi trước khi đổi database; dữ liệu hiện tại giữ nguyên, Kitbase chạy lại | Gửi cho đội hỗ trợ các dòng lệnh in ra (không có dữ liệu khách)                                                                                                 |
| `restore.unhealthy`             | Đã đổi sang dữ liệu khôi phục nhưng Kitbase không khởi động; chưa ai vào được       | Chạy lại `./kitbase restore`, hoặc khôi phục bản `pre-restore`                                                                                                  |
| `restore.interrupted`           | Bị ngắt (Ctrl-C) trước khi đổi database; dữ liệu hiện tại giữ nguyên                | Chạy lại lệnh                                                                                                                                                   |
| `ops.busy`                      | Đang có một lần khôi phục (hoặc thao tác vận hành khác) chạy                        | Đợi thao tác đó xong rồi chạy lại. Mất SSH thì lệnh trước vẫn đang chạy: đợi nó xong. Nếu vừa bị ngắt bằng Ctrl+C hoặc `kill`, đợi khoảng một phút rồi chạy lại |

Mất SSH thì lệnh vẫn chạy tiếp đến hết. Lệnh bị dừng giữa chừng (máy tắt, `kill`) thì Kitbase có thể đang dừng nhưng dữ liệu hiện tại vẫn nguyên: chạy lại `./kitbase restore <file>` (hoặc `./kitbase up` để chạy tiếp trên dữ liệu cũ).

---

## Cập nhật phiên bản

**Trước khi cập nhật:** (a) báo Chủ doanh nghiệp trước và chọn giờ ít người dùng (ví dụ buổi tối sau giờ làm), dành khoảng 15 phút, người dùng không vào được tối đa khoảng 10 phút; (b) chạy `./kitbase status` trong `/opt/kitbase`, xử lý hết `WARNINGS` trước; (c) chép bản sao lưu mới nhất ra khỏi máy chủ.

Đội Kitbase giao cho bạn ba file của bản phát hành mới (thay `<v>` bằng số phiên bản mới, ví dụ `0.6.0`), đúng như ba file ở mục 4:

- `kitbase-<v>-image-amd64.tar.gz`: chương trình Kitbase của bản mới.
- `kitbase-<v>-install.tar.gz`: file cài đặt và hướng dẫn này của bản mới.
- `SHA256SUMS`: mã kiểm của hai file trên.

Chép cả ba vào cùng một thư mục trên máy chủ (ví dụ `~/kitbase-tai-ve`), rồi kiểm mã:

```sh
cd ~/kitbase-tai-ve
sha256sum -c SHA256SUMS
```

Mỗi file phải ghi `OK`. Có file `FAILED` thì tải lại file đó, **đừng cập nhật tiếp**. Kiểm đạt rồi giải nén gói mới vào một thư mục tạm (xoá thư mục này sau khi xong):

```sh
mkdir -p ~/kitbase-moi
tar -xzf kitbase-<v>-install.tar.gz --strip-components=1 -C ~/kitbase-moi
cp kitbase-<v>-image-amd64.tar.gz ~/kitbase-moi/
cd ~/kitbase-moi
```

Xem trước kế hoạch, **chưa đổi gì** (bản đang cài ở `/opt/kitbase`; cài chỗ khác thì thêm `--dir <thư mục cài>`):

```sh
sudo ./kitbase upgrade --check
```

Kế hoạch in phiên bản hiện tại → phiên bản mới, số migration sẽ chạy, dung lượng cần, thời gian dừng ước tính và các bước sẽ làm. Xem xong thì cập nhật:

```sh
sudo ./kitbase upgrade
```

Lệnh in kế hoạch rồi bắt **gõ tên miền của bản cài** để xác nhận; gõ sai hoặc bỏ trống thì không đổi gì. Sau khi xác nhận, lệnh làm theo thứ tự:

1. Kiểm các file vừa tải (mã SHA-256), kiểm cấu hình và kiểm database có nâng được bằng bản mới không. Sai thì dừng ngay, **chưa đổi gì**.
2. Dừng nhận người dùng (Caddy, api, workers, sao lưu tự động), rồi **tự sao lưu** dữ liệu (loại `pre-upgrade`) trước khi đổi bất cứ thứ gì.
3. Chép database sang bản tạm, thay file của bản cài (bản cũ còn ở `/opt/kitbase/previous/<phiên bản cũ>/`), chạy migration và kiểm module đã cài ở mọi doanh nghiệp.
4. Bật lại Kitbase, thử mở bằng tên miền rồi mới cho người dùng vào; xoá database tạm. Bản sao lưu `pre-upgrade`, thư mục `previous/` và chương trình cũ được giữ lại.

Người dùng không vào được trong lúc dừng nhận người dùng (thường dưới một phút; nhiều dữ liệu thì lâu hơn, kế hoạch in số phút ước tính). Ai đang nhập dở thì bấm Lưu lại sau khi Kitbase chạy lại; không bị lưu hai lần.

- Chỉ nâng **từ bản phát hành ngay trước**. Cách xa hơn một bản thì lệnh từ chối trước khi sao lưu hay đổi gì và nói rõ bản phải nâng lên trước; hãy nâng lần lượt từng bản.
- Chạy lại đúng lệnh khi đã ở phiên bản mới thì báo `already at version`, không làm gì và không tạo thêm bản sao lưu.
- Lỗi ở bước thay file, migration hay khởi động thì Kitbase **tự quay về bản cũ trên dữ liệu trước khi nâng** và chạy lại bình thường; lệnh báo bước lỗi và nói rõ bản cũ đang chạy lại.
- Bản sao lưu trước khi nâng nằm trong `/opt/kitbase/backups` (tên kết thúc bằng `-pre-upgrade.dump`, kèm file `.json` cùng tên). Muốn quay về bằng tay: `cd /opt/kitbase && sudo ./kitbase rollback` (xem mục "Quay về bản trước khi nâng cấp"). Database của lần nâng lỗi được giữ lại một bản tên `kitbase_failed_<thời điểm>` để đội hỗ trợ xem; dọn bằng `./kitbase cleanup` (mục "Dọn bản cũ").
- Mỗi lần nâng ghi một file log ở `/opt/kitbase/reports/upgrade-<thời điểm UTC>.log` (chỉ người quản trị máy chủ đọc được; thư mục quyền `700`, file `600`): phiên bản cũ, phiên bản mới, thời điểm, tên bước và kết quả từng bước, **không có dữ liệu khách hay bí mật**.

Lỗi thì in `kitbase: <mã>: <lý do>`, các bước đã làm được ghi trong log:

| Mã                                | Nghĩa                                                                                | Cách sửa                                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `upgrade.usage`                   | Lệnh gọi sai, thiếu `--dir` hoặc chạy `./kitbase` trong chính thư mục cài            | Chạy từ thư mục gói mới đã giải nén, thêm `--dir /opt/kitbase` nếu bản cài ở chỗ khác                                                                           |
| `upgrade.not_installed`           | Thư mục `--dir` không phải bản cài Kitbase (thiếu `kitbase.env` hoặc `release.json`) | Kiểm đường dẫn thư mục cài rồi chạy lại                                                                                                                         |
| `upgrade.downgrade`               | Gói này cũ hơn bản đang chạy                                                         | Tải gói của bản mới hơn; hạ phiên bản chưa hỗ trợ                                                                                                               |
| `upgrade.too_old`                 | Bản đang cài cũ hơn bản phát hành ngay trước bản mới                                 | Nâng lên đúng phiên bản lệnh in ra trước, rồi mới nâng tiếp bản này                                                                                             |
| `upgrade.checksum_missing`        | Không có `SHA256SUMS`, không kiểm được file nào, hoặc thiếu dòng cho file image      | Chép đủ ba file vào cùng thư mục và tải lại file thiếu                                                                                                          |
| `upgrade.checksum_mismatch`       | File tải về bị sửa hoặc hỏng (sai mã SHA-256)                                        | Tải lại file lệnh in ra; đừng cập nhật tiếp                                                                                                                     |
| `upgrade.image_failed`            | Không nạp được chương trình `kitbase-<v>-image-amd64.tar.gz`                         | Chép file image vào thư mục gói mới hoặc tải lại                                                                                                                |
| `upgrade.config`                  | `kitbase.env` không hợp lệ với bản mới                                               | Chạy `./kitbase check` trong `/opt/kitbase` để thấy biến sai theo mục "Thiếu hoặc sai cấu hình"                                                                 |
| `upgrade.db_unreachable`          | Database của bản đang cài không chạy hoặc không kết nối được                         | Chạy `./kitbase up` trong `/opt/kitbase` rồi nâng lại                                                                                                           |
| `upgrade.plan_failed`             | Không đọc được kế hoạch migration của bản mới                                        | Chạy lại; vẫn lỗi thì gửi đội hỗ trợ kết quả `./kitbase status`                                                                                                 |
| `upgrade.version_mismatch`        | Database không khớp `release.json` của bản đang cài                                  | Không tự sửa; gửi đội hỗ trợ                                                                                                                                    |
| `upgrade.data_newer`              | Database đã có migration mới hơn bản này                                             | Đang dùng nhầm gói cũ; tải gói mới hơn                                                                                                                          |
| `module.major_change_unsupported` | Có module đã cài ở một doanh nghiệp không tương thích với bản mới (mã module in kèm) | Chưa nâng bản này; gửi đội hỗ trợ mã module lệnh in ra                                                                                                          |
| `upgrade.disk_low`                | Ổ chứa thư mục cài hoặc thư mục sao lưu không đủ trống                               | Giải phóng chỗ (cần 2 lần database + file image + 1 GB) rồi nâng lại                                                                                            |
| `upgrade.not_confirmed`           | Không gõ đúng tên miền; không đổi gì                                                 | Chạy lại và gõ đúng tên miền trong `KITBASE_DOMAIN`                                                                                                             |
| `upgrade.log_unwritable`          | Không ghi được file log trong `/opt/kitbase/reports`                                 | Kiểm quyền thư mục `/opt/kitbase` (thường thiếu `sudo`)                                                                                                         |
| `upgrade.prepare_failed`          | Không chuẩn bị được image mới hoặc thêm được cấu hình mới vào `kitbase.env`          | Chạy lại; vẫn lỗi thì gửi đội hỗ trợ                                                                                                                            |
| `upgrade.stop_failed`             | Không dừng được các dịch vụ; bản cũ đã chạy lại                                      | Chạy `./kitbase status` rồi nâng lại                                                                                                                            |
| `upgrade.backup_failed`           | Không sao lưu được trước khi nâng; bản cũ đã chạy lại, không đổi gì                  | Xem mục "Sao lưu", xử lý lỗi sao lưu rồi nâng lại                                                                                                               |
| `upgrade.clone_failed`            | Không chép được database trước khi nâng; bản cũ đã chạy lại                          | Chạy `./kitbase status`; thử lại, vẫn lỗi thì gửi đội hỗ trợ                                                                                                    |
| `upgrade.files_failed`            | Không thay được file của bản cài; bản cũ đã chạy lại                                 | Kiểm quyền `/opt/kitbase` rồi thử lại                                                                                                                           |
| `upgrade.migrate_failed`          | Migration của bản mới lỗi; Kitbase tự quay về bản cũ trên dữ liệu cũ                 | Chưa nâng bản này; gửi đội hỗ trợ các dòng lệnh in ra và file log trong `reports/`                                                                              |
| `upgrade.unhealthy`               | Bản mới không khởi động được; Kitbase tự quay về bản cũ                              | Chưa nâng bản này; gửi đội hỗ trợ file log trong `reports/`                                                                                                     |
| `upgrade.proxy_failed`            | Bản mới đã cài nhưng chưa mở được qua tên miền; **không tự quay về**                 | Kiểm `./kitbase logs caddy`; cần thì quay về bằng `./kitbase rollback`                                                                                          |
| `upgrade.rollback_failed`         | Tự quay về không xong (hiếm); lệnh in cách khôi phục bằng bản sao lưu                | Làm theo lệnh in ra (`./kitbase rollback`, hoặc `./kitbase restore` bản `pre-upgrade`) rồi gửi đội hỗ trợ                                                       |
| `upgrade.interrupted`             | Lệnh bị ngắt (Ctrl+C, `kill`); bản cũ được bật lại, dữ liệu giữ nguyên               | Chạy lại lệnh                                                                                                                                                   |
| `ops.busy`                        | Đang có thao tác khác chạy (sao lưu, khôi phục, nâng cấp, dọn dẹp)                   | Đợi thao tác đó xong rồi chạy lại. Mất SSH thì lệnh trước vẫn đang chạy: đợi nó xong. Nếu vừa bị ngắt bằng Ctrl+C hoặc `kill`, đợi khoảng một phút rồi chạy lại |

---

## Quay về bản trước khi nâng cấp

Khi nâng cấp gặp lỗi ở bước thay file, migration hay khởi động, Kitbase đã **tự quay về** bản cũ trên dữ liệu trước khi nâng và chạy lại bình thường (xem mục "Cập nhật phiên bản"). Chỉ dùng lệnh dưới đây khi bản mới đã chạy nhưng không dùng được, khi lệnh nâng bị đứt giữa chừng, hoặc khi lệnh nâng in gợi ý quay về.

Chạy trong `/opt/kitbase`:

```sh
cd /opt/kitbase && sudo ./kitbase rollback
```

**Mọi thay đổi làm sau khi nâng sẽ mất**, mọi người đăng nhập lại bằng email. Lệnh in thời điểm của bản sao lưu trước khi nâng (giờ Việt Nam) và nói rõ điều này, rồi bắt **gõ tên miền của bản cài** để xác nhận; gõ sai hoặc bỏ trống thì không đổi gì. Bản mới còn dùng được thì nên chờ bản vá thay vì quay về.

Lệnh làm theo thứ tự:

1. Kiểm còn bản ngay trước để quay về (thư mục `/opt/kitbase/previous/`), bản sao lưu `pre-upgrade` trong `/opt/kitbase/backups` và đọc được database. Thiếu gì thì dừng ngay, **chưa đổi gì**, báo thiếu gì.
2. In thời điểm sao lưu (giờ Việt Nam) và bắt gõ tên miền để xác nhận.
3. Dừng nhận người dùng, **tự sao lưu dữ liệu hiện tại** (loại `pre-restore`, in ở dòng `Data before the rollback`) để quay nhầm vẫn cứu được; bỏ bước này bằng `--skip-current-backup` khi database hiện tại hỏng hẳn (mất dữ liệu hiện tại).
4. Nạp bản sao lưu `pre-upgrade` vào database mới, kiểm bằng bản cũ, rồi chuyển database trong một giao dịch. Lỗi trước khi chuyển thì dữ liệu hiện tại giữ nguyên, Kitbase chạy lại.
5. Thay file của bản cũ (chương trình, `compose.yaml`, `release.json`...), bật Kitbase, rồi xoá thư mục `previous/`.

- Chỉ quay về được bản phát hành **ngay trước** bản đang chạy; đang ở bản trước rồi thì lệnh báo `already at version` và không làm gì.
- Dữ liệu cũ vẫn nằm trong database `kitbase_before_restore_<thời điểm>` (lần khôi phục hoặc `./kitbase cleanup` sau xoá). Muốn nâng lại bản mới đã sửa thì chạy `sudo ./kitbase upgrade` như bình thường.
- Mỗi lần quay về ghi một file log ở `/opt/kitbase/reports/rollback-<thời điểm UTC>.log` (thư mục quyền `700`, file `600`; chỉ người quản trị máy chủ đọc được): phiên bản từ → về, thời điểm, tên bước và kết quả từng bước, **không có dữ liệu khách hay bí mật**.

Lỗi thì in `kitbase: <mã>: <lý do>`, các bước đã làm được ghi trong log:

| Mã                               | Nghĩa                                                                                                            | Cách sửa                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `rollback.not_installed`         | Thư mục chạy lệnh không phải bản cài Kitbase (thiếu `kitbase.env` hoặc `release.json`)                           | Chạy trong `/opt/kitbase`                                                                                     |
| `rollback.missing_previous`      | Không có bản ngay trước để quay về: thiếu `previous/upgrade.record`, thiếu file hoặc image của bản cũ            | Đừng xoá `/opt/kitbase/previous/`; dòng lỗi nêu thiếu gì. Không đổi gì                                        |
| `rollback.missing_backup`        | Thiếu bản sao lưu `pre-upgrade` (hoặc file `.json` cùng tên), sai loại, hoặc bản sao lưu hỏng, đọc không được    | Kiểm file `.dump` và `.json` còn trong `/opt/kitbase/backups`; đừng xoá bản `pre-upgrade`. Không đổi gì       |
| `rollback.not_confirmed`         | Không gõ đúng tên miền; không đổi gì                                                                             | Chạy lại và gõ đúng tên miền trong `KITBASE_DOMAIN`                                                           |
| `rollback.current_backup_failed` | Không sao lưu được dữ liệu hiện tại; không đổi gì, Kitbase chạy lại                                              | Xem mục "Sao lưu". Database hiện tại hỏng hẳn thì chạy lại với `--skip-current-backup` (mất dữ liệu hiện tại) |
| `rollback.stop_failed`           | Không dừng được các dịch vụ; bản mới chạy lại                                                                    | Chạy `./kitbase status` rồi thử lại                                                                           |
| `rollback.interrupted`           | Lệnh bị ngắt (Ctrl+C, `kill`) trước khi đổi database; dữ liệu hiện tại giữ nguyên                                | Chạy lại lệnh                                                                                                 |
| `rollback.failed`                | Lỗi trước khi đổi database (không tạo hoặc nạp được database mới); dữ liệu hiện tại giữ nguyên, Kitbase chạy lại | Gửi cho đội hỗ trợ các dòng lệnh in ra (không có dữ liệu khách)                                               |
| `rollback.files_failed`          | Đã đổi sang dữ liệu bản cũ nhưng không thay được file của bản cũ                                                 | Kiểm quyền `/opt/kitbase` rồi chạy `./kitbase up`; gửi đội hỗ trợ các dòng lệnh in ra                         |
| `rollback.unhealthy`             | Dữ liệu bản cũ đã về nhưng Kitbase không khởi động; chưa ai vào được                                             | Chạy `./kitbase up`; dữ liệu trước khi quay về còn ở dòng `Data before the rollback`; gửi đội hỗ trợ          |
| `rollback.log_unwritable`        | Không ghi được file log trong `/opt/kitbase/reports`                                                             | Kiểm quyền thư mục `/opt/kitbase` (thường thiếu `sudo`)                                                       |
| `ops.busy`                       | Đang có thao tác khác chạy (sao lưu, khôi phục, nâng cấp, quay về, dọn dẹp)                                      | Đợi thao tác đó xong rồi chạy lại. Lệnh trước vừa bị ngắt thì đợi khoảng một phút rồi chạy lại                |

---

## Dọn bản cũ

Nâng cấp, khôi phục và diễn tập để lại database tạm và bản sao lưu cũ. Chạy trong `/opt/kitbase`:

```sh
./kitbase cleanup
```

Lệnh liệt kê những gì sẽ bị xoá **vĩnh viễn** rồi bắt **gõ tên miền của bản cài** để xác nhận; gõ sai hoặc bỏ trống thì không xoá gì. Không còn gì để dọn thì lệnh in `Nothing to clean up.` và không hỏi.

- **Xoá:** các database tạm còn sót `kitbase_restore`, `kitbase_failed_<thời điểm>`, `kitbase_before_restore_<thời điểm>`, `kitbase_drill_<thời điểm>`; bản sao lưu loại `pre-upgrade` và `pre-restore` cũ, mỗi loại chỉ giữ **2 bản mới nhất**.
- **Giữ:** database `kitbase` và `kitbase_pre_upgrade`; bản sao lưu ghi trong `/opt/kitbase/previous/upgrade.record` (bản dùng để quay về); bản tự sao lưu (`-scheduled`); bản tạo bằng `./kitbase backup` và bản mốc tạo sau khôi phục (loại `-manual`).
- Thêm `--manual` để dọn cả bản `-manual` cũ (mỗi loại cũng giữ 2 bản mới nhất): `./kitbase cleanup --manual`.

Lỗi thì in `kitbase: <mã>: <lý do>`:

| Mã                      | Nghĩa                                                                                            | Cách sửa                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `cleanup.not_confirmed` | Không gõ đúng tên miền; không xoá gì                                                             | Chạy lại và gõ đúng tên miền trong `KITBASE_DOMAIN`                                                    |
| `cleanup.failed`        | Database chưa chạy hoặc không đọc được danh sách (chưa xoá gì), hoặc không xoá được một phần mục | Chạy `./kitbase status` và `./kitbase logs postgres --tail 100`; sửa xong chạy lại `./kitbase cleanup` |
| `ops.busy`              | Đang có thao tác khác chạy (sao lưu, khôi phục, nâng cấp, quay về, dọn dẹp)                      | Đợi thao tác đó xong rồi chạy lại. Lệnh trước vừa bị ngắt thì đợi khoảng một phút rồi chạy lại         |

---

## Tình trạng và gói dấu vết lỗi

Chạy trong `/opt/kitbase`:

```sh
./kitbase status
./kitbase report [--since <giờ>]
```

`./kitbase status` chỉ đọc và in: phiên bản đang chạy, tình trạng năm dịch vụ, hạn chứng chỉ HTTPS, lần nâng cấp gần nhất, bản sao lưu (lần thành công, lỗi, bỏ lỡ, chỗ trống, sao lưu ngoài máy, diễn tập khôi phục), cảnh báo đang mở, việc nền lỗi và database tạm còn sót. Khi có vấn đề, dòng `! <mã>: ...` nằm trên phần chi tiết; mã được giải nghĩa ở mục "Khi gặp lỗi". Lệnh vẫn trả mã thành công khi có cảnh báo. Chạy tối thiểu mỗi tuần một lần và sau mỗi lần nâng cấp.

`./kitbase report [--since <giờ>]` tạo gói dấu vết lỗi trong `/opt/kitbase/reports` (tên `kitbase-report-<thời điểm UTC>.tar.gz`, quyền `600`, thư mục `700`); `--since` là số giờ nhật ký cần lấy, mặc định 24. Gói gồm `status.json`, `release.json`, `images.txt`, `database.json`, `system.txt`, `logs.jsonl`, `summary.txt`.

Gói **không** gồm `kitbase.env`, khoá hay mật khẩu, tên miền, đường dẫn trên máy chủ hay dữ liệu cá nhân của khách (tên, số điện thoại, email, ghi chú, tiêu đề việc). Nhật ký chỉ giữ dòng dạng JSON với trường an toàn; log chữ thường của sao lưu và migrate bị bỏ, thông tin sao lưu nằm trong `status`. Phần nhật ký tối đa 10 MB; quá thì phần cũ nhất bị cắt và `summary.txt` ghi rõ. Lệnh chỉ đọc và **không tự gửi đi đâu**: người cài tự gửi file trong `/opt/kitbase/reports` cho đội hỗ trợ (nhà cung cấp) khi cần.

---

## Phụ lục: biên bản diễn tập cài

Dùng khi diễn tập hướng dẫn này (C15-S05, issue #165). Người diễn tập là người **không viết code Kitbase**, trên máy chủ **đúng mức tối thiểu** (2 vCPU, 2 GB RAM, 20 GB SSD, Ubuntu 24.04 LTS) với tên miền thật. Người quan sát chỉ ghi, không chỉ dẫn; mỗi lần người diễn tập phải hỏi là một dòng ghi vào cột "Chỗ phải hỏi". Dán biên bản đã điền vào issue #165.

**Thông tin chung**

| Mục                                                            | Ghi |
| -------------------------------------------------------------- | --- |
| Ngày diễn tập                                                  |     |
| Người diễn tập / người quan sát                                |     |
| Nhà cung cấp máy chủ, cấu hình (vCPU / RAM / ổ)                |     |
| Tên miền, nhà cung cấp tên miền, nhà cung cấp email (SMTP)     |     |
| Phiên bản Kitbase (`release.json`)                             |     |
| Giờ bắt đầu / giờ Chủ đăng nhập được trên điện thoại qua HTTPS | /   |
| **Tổng thời gian (đạt nếu ≤ 60 phút)**                         |     |

**Từng bước**

| #   | Bước (mục hướng dẫn)                                                             | Phút | Chỗ vướng hoặc phải hỏi | Sửa hướng dẫn thế nào |
| --- | -------------------------------------------------------------------------------- | ---- | ----------------------- | --------------------- |
| 1   | Chuẩn bị tên miền, bản ghi A có hiệu lực (2)                                     |      |                         |                       |
| 2   | Cài Docker, kiểm phiên bản (3)                                                   |      |                         |                       |
| 3   | Tải gói, `sha256sum -c`, giải nén (4)                                            |      |                         |                       |
| 4   | `./kitbase init`, điền cấu hình, `./kitbase check` ra `ok` (5)                   |      |                         |                       |
| 5   | `./kitbase up` chạy xong, in địa chỉ HTTPS (6)                                   |      |                         |                       |
| 6   | `./kitbase mail-test` ra `sent`, nhận được thư (7)                               |      |                         |                       |
| 7   | Mở trên điện thoại: HTTPS không cảnh báo (6)                                     |      |                         |                       |
| 8   | Chủ đăng nhập bằng mã email (8.1)                                                |      |                         |                       |
| 9   | Tạo doanh nghiệp (8.2)                                                           |      |                         |                       |
| 10  | Cài bộ Khởi đầu (8.3)                                                            |      |                         |                       |
| 11  | Mời một Nhân viên, Nhân viên nhận lời mời (8.4)                                  |      |                         |                       |
| 12  | Chủ và Nhân viên cùng tạo liên hệ, công việc trên điện thoại (8.5, C06-S09 ca 2) |      |                         |                       |

**Kiểm chạy lại và tắt mở**

| Việc                                                                          | Kết quả (đạt / không, ghi chú) |
| ----------------------------------------------------------------------------- | ------------------------------ |
| Mọi lệnh trong hướng dẫn gõ nguyên văn chạy được (tiêu chí 5)                 |                                |
| `./kitbase up` lần hai: không lỗi, dữ liệu còn nguyên                         |                                |
| Khởi động lại máy chủ (`sudo reboot`): Kitbase tự chạy lại, dữ liệu còn       |                                |
| Thử cố ý để sai một mục cấu hình: báo đúng `TÊN: mã_lỗi`, không tạo container |                                |

**Đo tài nguyên (máy tối thiểu 2 GB RAM)**

Đo ở các thời điểm: ngay sau `up`, lúc Chủ và Nhân viên đang thao tác, và lúc cài bộ Khởi đầu. Gợi ý lệnh (chỉ đọc):

```sh
free -m
docker stats --no-stream
```

| Thời điểm                            | RAM dùng toàn máy (MB) | Ghi chú theo dịch vụ |
| ------------------------------------ | ---------------------- | -------------------- |
| Sau `up`                             |                        |                      |
| Khi thao tác                         |                        |                      |
| Cài bộ Khởi đầu                      |                        |                      |
| **Đỉnh RAM đo được**                 | **MB**                 |                      |
| Dung lượng ổ đĩa đã dùng (`df -h /`) |                        |                      |

Quy tắc (ADR-022 §1, C15-S05 tiêu chí 7): đỉnh RAM **> 1,4 GB (1434 MB)** trên máy 2 GB thì **nâng mức tối thiểu lên 4 GB RAM** trong mục 1 và ADR trước khi phát hành.

**Kết luận**

| Mục                                                      | Ghi |
| -------------------------------------------------------- | --- |
| Đạt ≤ 60 phút, Chủ đăng nhập trên điện thoại qua HTTPS?  |     |
| Đỉnh RAM vượt 1,4 GB? Đã nâng mức tối thiểu?             |     |
| Các chỗ vướng đã sửa vào hướng dẫn (liệt kê)             |     |
| Phần đã diễn tập lại sau khi sửa và kết quả (tiêu chí 3) |     |

---

## Phụ lục: biên bản diễn tập vận hành

Dùng cho diễn tập C14-S07 (issue #223). Người diễn tập là người **không viết code Kitbase**, chỉ làm theo hướng dẫn; người quan sát chỉ ghi. Dán biên bản đã điền vào issue #223. **Issue công khai: không ghi tên miền thật, địa chỉ IP, email, mật khẩu, tên người hay dữ liệu khách**; ghi vai (người diễn tập, người quan sát).

### Thông tin chung

| Mục                               | Ghi |
| --------------------------------- | --- |
| Ngày                              |     |
| Vai người tham gia                |     |
| Cấu hình máy chủ (vCPU / RAM / ổ) |     |
| Phiên bản cũ                      |     |
| Phiên bản mới                     |     |
| Dung lượng bản sao lưu            |     |

### A. Nâng phiên bản

Đạt: xong ≤ 15 phút, Chủ không dùng được ≤ 10 phút.

Chuẩn bị: bản cài phiên bản trước có dữ liệu mẫu đủ loại (từ hai doanh nghiệp, hai vai, liên hệ, việc mọi trạng thái, lời mời đang chờ, nhật ký có dòng đã hoàn tác).

| #   | Bước                                                 | Phút | Chỗ phải hỏi | Sửa gì |
| --- | ---------------------------------------------------- | ---- | ------------ | ------ |
| 1   | Báo Chủ và chọn giờ                                  |      |              |        |
| 2   | Chạy `./kitbase status`                              |      |              |        |
| 3   | Tải gói và kiểm `sha256sum`                          |      |              |        |
| 4   | Giải nén gói mới                                     |      |              |        |
| 5   | Chạy `sudo ./kitbase upgrade --check`                |      |              |        |
| 6   | Chạy `sudo ./kitbase upgrade`                        |      |              |        |
| 7   | Chạy `./kitbase status`; Chủ đăng nhập, kiểm dữ liệu |      |              |        |

Kết quả:

| Mục                      | Ghi |
| ------------------------ | --- |
| Tổng phút                |     |
| Phút Chủ không dùng được |     |

### B. Khôi phục lên máy chủ trống

Đạt: ≤ 45 phút tới khi Chủ đăng nhập trên điện thoại qua HTTPS, đúng dữ liệu lúc sao lưu.

| #   | Bước                                                               | Phút | Chỗ phải hỏi | Sửa gì |
| --- | ------------------------------------------------------------------ | ---- | ------------ | ------ |
| 1   | Dựng máy chủ và cài Docker                                         |      |              |        |
| 2   | Tải gói, kiểm `sha256sum -c SHA256SUMS`                            |      |              |        |
| 3   | Trỏ tên miền                                                       |      |              |        |
| 4   | `./kitbase init` và điền cấu hình                                  |      |              |        |
| 5   | Chép bản sao lưu từ nơi lưu ngoài máy (không lấy từ máy đang chạy) |      |              |        |
| 6   | Chạy restore                                                       |      |              |        |
| 7   | Chủ đăng nhập                                                      |      |              |        |
| 8   | Đối chiếu dữ liệu                                                  |      |              |        |

Kết quả:

| Mục                     | Ghi |
| ----------------------- | --- |
| Tổng phút               |     |
| Thời điểm bản sao lưu   |     |
| Dữ liệu đúng (có/không) |     |

### C. Chủ không vào được

Đạt: ≤ 5 phút nói đúng phần hỏng và gom xong file dấu vết lỗi.

Ghi chú: QA dừng một phần (việc nền hoặc database) mà không báo người diễn tập.

| Mục                     | Ghi |
| ----------------------- | --- |
| Giờ nhận tin            |     |
| Giờ nói được phần hỏng  |     |
| Phần người diễn tập nói |     |
| Phần thực sự bị dừng    |     |
| Giờ có file report      |     |
| Tổng phút               |     |
| Chỗ phải hỏi            |     |

### D. Lệnh QA chưa chạy được ngoài máy chủ thật

| Lệnh                                                                | Chạy được? | Ghi chú |
| ------------------------------------------------------------------- | ---------- | ------- |
| Xin chứng chỉ thật khi `./kitbase up`                               |            |         |
| `./kitbase mail-test` gửi qua nhà cung cấp email thật               |            |         |
| `rsync`/`scp` chép bản sao lưu                                      |            |         |
| `sudo ./kitbase upgrade --check` và `upgrade` từ bản phát hành thật |            |         |
| `sudo ./kitbase rollback`                                           |            |         |
| Khởi động lại máy chủ                                               |            |         |

### Kết luận

| Mục                               | Ghi |
| --------------------------------- | --- |
| A đạt?                            |     |
| B đạt?                            |     |
| C đạt?                            |     |
| Mọi lệnh gõ nguyên văn chạy được? |     |
| Chỗ vướng đã sửa                  |     |
| Phần đã diễn tập lại và kết quả   |     |
