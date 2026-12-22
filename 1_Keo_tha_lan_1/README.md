# Hệ thống Quản trị Tay nghề, KPI & Thưởng Xưởng Dịch vụ

Ứng dụng web quản trị vận hành toàn diện dành cho **Xưởng Dịch vụ – Công ty Cổ phần Đầu tư Ô tô Đông Nam**, xây dựng bằng **Next.js 15 (App Router) + TypeScript strict + Tailwind CSS + shadcn/ui + Prisma ORM + PostgreSQL (tương thích Supabase)**.

Toàn bộ dữ liệu chuẩn (câu hỏi trắc nghiệm, ma trận năng lực, checklist 51 kỹ năng, phiếu chấm thực hành, 4 bộ KPI mẫu, quy định bình xét 01/02/2020, bảng thưởng vượt doanh số, 6 mô tả công việc & 11 cảnh báo dữ liệu gốc) được nạp 100% từ `./seed_data.json` qua script `prisma/seed.ts` **idempotent** (chỉ `upsert`, tuyệt đối không xóa dữ liệu đang có).

---

## 1. Các phân hệ chính (7 Modules)

1. **Dashboard & Hồ sơ Nhân sự 360°:** CRUD nhân sự, tải file Excel mẫu & import hàng loạt (`.xlsx`/`.csv`), biểu đồ Radar 4 nhóm thực hành, xu hướng KPI 12 tháng, lịch sử thi/xếp loại/nâng bậc, Dashboard động theo vai trò.
2. **Ngân hàng câu hỏi & Thi trắc nghiệm tay nghề:** 95 câu chuẩn (20/20/40/15/0), gắn thẻ `overlap_group`, cảnh báo Bậc 5 trống, import Excel/JSON, mở đợt thi (PIN, trộn câu & trộn đáp án mặc định, đếm chuyển tab, giới hạn lượt), thi mobile-first với **đồng hồ đồng bộ server**, **lưu từng đáp án + hàng đợi offline**, API tuyệt đối không trả đáp án/giải thích khi đang làm bài.
3. **Đánh giá tay nghề & Xét nâng bậc (5 bậc):** Ma trận 5×5 + so sánh cạnh nhau 2 bậc bất kỳ, checklist 51 kỹ năng auto-save (hiển thị badge `needs_review`), phiếu chấm thực hành thang 100đ hỗ trợ nhiều giám khảo, chọn rõ bậc chính thức (kể cả khung 50–64đ gộp Bậc 1–2), phê duyệt tự cập nhật `currentLevel` & in PDF biên bản ký tên.
4. **Theo dõi KPI hàng tháng:** 4 bộ mẫu (CVDV, KHO, QUẢN ĐỐC, KTV — 35 chỉ tiêu), cảnh báo vàng khi tổng trọng số ≠ 100%, tạo phiếu hàng loạt / sao chép kế hoạch tháng trước, công thức 2 chiều + trần 120% + mục tiêu = 0 trừ 50%/lần (cấu hình được) + trạng thái *Chưa nhập* (không tự đánh 0%), auto-save 800ms, xuất Excel (Tổng quan + chi tiết).
5. **Bình xét xếp loại lao động:** Thang 100đ trừ dần theo 11 mục (radio loại trừ Mục 2, chặn vượt max Mục 3–10, lặp Mục 1 & 11 kèm ngày/lý do/đính kèm ảnh PDF tối đa 2 MB), so sánh song song Tự chấm vs Quản lý, quy trình duyệt 4 bước (`DRAFT → SELF_SUBMITTED → MANAGER_REVIEWED → HR_APPROVED → PUBLISHED`) + trả lại kèm lý do, Bảng tin công khai & ma trận tổng hợp 12 tháng (xuất Excel).
6. **Tính thưởng vượt doanh số tháng:** Chỉ dành cho `ADMIN`/`DIRECTOR`/`HR_ACCOUNTING`. Tự tính vượt chỉ tiêu DS chính/phụ (chặn âm), trích quỹ 15%, cảnh báo lệch 2% từ dữ liệu gốc, chia KTV theo quân số & bậc (mặc định ≥ 3 là tay nghề cứng hoặc hệ số từng bậc 1–5), giảm trừ theo KPI/xếp loại, điều chỉnh tay (+/-) bắt buộc lý do, tự cộng thưởng dư vào **Sổ Quỹ cuối năm** (không cộng trùng khi tính lại), xuất Excel/PDF.
7. **Mô tả công việc (JD), Cài đặt & Quản trị:** 6 JD chuẩn (stepper 6 bước Hyundai trực quan cho CVDV), quản lý phiên bản & xác nhận đã đọc, checklist 11 `data_warnings`, chốt/mở khóa kỳ, Audit Log, Thùng rác (Soft Delete/Restore), Export/Restore Full Backup (SHA-256 + Dry-run + snapshot tự động trước khi ghi đè) và Hướng dẫn sử dụng.

---

## 2. Yêu cầu môi trường

