#!/usr/bin/env bash
# =============================================================================
# Forza Telegram Panel — one-shot server installer
# Tested target: Ubuntu 22.04 / 24.04 (root or sudo)
# Installs Docker, configures .env, builds & runs the full stack permanently.
# =============================================================================
set -euo pipefail

APP_NAME="telegram-forza-panel"
APP_DIR="${APP_DIR:-/opt/${APP_NAME}}"
REPO_URL="${REPO_URL:-}"
BRANCH="${BRANCH:-main}"
COMPOSE="docker compose"

c_info()  { echo -e "\033[1;36m[INFO]\033[0m $*"; }
c_ok()    { echo -e "\033[1;32m[OK]\033[0m $*"; }
c_warn()  { echo -e "\033[1;33m[WARN]\033[0m $*"; }
c_err()   { echo -e "\033[1;31m[ERR]\033[0m $*"; }

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    c_err "این اسکریپت را با root یا sudo اجرا کن:"
    echo "  curl -fsSL <raw-url>/install-server.sh | sudo bash"
    echo "  یا: sudo bash install-server.sh"
    exit 1
  fi
}

detect_os() {
  if [[ -f /etc/os-release ]]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    OS_ID="${ID:-unknown}"
  else
    OS_ID="unknown"
  fi
  c_info "OS: ${OS_ID}"
}

install_prereqs() {
  c_info "نصب پیش‌نیازهای سیستم..."
  export DEBIAN_FRONTEND=noninteractive

  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg git openssl ufw jq rsync
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y curl git openssl firewalld jq
  else
    c_err "فقط apt/dnf پشتیبانی می‌شود. Docker را دستی نصب کن."
    exit 1
  fi
  c_ok "پیش‌نیازهای پایه نصب شد"
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    c_ok "Docker از قبل نصب است: $(docker --version)"
    return
  fi

  c_info "نصب Docker Engine + Compose plugin..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  if ! docker compose version >/dev/null 2>&1; then
    c_err "docker compose در دسترس نیست"
    exit 1
  fi
  c_ok "Docker آماده است"
}

rand_hex() {
  local bytes="${1:-32}"
  openssl rand -hex "${bytes}"
}

# usage: prompt VAR "Label" "default" [optional]
# If 4th arg is "optional", Enter with empty input is allowed (even without default).
prompt() {
  local var="$1" label="$2" def="${3:-}" optional="${4:-}"
  local val=""
  if [[ -n "${def}" ]]; then
    read -r -p "${label} [${def}]: " val || true
    val="${val:-$def}"
  elif [[ "${optional}" == "optional" ]]; then
    read -r -p "${label} (Enter=خالی): " val || true
  else
    while [[ -z "${val}" ]]; do
      read -r -p "${label}: " val || true
    done
  fi
  printf -v "${var}" '%s' "${val}"
}

prepare_app_dir() {
  c_info "آماده‌سازی مسیر اپ: ${APP_DIR}"
  mkdir -p "${APP_DIR}"

  if [[ -f "${APP_DIR}/docker-compose.yml" ]]; then
    c_ok "کد از قبل در ${APP_DIR} هست — بروزرسانی..."
    if [[ -d "${APP_DIR}/.git" ]]; then
      git -C "${APP_DIR}" fetch --all --prune
      git -C "${APP_DIR}" checkout "${BRANCH}"
      git -C "${APP_DIR}" pull --ff-only origin "${BRANCH}" || true
    fi
  elif [[ -f "./docker-compose.yml" && "$(pwd)" != "${APP_DIR}" ]]; then
    c_info "کپی کد فعلی به ${APP_DIR}"
    rsync -a --exclude '.git' --exclude 'node_modules' --exclude '.next' --exclude 'apps/api/dev.db' ./ "${APP_DIR}/" 2>/dev/null \
      || cp -a ./. "${APP_DIR}/"
  elif [[ -n "${REPO_URL}" ]]; then
    if [[ -d "${APP_DIR}/.git" ]]; then
      git -C "${APP_DIR}" pull --ff-only
    else
      rm -rf "${APP_DIR}"
      git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
    fi
  else
    c_err "کد پروژه پیدا نشد. یا داخل ریپو اجرا کن یا REPO_URL را بده."
    exit 1
  fi
  cd "${APP_DIR}"
  c_ok "کد در $(pwd)"
}

