#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MDF — Actualizador seguro desde GitHub sin pérdida de datos
# Conserva MariaDB, /etc/mdf/config.php y /var/lib/mdf/uploads
# ==============================================================================

APP_DIR="/var/www/mdf"
STORAGE_DIR="/var/lib/mdf/uploads"
CONFIG_DIR="/etc/mdf"
CONFIG_FILE="${CONFIG_DIR}/config.php"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ ${EUID} -ne 0 ]]; then
  echo "[ERROR] Ejecuta este actualizador como root o con sudo: sudo bash update.sh" >&2
  exit 1
fi

if [[ ! -f "${CONFIG_FILE}" ]]; then
  echo "[ERROR] MDF no parece estar instalado (${CONFIG_FILE} no existe). Ejecuta primero: sudo bash install.sh" >&2
  exit 1
fi

REPO_DIR="${SCRIPT_DIR}"
if [[ ! -d "${REPO_DIR}/.git" && -f "${CONFIG_DIR}/repo_path" ]]; then
  REPO_DIR="$(cat "${CONFIG_DIR}/repo_path")"
fi

if [[ ! -d "${REPO_DIR}/.git" ]]; then
  echo "[ERROR] No se encontró un repositorio Git válido en ${REPO_DIR}." >&2
  exit 1
fi

echo "======================================================================"
echo " MDF — Actualización segura desde Git (${REPO_DIR})"
echo "======================================================================"

echo "[1/5] Descargando últimos cambios desde GitHub..."
cd "${REPO_DIR}"
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "[ERROR] Hay cambios locales sin confirmar en ${REPO_DIR}. Límpialos antes de actualizar." >&2
  exit 1
fi
git fetch --all --prune
git pull --ff-only

SRC_PHP_DIR="${REPO_DIR}/ubuntu-server-php"
if [[ ! -d "${SRC_PHP_DIR}/public" ]]; then
  echo "[ERROR] No se encuentra ${SRC_PHP_DIR}/public tras actualizar." >&2
  exit 1
fi

echo "[2/5] Sincronizando archivos de la aplicación en ${APP_DIR}..."
rsync -a --delete \
  --exclude='uploads' \
  "${SRC_PHP_DIR}/" "${APP_DIR}/"

echo "[3/5] Reaplicando permisos mínimos (código solo lectura para www-data)..."
chown -R root:www-data "${APP_DIR}"
find "${APP_DIR}" -type d -exec chmod 750 {} +
find "${APP_DIR}" -type f -exec chmod 640 {} +

chown -R www-data:www-data "${STORAGE_DIR}"
chmod 750 "${STORAGE_DIR}"
chown root:www-data "${CONFIG_FILE}"
chmod 640 "${CONFIG_FILE}"

echo "[4/5] Ejecutando migraciones idempotentes en MariaDB..."
php "${APP_DIR}/migrations/migrate.php"

cat > /etc/cron.d/mdf-reminders <<'CRON_EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
30 8 * * * www-data php /var/www/mdf/cli/send_reminders.php >/dev/null 2>&1
CRON_EOF
chmod 644 /etc/cron.d/mdf-reminders
chown root:root /etc/cron.d/mdf-reminders

echo "[5/5] Validando y recargando Apache2..."
apache2ctl configtest
systemctl reload apache2

SERVER_IP="$(php -r '$c = require $argv[1]; echo $c["app"]["server_ip"] ?? "192.168.1.7";' "${CONFIG_FILE}")"
API_CHECK="$(curl -fsS -H "Host: ${SERVER_IP}" "http://127.0.0.1/api/auth/status" || true)"

echo ""
echo "======================================================================"
echo " ACTUALIZACIÓN COMPLETADA SIN PÉRDIDA DE DATOS"
echo "======================================================================"
echo " Versión Git actual: $(git rev-parse --short HEAD)"
echo " Estado API local:   ${API_CHECK}"
echo " URL:                http://${SERVER_IP}/"
echo "======================================================================"
