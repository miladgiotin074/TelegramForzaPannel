#!/usr/bin/env bash
# =============================================================================
# Forza Telegram Panel — one-shot server installer
# Tested target: Ubuntu 22.04 / 24.04 (root or sudo)
# Installs Docker, configures .env, builds & runs the full stack permanently.
# =============================================================================
set -euo pipefail

APP_NAME="telegram-forza-panel"
APP_DIR="${APP_DIR:-/opt/${APP_NAME}}"
REPO_URL="${REPO_URL:-https://github.com/miladgiotin074/TelegramForzaPannel.git}"
BRANCH="${BRANCH:-main}"
COMPOSE="docker compose"
FORZA_INSTALLER_REEXEC="${FORZA_INSTALLER_REEXEC:-0}"

c_info()  { echo -e "\033[1;36m[INFO]\033[0m $*"; }
c_ok()    { echo -e "\033[1;32m[OK]\033[0m $*"; }
c_warn()  { echo -e "\033[1;33m[WARN]\033[0m $*"; }
c_err()   { echo -e "\033[1;31m[ERR]\033[0m $*"; }

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    c_err "Run this script as root or with sudo:"
    echo "  sudo bash install-server.sh"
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
  c_info "Installing system prerequisites..."
  export DEBIAN_FRONTEND=noninteractive

  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg git openssl ufw jq rsync
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y curl git openssl firewalld jq rsync
  else
    c_err "Only apt/dnf are supported. Install Docker manually."
    exit 1
  fi
  c_ok "Base packages installed"
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    c_ok "Docker already installed: $(docker --version)"
    return
  fi

  c_info "Installing Docker Engine + Compose plugin..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  if ! docker compose version >/dev/null 2>&1; then
    c_err "docker compose is not available"
    exit 1
  fi
  c_ok "Docker is ready"
}

rand_hex() {
  local bytes="${1:-32}"
  openssl rand -hex "${bytes}"
}

# usage: prompt VAR "Label" "default"
# Always allows empty Enter when a default is provided (including default "-").
prompt() {
  local var="$1" label="$2" def="${3-}"
  local val=""
  if [[ "${#}" -ge 3 ]]; then
    # default provided (may be empty string)
    if [[ -n "${def}" ]]; then
      read -r -p "${label} [${def}]: " val || true
      val="${val:-$def}"
    else
      read -r -p "${label} (Enter=skip): " val || true
    fi
  else
    while [[ -z "${val}" ]]; do
      read -r -p "${label}: " val || true
    done
  fi
  printf -v "${var}" '%s' "${val}"
}

maybe_reexec_latest() {
  local latest="${APP_DIR}/install-server.sh"
  if [[ "${FORZA_INSTALLER_REEXEC}" == "1" ]]; then
    return 0
  fi
  if [[ -f "${latest}" ]]; then
    if ! cmp -s "${BASH_SOURCE[0]}" "${latest}" 2>/dev/null; then
      c_info "Newer installer found — re-running updated script"
      FORZA_INSTALLER_REEXEC=1 exec bash "${latest}" "$@"
    fi
  fi
}

prepare_app_dir() {
  c_info "Preparing app directory: ${APP_DIR}"
  mkdir -p "${APP_DIR}"

  if [[ -f "${APP_DIR}/docker-compose.yml" ]]; then
    c_ok "Code already exists in ${APP_DIR} — updating..."
    if [[ -d "${APP_DIR}/.git" ]]; then
      git -C "${APP_DIR}" fetch --all --prune
      git -C "${APP_DIR}" checkout "${BRANCH}"
      git -C "${APP_DIR}" pull --ff-only origin "${BRANCH}" || true
    fi
  elif [[ -f "./docker-compose.yml" && "$(pwd)" != "${APP_DIR}" ]]; then
    c_info "Copying current code to ${APP_DIR}"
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
    c_err "Project code not found. Run inside the repo or set REPO_URL."
    exit 1
  fi
  cd "${APP_DIR}"
  c_ok "Code path: $(pwd)"
}

load_env_file() {
  local file="${1:-.env}"
  [[ -f "${file}" ]] || return 1
  # shellcheck disable=SC1090
  set -a
  # shellcheck disable=SC1091
  source "${file}"
  set +a
  PUBLIC_HOST="${PUBLIC_HOST:-}"
  if [[ -z "${PUBLIC_HOST}" && -n "${WEB_URL:-}" ]]; then
    PUBLIC_HOST="$(echo "${WEB_URL}" | sed -E 's#^https?://##' | cut -d: -f1 | cut -d/ -f1)"
  fi
  WEB_PORT="${WEB_PORT:-3000}"
  API_PORT="${API_PORT:-4000}"
  ADMIN_EMAIL="${ADMIN_EMAIL:-admin@forza.local}"
  ADMIN_PASSWORD="${ADMIN_PASSWORD:-ChangeMe123!}"
}