- **Node.js** `>= 20.x` (khuyến nghị `v22 LTS`, tải tại https://nodejs.org)
- **PostgreSQL** `>= 14.x` (hoặc tài khoản **Supabase** miễn phí)

---

## 3. Cài đặt & Chạy lần đầu

```bash
# 1. Cài đặt thư viện (postinstall tự chạy prisma generate)
npm install --legacy-peer-deps

# 2. Tạo file biến môi trường từ mẫu
cp .env.example .env
```

Mở file `.env` và điền chuỗi kết nối PostgreSQL:

### Cách A: Nối Supabase (khuyến nghị cho online/Vercel)
1. Tạo project mới trên https://supabase.com.
2. Vào **Project Settings → Database → Connection string → URI**:
   - `DATABASE_URL`: chọn **Transaction pooler** (cổng `6543`, thêm `?pgbouncer=true`).
   - `DIRECT_URL`: chọn **Session pooler / Direct connection** (cổng `5432`, dùng cho migration).

```env
DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
```

### Cách B: PostgreSQL cài trên máy chủ nội bộ (LAN)
```env
DATABASE_URL="postgresql://postgres:<password>@127.0.0.1:5432/dongnam_service?schema=public"
DIRECT_URL="postgresql://postgres:<password>@127.0.0.1:5432/dongnam_service?schema=public"
COOKIE_SECURE="false"
```

### Chạy Migration & Seed dữ liệu chuẩn

```bash
# 3. Áp dụng migration tạo bảng (tuyệt đối KHÔNG dùng prisma migrate reset trên DB thật!)
npx prisma migrate deploy

# 4. Nạp dữ liệu chuẩn từ ./seed_data.json (idempotent — chạy lại nhiều lần không trùng)
npm run db:seed
```

Script `npm run db:seed` sẽ in **Báo cáo đối chiếu số lượng** khớp 100% `expected_counts` và tạo **1 tài khoản ADMIN duy nhất**:
- **Mã nhân viên:** `ADMIN01`
- **Mật khẩu:** đọc từ `ADMIN_INIT_PASSWORD` trong `.env`; nếu để trống sẽ tự sinh ngẫu nhiên và **in 1 lần duy nhất** ra console.
- Lần đầu đăng nhập, hệ thống bắt buộc đổi mật khẩu (`mustChangePassword = true`).
- Khi chạy lại `npm run db:seed`, mật khẩu `ADMIN01` và các cấu hình/cảnh báo Admin đã chỉnh **không bị ghi đè**.

### Chạy ứng dụng

```bash
# Môi trường phát triển
npm run dev

# Hoặc build & chạy production (nhanh, dùng cho LAN nội bộ)
npm run build
npm run start -- -H 0.0.0.0 -p 3000
```

> **Lưu ý chạy mạng LAN nội bộ (HTTP, không có HTTPS):** Đặt `COOKIE_SECURE="false"` trong `.env` để trình duyệt trên điện thoại/máy tính trong xưởng lưu được session cookie khi truy cập qua `http://<IP-may-chu>:3000`. Khi có HTTPS (Vercel / Nginx SSL), đặt `COOKIE_SECURE="true"`.

---

## 4. Deploy lên Vercel

1. Đẩy mã nguồn lên GitHub/GitLab (đảm bảo **không** commit `.env`).
2. Tạo project mới trên https://vercel.com, chọn repository.
3. Khai báo **Environment Variables** trên Vercel:
   - `DATABASE_URL` (Supabase Transaction pooler)
   - `DIRECT_URL` (Supabase Direct connection)
   - `COOKIE_SECURE` = `true`
   - `SESSION_TTL_HOURS` = `24`
4. Trước (hoặc trong) lần deploy đầu, chạy từ máy local trỏ tới Supabase:
   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```
5. Bấm **Deploy**. Truy cập trang `/login` và đăng nhập `ADMIN01`.

---

## 5. Quy trình Sao lưu & Khôi phục định kỳ

- **Sao lưu định kỳ:** Đăng nhập `ADMIN` hoặc `DIRECTOR` → **Cài đặt & Quản trị → Backup / Restore → Tải xuống bản sao lưu đầy đủ (.json)**. Lưu file sang ổ đĩa rời / Google Drive / NAS công ty (tối thiểu **1 lần/tuần** và **ngay sau khi chốt kỳ cuối tháng**).
- **Khôi phục an toàn (chỉ `ADMIN`):**
  1. Tải file `.json` lên ở mục **Restore Backup**.
  2. Hệ thống tự kiểm tra `schemaVersion`, **checksum SHA-256** và sự tồn tại của ít nhất 1 tài khoản `ADMIN` hoạt động, sau đó hiện bảng **Dry-run preview** (số bản ghi thêm/gỡ từng bảng).
  3. Nhập chính xác `KHOI PHUC` để xác nhận.
  4. Hệ thống tự động lưu 1 bản `PRE_RESTORE_AUTO` vào bảng `BackupSnapshot` **trước** khi bắt đầu transaction khôi phục; nếu xảy ra bất kỳ lỗi nào, toàn bộ transaction tự **rollback** giữ nguyên dữ liệu cũ.
  5. Bảng `AuditLog` được giữ nguyên và ghi thêm sự kiện `BACKUP_RESTORE`.

---

## 6. Kiểm tra chất lượng & Quy tắc an toàn

```bash
npm run test       # Chạy unit test công thức KPI, Bình xét, Thưởng & Backup SHA-256
npm run typecheck  # Kiểm tra TypeScript strict
npm run build      # Build production + ESLint
```

**Cảnh báo vận hành:** Không bao giờ chạy `prisma migrate reset` hoặc `prisma db push --force-reset` trên cơ sở dữ liệu thật. Luôn tạo migration có phiên bản (`npx prisma migrate dev --name <ten_thay_doi>`) ở môi trường dev và triển khai bằng `npx prisma migrate deploy`.
