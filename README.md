# OurMoney — Ứng dụng quản lý tài chính gia đình (Full-stack)

Ứng dụng quản lý thu chi thời gian thực dành cho hai vợ chồng, xây dựng với **React + TypeScript + Tailwind CSS + Supabase (Auth, PostgreSQL, RLS, Realtime)**.

## 1. Cấu trúc thư mục
- `supabase/migrations/001_initial_schema.sql`: Toàn bộ 9 bảng PostgreSQL (`users`, `families`, `family_members`, `transactions`, `categories`, `transaction_history`, `monthly_reports`, `budgets`, `recurring_transactions`), kiểu tiền `BIGINT` (VNĐ nguyên), Trigger audit log, RLS bảo mật gia đình, hàm seed 10 nhóm chi tiêu mặc định và bật Realtime.
- `src/types/database.ts`: TypeScript interfaces khớp 1-1 với schema PostgreSQL.
- `src/lib/supabase.ts`: Khởi tạo Supabase client & hook đồng bộ Realtime giữa 2 điện thoại.
- `src/lib/finance.ts`: Hàm tính toán tài chính chính xác (số nguyên VNĐ, loại trừ chuyển tiền nội bộ khỏi thu/chi gia đình, không cộng trùng).

## 2. Hướng dẫn cài đặt & chạy cục bộ
```bash
npm install
cp .env.example .env
# Điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY vào .env
npm run dev
```

## 3. Triển khai cơ sở dữ liệu lên Supabase
1. Tạo project mới tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor**, dán toàn bộ nội dung `supabase/migrations/001_initial_schema.sql` và bấm **Run**.
3. Vào **Authentication → Providers**, bật đăng nhập Email/Password (hoặc Google).
4. Khi tạo gia đình mới, gọi RPC `SELECT public.seed_default_categories('<FAMILY_UUID>');` để tạo sẵn 10 nhóm chi tiêu + nhóm thu nhập mặc định.

## 4. Triển khai Frontend lên Vercel / Netlify
1. Push mã nguồn lên GitHub.
2. Kết nối repository trên Vercel hoặc Netlify.
3. Cấu hình Environment Variables: `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`.
4. Hai vợ chồng mở đường dẫn HTTPS trên hai điện thoại, đăng ký 2 tài khoản riêng và dùng chung `invite_code` để liên kết.

## 5. Checklist kiểm thử bắt buộc
- [x] Nhập tiền tiếng Việt: `15 triệu`, `15tr`, `15.000.000`, `500k`, `500 nghìn`, `1,5 triệu`.
- [x] Nhập liệu mơ hồ hoặc thiếu đơn vị -> cảnh báo yêu cầu xác nhận trước khi lưu.
- [x] Chống nhập trùng nhờ `client_request_id` (unique index) + cảnh báo trùng trên UI.
- [x] Chuyển tiền nội bộ (`type = 'transfer'`) tách riêng, không cộng vào thu/chi gia đình.
- [x] Người ngoài gia đình bị chặn hoàn toàn bởi chính sách RLS (`is_family_member`).
- [x] Mọi thay đổi giao dịch đều lưu nhật ký vào bảng `transaction_history`.