write_env() {
  if [[ -f .env ]]; then
    c_warn ".env موجود است — بکاپ گرفته می‌شود"
    cp .env ".env.bak.$(date +%s)"
  fi

  local server_ip public_url
  server_ip="$(curl -4 -fsS ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
  public_url="http://${server_ip}"

  echo
  c_info "تنظیمات اولیه را وارد کن (Enter = پیش‌فرض)"
  prompt PUBLIC_HOST "آدرس/دامنه عمومی سرور (بدون http)" "${server_ip}"
  prompt WEB_PORT "پورت پنل وب" "3000"
  prompt API_PORT "پورت API" "4000"
  prompt ADMIN_EMAIL "ایمیل ادمین" "admin@forza.local"
  prompt ADMIN_PASSWORD "رمز ادمین" "ChangeMe123!"
  prompt TG_API_ID "Telegram API ID (از my.telegram.org)" ""
  prompt TG_API_HASH "Telegram API HASH" ""
  prompt CF_WORKER_HOSTS "Cloudflare Worker hostname(ها) با کاما" "forza-tg-tunnel.example.workers.dev"
  prompt CF_WORKER_TOKEN "CF Worker token (اختیاری، خالی بگذار اگر نداری)" "" optional

  PUBLIC_BASE="http://${PUBLIC_HOST}"
  if [[ "${WEB_PORT}" != "80" ]]; then
    PUBLIC_BASE="http://${PUBLIC_HOST}:${WEB_PORT}"
  fi
  API_PUBLIC="http://${PUBLIC_HOST}:${API_PORT}"

  JWT_SECRET="$(rand_hex 32)"
  SESSION_ENCRYPTION_KEY="$(rand_hex 32)"
  POSTGRES_PASSWORD="$(rand_hex 12)"

  cat > .env <<EOF
NODE_ENV=production
TZ=UTC

WEB_URL=${PUBLIC_BASE}
API_URL=${API_PUBLIC}
NEXT_PUBLIC_API_URL=${API_PUBLIC}

JWT_SECRET=${JWT_SECRET}
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}

POSTGRES_USER=forza
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
POSTGRES_DB=forza
DATABASE_URL=postgresql://forza:${POSTGRES_PASSWORD}@postgres:5432/forza?schema=public
REDIS_URL=redis://redis:6379

SESSION_ENCRYPTION_KEY=${SESSION_ENCRYPTION_KEY}

TG_API_ID=${TG_API_ID}
TG_API_HASH=${TG_API_HASH}

CF_WORKER_HOSTS=${CF_WORKER_HOSTS}
CF_WORKER_TOKEN=${CF_WORKER_TOKEN}

SOCKS_HOST=0.0.0.0
SOCKS_PORT=1080
BRIDGE_REQUIRE_CF=true

DEFAULT_INVITE_DELAY_MS=25000
DEFAULT_SCRAPE_DELAY_MS=4000
DEFAULT_DAILY_INVITE_CAP=20
DEFAULT_HOURLY_INVITE_CAP=5
FLOOD_SLEEP_THRESHOLD=25

API_PORT=${API_PORT}
WEB_PORT=${WEB_PORT}
EOF

  # sync compose postgres password
  if grep -q "POSTGRES_PASSWORD: forza" docker-compose.yml 2>/dev/null; then
    c_info "همگام‌سازی رمز Postgres در docker-compose از .env"
  fi

  chmod 600 .env
  c_ok ".env ساخته شد"
}