write_env() {
  if [[ -f .env ]]; then
    local keep="Y"
    c_warn ".env already exists"
    prompt keep "Keep existing .env (recommended; avoids Postgres password mismatch) [Y/n]" "Y"
    if [[ "${keep}" =~ ^[Yy]$ ]]; then
      load_env_file .env
      c_ok "Keeping existing .env"
      return 0
    fi
    c_warn "Backing up .env and writing a new one"
    cp .env ".env.bak.$(date +%s)"
  fi

  local server_ip
  server_ip="$(curl -4 -fsS ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"

  # Reuse prior DB password if volume may already be initialized
  local old_pg_pass=""
  old_pg_pass="$(grep -Eh '^POSTGRES_PASSWORD=' .env.bak.* 2>/dev/null | tail -1 | cut -d= -f2- || true)"

  echo
  c_info "Enter initial settings (Enter = default)"
  prompt PUBLIC_HOST "Public server IP/domain (no http)" "${server_ip}"
  prompt WEB_PORT "Web panel port" "3000"
  prompt API_PORT "API port" "4000"
  prompt ADMIN_EMAIL "Admin email" "admin@forza.local"
  prompt ADMIN_PASSWORD "Admin password" "ChangeMe123!"
  prompt TG_API_ID "Telegram API ID (from my.telegram.org)"
  prompt TG_API_HASH "Telegram API HASH"
  prompt CF_WORKER_HOSTS "Cloudflare Worker hostname(s), comma-separated" "proxy.miladgiotin074.workers.dev"
  # Use "-" default so Enter always advances (even on older installer logic)
  prompt CF_WORKER_TOKEN "CF Worker token (optional, Enter to skip)" "-"
  if [[ "${CF_WORKER_TOKEN}" == "-" ]]; then
    CF_WORKER_TOKEN=""
  fi

  PUBLIC_BASE="http://${PUBLIC_HOST}"
  if [[ "${WEB_PORT}" != "80" ]]; then
    PUBLIC_BASE="http://${PUBLIC_HOST}:${WEB_PORT}"
  fi
  API_PUBLIC="http://${PUBLIC_HOST}:${API_PORT}"

  JWT_SECRET="$(rand_hex 32)"
  SESSION_ENCRYPTION_KEY="$(rand_hex 32)"
  if [[ -n "${old_pg_pass}" ]]; then
    POSTGRES_PASSWORD="${old_pg_pass}"
    c_info "Reusing previous POSTGRES_PASSWORD so existing DB volume still works"
  else
    POSTGRES_PASSWORD="$(rand_hex 12)"
  fi

  cat > .env <<EOF
NODE_ENV=production
TZ=UTC

WEB_URL=${PUBLIC_BASE}
API_URL=${API_PUBLIC}
# Empty => browser same-origin /api via Next rewrite (avoids CORS)
NEXT_PUBLIC_API_URL=
API_INTERNAL_URL=http://api:4000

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

  chmod 600 .env
  c_ok ".env created"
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
    # Keep Postgres/Redis internal-only so host:5432/6379 conflicts never break install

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
        NEXT_PUBLIC_API_URL: ""
        API_INTERNAL_URL: http://api:4000
    environment:
      API_INTERNAL_URL: http://api:4000
    ports:
      - "${WEB_PORT:-3000}:3000"

  # socks-bridge stays internal-only (no host:1080) to avoid port clashes
EOF
  c_ok "docker-compose.override.yml written"
}

open_firewall() {
  if command -v ufw >/dev/null 2>&1; then
    c_info "Opening ports in UFW..."
    ufw allow OpenSSH >/dev/null 2>&1 || true
    ufw allow "${WEB_PORT}/tcp" >/dev/null 2>&1 || true
    ufw allow "${API_PORT}/tcp" >/dev/null 2>&1 || true
    ufw --force enable >/dev/null 2>&1 || true
    c_ok "Firewall configured"
  fi
}

start_stack() {
  c_info "Building and starting stack permanently (restart: unless-stopped)..."
  ${COMPOSE} pull || true
  ${COMPOSE} up -d --build
  c_ok "Containers are up"
}

wait_healthy() {
  c_info "Waiting for API health on :${API_PORT} (up to ~3 min)..."
  local i
  for i in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:${API_PORT}/api/health" >/dev/null 2>&1; then
      c_ok "API is healthy"
      return 0
    fi
    if (( i % 10 == 0 )); then
      c_info "Still waiting... (${i}/60) — last api logs:"
      ${COMPOSE} logs api --tail 20 2>/dev/null || true
    fi
    sleep 3
  done
  c_warn "API is not ready yet. Recent logs:"
  ${COMPOSE} ps || true
  ${COMPOSE} logs api --tail 80 || true
  c_warn "If you see Postgres auth errors, reset DB volume then restart:"
  echo "  docker compose down"
  echo "  docker volume rm telegram-forza-panel_pgdata"
  echo "  docker compose up -d"
}

install_systemd_helper() {
  # Extra safety: ensure compose stack comes back after reboot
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
  c_ok "systemd unit ${APP_NAME}.service enabled"
}

print_summary() {
  echo
  echo "============================================================"
  c_ok "Install complete"
  echo "Panel:    http://${PUBLIC_HOST}:${WEB_PORT}"
  echo "API:      http://${PUBLIC_HOST}:${API_PORT}/api/health"
  echo "Email:    ${ADMIN_EMAIL}"
  echo "Password: ${ADMIN_PASSWORD}"
  echo
  echo "Manage:"
  echo "  cd ${APP_DIR}"
  echo "  docker compose ps"
  echo "  docker compose logs -f"
  echo "  docker compose restart"
  echo
  echo "Important:"
  echo "  1) Make sure TG_API_ID / TG_API_HASH from my.telegram.org are correct"
  echo "  2) Deploy Cloudflare Worker and set CF_WORKER_HOSTS in .env"
  echo "     cd ${APP_DIR}/workers/cf-tg-tunnel && npx wrangler deploy"
  echo "  3) After changing .env: docker compose up -d --build"
  echo "============================================================"
}

main() {
  need_root
  detect_os
  install_prereqs
  install_docker
  prepare_app_dir
  maybe_reexec_latest "$@"
  write_env
  patch_compose_for_secrets
  open_firewall
  start_stack
  wait_healthy
  install_systemd_helper
  print_summary
}

main "$@"
