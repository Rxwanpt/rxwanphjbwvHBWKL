# Hướng dẫn Public Web Xưởng Dịch vụ Đông Nam (0đ, tắt máy vẫn chạy 24/7)

Đồng bộ **100% quy trình triển khai của Web Quản trị Nhân sự và Web Quản lý Kho** (dùng chung tài khoản **GitHub + Turso + Render** sẵn có của bạn, không cần tạo thêm tài khoản mới):
- **Chạy trên máy Mac:** dữ liệu tự lưu tại `data/xuong_dich_vu.db` (không cần PostgreSQL).
- **Chạy trên Render + Turso:** dữ liệu tự lưu vĩnh viễn trên **Turso Cloud SQLite** (tắt máy tính hay Render ngủ vẫn còn nguyên 100%).

*(Lưu ý giống Web Nhân sự: ở gói Render Free, nếu 15 phút không ai mở web, Render sẽ tạm ngủ — lần mở lại chờ 30–50 giây để web tỉnh dậy, dữ liệu vẫn nguyên vẹn 100%.)*

---

## Bước 1: Đẩy code lên GitHub (dùng chung tài khoản GitHub của Web Nhân sự)

*(Thư mục dự án đã được khởi tạo Git sẵn và tự bỏ qua `node_modules`, `.next`, `.env`, `data`, `backups`.)*

1. Vào https://github.com → đăng nhập tài khoản GitHub.
2. Bấm dấu **+** góc phải → **New repository** → đặt tên `dong-nam-tay-nghe` → chọn **Private** → **Create repository** *(không tick thêm README)*.
3. Mở **Terminal** trên máy Mac, dán 3 dòng sau (thay `TEN_GITHUB` bằng tên tài khoản GitHub của bạn):

```bash
cd "/Users/tuelinh/Desktop/TAY NGHỀ"
git remote add origin https://github.com/TEN_GITHUB/dong-nam-tay-nghe.git
git push -u origin main
```

---

## Bước 2: Tạo Database trên Turso (0đ — dùng chung tài khoản Turso của Web Nhân sự)

1. Vào https://turso.tech → vào mục **Databases** → bấm **Create Database**.
2. Đặt tên `xuong-dong-nam` → chọn region gần nhất (**Singapore** hoặc **Tokyo**) → **Create**.
3. Bấm **Create Token** / **Generate Token** (chọn *No Expiration*, quyền *Read & Write*) để lấy 2 thông tin quen thuộc:
   - `TURSO_DATABASE_URL`: dòng dạng `libsql://xuong-dong-nam-....turso.io`
   - `TURSO_AUTH_TOKEN`: chuỗi ký tự dài

---

## Bước 3: Bật web trên Render (0đ — dùng chung tài khoản Render của Web Nhân sự)

1. Vào https://dashboard.render.com → đăng nhập bằng GitHub.
2. Bấm **New +** → **Blueprint** → chọn repo `dong-nam-tay-nghe` → **Connect**.
3. Render tự đọc file `render.yaml` và hỏi đúng 2 ô quen thuộc:
   - **`TURSO_DATABASE_URL`**: dán link `libsql://...` ở Bước 2
   - **`TURSO_AUTH_TOKEN`**: dán token ở Bước 2
4. Bấm **Deploy Blueprint** / **Apply**, đợi khoảng 3–4 phút. Khi khởi động lần đầu trên Turso trống, hệ thống **tự tạo đủ toàn bộ bảng dữ liệu và tự nạp sạch 110 câu hỏi, 51 kỹ năng, 4 bộ KPI 100%, 6 JD**.
5. Xong! Lấy link `https://dong-nam-tay-nghe.onrender.com` gửi cho cả xưởng mở trên điện thoại và máy tính 24/7.

---

## Cách 2: Lấy link nhanh từ máy Mac (Cloudflare Tunnel — 0đ)
1. Bấm đúp [Mo_Web_Xuong_Dich_Vu.command](Mo_Web_Xuong_Dich_Vu.command) (cổng `3000`).
2. Mở Terminal, chạy:
   ```bash
   cloudflared tunnel --url http://127.0.0.1:3000
   ```
3. Gửi link `https://....trycloudflare.com` cho anh em dùng ngay (tắt máy Mac là link tạm tắt).