patch_compose_for_secrets() {
  # Make compose read postgres password from env for security
  cat > docker-compose.override.yml <<'EOF'
services:
  postgres:
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-forza}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-forza}
      POSTGRES_DB: ${POSTGRES_DB:-forza}
    ports:
      - "127.0.0.1:5432:5432"

  redis:
    ports:
      - "127.0.0.1:6379:6379"

  api:
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER:-forza}:${POSTGRES_PASSWORD:-forza}@postgres:5432/${POSTGRES_DB:-forza}?schema=public
      REDIS_URL: redis://redis:6379
      API_PORT: ${API_PORT:-4000}
    ports:
      - "${API_PORT:-4000}:4000"

  session-worker:
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER:-forza}:${POSTGRES_PASSWORD:-forza}@postgres:5432/${POSTGRES_DB:-forza}?schema=public
      REDIS_URL: redis://redis:6379

  web:
    build:
      args:
        NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL}
    environment:
      NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL}
    ports:
      - "${WEB_PORT:-3000}:3000"

  socks-bridge:
    ports:
      - "127.0.0.1:1080:1080"
EOF
  c_ok "docker-compose.override.yml نوشته شد"
}

open_firewall() {
  if command -v ufw >/dev/null 2>&1; then
    c_info "باز کردن پورت‌ها در UFW..."
    ufw allow OpenSSH >/dev/null 2>&1 || true
    ufw allow "${WEB_PORT}/tcp" >/dev/null 2>&1 || true
    ufw allow "${API_PORT}/tcp" >/dev/null 2>&1 || true
    ufw --force enable >/dev/null 2>&1 || true
    c_ok "فایروال تنظیم شد"
  fi
}

start_stack() {
  c_info "بیلد و اجرای دائمی استک (restart: unless-stopped)..."
  ${COMPOSE} pull || true
  ${COMPOSE} up -d --build
  c_ok "کانتینرها بالا آمدند"
}

wait_healthy() {
  c_info "منتظر آماده‌شدن API..."
  local i
  for i in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:${API_PORT}/api/health" >/dev/null 2>&1; then
      c_ok "API سالم است"
      return 0
    fi
    sleep 3
  done
  c_warn "API هنوز ready نشده — لاگ را چک کن: docker compose logs -f api"
}

install_systemd_helper() {
  # Extra safety: ensure compose stack comes back after reboot even if docker plugin hiccups
  cat > /etc/systemd/system/${APP_NAME}.service <<EOF
[Unit]
Description=Forza Telegram Panel (Docker Compose)
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/docker compose up -d
ExecStop=/usr/bin/docker compose down
TimeoutStartSec=0

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable "${APP_NAME}.service"
  c_ok "systemd unit ${APP_NAME}.service فعال شد"
}

print_summary() {
  echo
  echo "============================================================"
  c_ok "نصب تمام شد"
  echo "پنل:      http://${PUBLIC_HOST}:${WEB_PORT}"
  echo "API:      http://${PUBLIC_HOST}:${API_PORT}/api/health"
  echo "ایمیل:    ${ADMIN_EMAIL}"
  echo "رمز:      ${ADMIN_PASSWORD}"
  echo
  echo "مدیریت:"
  echo "  cd ${APP_DIR}"
  echo "  docker compose ps"
  echo "  docker compose logs -f"
  echo "  docker compose restart"
  echo
  echo "مهم:"
  echo "  1) TG_API_ID / TG_API_HASH را از my.telegram.org درست وارد کرده باشی"
  echo "  2) Cloudflare Worker را دیپلوی کن و CF_WORKER_HOSTS را در .env بگذار"
  echo "     cd ${APP_DIR}/workers/cf-tg-tunnel && npx wrangler deploy"
  echo "  3) بعد از تغییر .env: docker compose up -d --build"
  echo "============================================================"
}

main() {
  need_root
  detect_os
  install_prereqs
  install_docker
  prepare_app_dir
  write_env
  patch_compose_for_secrets
  open_firewall
  start_stack
  wait_healthy
  install_systemd_helper
  print_summary
}

main "$@"
