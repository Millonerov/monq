#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_DOMAIN="monqservice.duckdns.org"

echo "=============================================="
echo "  Monq VPS Auto-Setup (Ubuntu 24.04 LTS)"
echo "=============================================="

if [ "$(id -u)" -ne 0 ]; then
  echo "Ошибка: запустите скрипт от имени root:"
  echo "  sudo bash setup-vps.sh"
  exit 1
fi

cd "$APP_DIR"

echo ""
echo "[1/6] Проверка файла подкачки (swap 2 GB)..."
if [ -z "$(swapon --show --noheadings)" ]; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  echo "Swap 2 GB подключён."
else
  echo "Swap уже активен, пропускаем."
fi

echo ""
echo "[2/6] Установка системных пакетов, Node.js 22, PM2 и Caddy..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [ "${NODE_MAJOR:-0}" -ge 22 ]; then
    NEED_NODE=0
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "Node.js: $(node -v)"

if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2 --no-audit --no-fund
fi
echo "PM2: $(pm2 -v)"

if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi
echo "Caddy: $(caddy version)"

echo ""
echo "[3/6] Настройка .env (домен, бот, промокод и Platega)..."
DOMAIN="$DEFAULT_DOMAIN"
BOT_TOKEN_VAL=""
PROMO_VAL=""
PLATEGA_MERCHANT_VAL=""
PLATEGA_SECRET_VAL=""

if [ -f "$APP_DIR/.env" ]; then
  EXISTING_URL="$(grep -E '^BOT_SITE_URL=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
  if [ -n "$EXISTING_URL" ]; then
    DOMAIN="${EXISTING_URL#https://}"
    DOMAIN="${DOMAIN#http://}"
    DOMAIN="${DOMAIN%%/*}"
  fi
  BOT_TOKEN_VAL="$(grep -E '^bottoken=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
  PROMO_VAL="$(grep -E '^promo=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
  PLATEGA_MERCHANT_VAL="$(grep -E '^PLATEGA_MERCHANT_ID=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
  PLATEGA_SECRET_VAL="$(grep -E '^PLATEGA_SECRET=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
fi

if [ -t 0 ] || [ -e /dev/tty ]; then
  read -r -p "Домен для HTTPS [Enter = $DOMAIN]: " INPUT_DOMAIN </dev/tty || true
  if [ -n "${INPUT_DOMAIN:-}" ]; then
    DOMAIN="${INPUT_DOMAIN#https://}"
    DOMAIN="${DOMAIN#http://}"
    DOMAIN="${DOMAIN%%/*}"
  fi

  if [ -z "$BOT_TOKEN_VAL" ]; then
    read -r -p "Вставь токен Telegram бота (из @BotFather): " INPUT_TOKEN </dev/tty || true
    BOT_TOKEN_VAL="${INPUT_TOKEN:-}"
  else
    echo "Токен бота уже найден в .env, оставляем его."
  fi

  if [ -z "$PROMO_VAL" ]; then
    read -r -p "Вставь секретный промокод (или Enter чтобы пропустить): " INPUT_PROMO </dev/tty || true
    PROMO_VAL="${INPUT_PROMO:-}"
  else
    echo "Промокод уже найден в .env, оставляем его."
  fi

  if [ -z "$PLATEGA_MERCHANT_VAL" ]; then
    read -r -p "ID мерчанта Platega (X-MerchantId, или Enter чтобы пропустить): " INPUT_MERCHANT </dev/tty || true
    PLATEGA_MERCHANT_VAL="${INPUT_MERCHANT:-}"
  else
    echo "PLATEGA_MERCHANT_ID уже найден в .env, оставляем его."
  fi

  if [ -z "$PLATEGA_SECRET_VAL" ]; then
    read -r -p "Секретный ключ Platega (X-Secret, или Enter чтобы пропустить): " INPUT_SECRET </dev/tty || true
    PLATEGA_SECRET_VAL="${INPUT_SECRET:-}"
  else
    echo "PLATEGA_SECRET уже найден в .env, оставляем его."
  fi
fi

cat > "$APP_DIR/.env" <<EOF
NODE_ENV=production
PORT=3000
BOT_SITE_URL=https://$DOMAIN
APP_URL=https://$DOMAIN
bottoken=$BOT_TOKEN_VAL
promo=$PROMO_VAL
PLATEGA_MERCHANT_ID=$PLATEGA_MERCHANT_VAL
PLATEGA_SECRET=$PLATEGA_SECRET_VAL
EOF
chmod 600 "$APP_DIR/.env"
echo "Файл $APP_DIR/.env сохранён."

echo ""
echo "[4/6] Установка зависимостей и сборка проекта..."
npm install --no-audit --no-fund
NODE_OPTIONS="--max-old-space-size=1024" npm run build

echo ""
echo "[5/6] Запуск Monq через PM2..."
pm2 delete monq >/dev/null 2>&1 || true
NODE_ENV=production pm2 start "$APP_DIR/api/_server.mjs" --name monq --cwd "$APP_DIR" --update-env
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

echo ""
echo "[6/6] Настройка HTTPS (Caddy) и портов..."
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
    reverse_proxy 127.0.0.1:3000
}
EOF

caddy validate --config /etc/caddy/Caddyfile
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

sleep 2
echo ""
if curl -sf http://127.0.0.1:3000/api/telegram/config >/dev/null; then
  echo "=============================================="
  echo "  ГОТОВО! Monq запущен и работает!"
  echo "  Адрес:   https://$DOMAIN"
  echo "  Webhook: https://$DOMAIN/api/payment/platega/webhook"
  echo "  Полезные команды:"
  echo "    pm2 logs monq     - смотреть логи сервера"
  echo "    pm2 restart monq  - перезапустить сервер"
  echo "=============================================="
else
  echo "Внимание: локальный сервер ещё стартует или возникла ошибка."
  echo "Проверь логи командой: pm2 logs monq --lines 50"
fi
