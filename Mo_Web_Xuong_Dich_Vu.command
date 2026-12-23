#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

SCRATCH_DIR="/Users/tuelinh/.gemini/antigravity/brain/5a834a79-23fd-48ae-80d1-77840273fab7/scratch"
export PATH="$PWD/.local-runtime/node/bin:$SCRATCH_DIR/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

if ! command -v node >/dev/null 2>&1; then
  echo "Lỗi: Không tìm thấy Node.js. Vui lòng cài Node.js 20+ (https://nodejs.org) rồi chạy lại."
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

PORT="${PORT:-3000}"
URL="http://127.0.0.1:${PORT}"

if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
  echo "Hệ thống đang chạy sẵn tại ${URL} — đang mở trình duyệt..."
  open "${URL}"
  exit 0
fi

# Khởi tạo bảng & dữ liệu mẫu lần đầu nếu DB trống
node scripts/ensure-seeded.mjs

if [ ! -f ".next/BUILD_ID" ]; then
  echo "Chưa có bản build — đang biên dịch lần đầu..."
  NEXT_TELEMETRY_DISABLED=1 npm run build
fi

LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
echo "=========================================================="
echo "  Xưởng Dịch vụ Ô tô Đông Nam — Tay nghề, KPI & Thưởng"
echo "  Máy này : ${URL}"
if [ -n "$LAN_IP" ]; then
  echo "  Mạng LAN: http://${LAN_IP}:${PORT}"
fi
echo "  Dữ liệu : data/xuong_dich_vu.db"
echo "  (Giữ cửa sổ này mở khi đang dùng; nhấn Ctrl+C để tắt)"
echo "=========================================================="

(
  for _ in $(seq 1 30); do
    if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
      open "${URL}"
      break
    fi
    sleep 0.5
  done
) &

COOKIE_SECURE="${COOKIE_SECURE:-false}" NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next start -H :: -p "$PORT"
