#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MDF — Instalador nativo idempotente para Ubuntu Server 26.04 LTS (y 24.04/22.04)
# Stack: Apache2 + PHP (8.5 / estable) + MariaDB + Git (SIN Docker)
# Red local: http://192.168.1.7/
# ==============================================================================

SERVER_IP="192.168.1.7"
APP_DIR="/var/www/mdf"
STORAGE_DIR="/var/lib/mdf/uploads"
CONFIG_DIR="/etc/mdf"
CONFIG_FILE="${CONFIG_DIR}/config.php"
APACHE_CONF="/etc/apache2/sites-available/mdf.conf"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_PHP_DIR="${SCRIPT_DIR}/ubuntu-server-php"

if [[ ${EUID} -ne 0 ]]; then
  echo "[ERROR] Ejecuta este instalador como root o con sudo: sudo bash install.sh" >&2
  exit 1
fi

if [[ ! -d "${SRC_PHP_DIR}/public" || ! -f "${SRC_PHP_DIR}/schema.sql" ]]; then
  echo "[ERROR] No se encuentra el directorio ${SRC_PHP_DIR}. Ejecuta install.sh desde la raíz del repositorio MDF." >&2
  exit 1
fi

echo "======================================================================"
echo " MDF — Instalación nativa en Ubuntu Server (Apache2 + PHP + MariaDB)"
echo "======================================================================"

echo "[1/9] Comprobando compatibilidad del sistema operativo..."
if [[ ! -r /etc/os-release ]]; then
  echo "[ERROR] No se pudo leer /etc/os-release." >&2
  exit 1
fi
# shellcheck disable=SC1091
source /etc/os-release
if [[ "${ID:-}" != "ubuntu" ]]; then
  echo "[ERROR] Sistema no compatible (${ID:-desconocido}). Se requiere Ubuntu Server." >&2
  exit 1
fi
UBUNTU_MAJOR="${VERSION_ID%%.*}"
if [[ -z "${UBUNTU_MAJOR}" || "${UBUNTU_MAJOR}" -lt 22 ]]; then
  echo "[ERROR] Se requiere Ubuntu Server 22.04 LTS o superior (recomendado 26.04 LTS). Detectado: ${VERSION_ID:-desconocido}" >&2
  exit 1
fi
echo "      -> Sistema detectado: ${PRETTY_NAME}"

echo "[2/9] Actualizando repositorios e instalando Apache2, PHP, MariaDB y Git..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y \
  apache2 \
  mariadb-server \
  php \
  libapache2-mod-php \
  php-common \
  php-mysql \
  php-mbstring \
  php-gd \
  php-xml \
  php-curl \
  php-zip \
  git \
  openssl \
  curl \
  rsync

PHP_VERSION="$(php -r 'echo PHP_MAJOR_VERSION . "." . PHP_MINOR_VERSION;')"
echo "      -> PHP instalado: $(php -r 'echo PHP_VERSION;')"

echo "[3/9] Configurando límites seguros de PHP para Apache2..."
PHP_INI_DIR="/etc/php/${PHP_VERSION}/apache2/conf.d"
if [[ -d "${PHP_INI_DIR}" ]]; then
  cat > "${PHP_INI_DIR}/99-mdf.ini" <<'INI_EOF'
; Configuración PHP endurecida para MDF
expose_php = Off
upload_max_filesize = 20M
post_max_size = 24M
max_execution_time = 60
memory_limit = 256M
session.cookie_httponly = 1
session.use_strict_mode = 1
INI_EOF
fi

echo "[4/9] Habilitando y arrancando MariaDB y Apache2..."
systemctl enable --now mariadb
systemctl enable --now apache2

echo "[5/9] Configurando credenciales privadas (/etc/mdf/config.php) y base de datos..."
mkdir -p "${CONFIG_DIR}"
chown root:www-data "${CONFIG_DIR}"
chmod 750 "${CONFIG_DIR}"

if [[ -f "${CONFIG_FILE}" ]]; then
  echo "      -> Configuración existente detectada en ${CONFIG_FILE}. Se conservan credenciales y datos."
  DB_NAME="$(php -r '$c = require $argv[1]; echo $c["db"]["name"] ?? "mdf_db";' "${CONFIG_FILE}")"
  DB_USER="$(php -r '$c = require $argv[1]; echo $c["db"]["user"] ?? "mdf_user";' "${CONFIG_FILE}")"
  DB_PASS="$(php -r '$c = require $argv[1]; echo $c["db"]["pass"] ?? "";' "${CONFIG_FILE}")"
  if [[ -z "${DB_PASS}" ]]; then
    echo "[ERROR] ${CONFIG_FILE} existe pero no contiene db.pass válido. Revisa el archivo manualmente." >&2
    exit 1
  fi
else
  DB_NAME="mdf_db"
  DB_USER="mdf_user"
  DB_PASS="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 28)"

  cat > "${CONFIG_FILE}" <<CFG_EOF
<?php
declare(strict_types=1);

return [
    'db' => [
        'host'    => '127.0.0.1',
        'port'    => '3306',
        'name'    => '${DB_NAME}',
        'user'    => '${DB_USER}',
        'pass'    => '${DB_PASS}',
        'charset' => 'utf8mb4',
    ],
    'storage' => [
        'uploads_dir'    => '${STORAGE_DIR}',
        'max_file_bytes' => 15 * 1024 * 1024,
    ],
    'app' => [
        'server_ip' => '${SERVER_IP}',
    ],
];
CFG_EOF
  chown root:www-data "${CONFIG_FILE}"
  chmod 640 "${CONFIG_FILE}"
  echo "      -> Archivo ${CONFIG_FILE} generado con contraseña aleatoria segura."
fi

# Crear BD y usuario de forma idempotente (sin sobrescribir contraseña si el usuario ya existe)
mysql -u root <<MYSQL_EOF
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
MYSQL_EOF

echo "[6/9] Desplegando aplicación MDF en ${APP_DIR} y almacenamiento privado en ${STORAGE_DIR}..."
mkdir -p "${APP_DIR}" "${STORAGE_DIR}"

rsync -a --delete \
  --exclude='uploads' \
  "${SRC_PHP_DIR}/" "${APP_DIR}/"

# Almacenamiento privado fuera de DocumentRoot (www-data solo escribe aquí)
chown -R www-data:www-data "${STORAGE_DIR}"
chmod 750 "${STORAGE_DIR}"

# Código de aplicación protegido contra modificación por www-data
chown -R root:www-data "${APP_DIR}"
find "${APP_DIR}" -type d -exec chmod 750 {} +
find "${APP_DIR}" -type f -exec chmod 640 {} +

# Registrar directorio fuente del repositorio para update.sh
printf '%s\n' "${SCRIPT_DIR}" > "${CONFIG_DIR}/repo_path"
chmod 640 "${CONFIG_DIR}/repo_path"
chown root:root "${CONFIG_DIR}/repo_path"

echo "[7/9] Aplicando esquema y migraciones idempotentes de MariaDB..."
mysql -u root "${DB_NAME}" < "${APP_DIR}/schema.sql"
php "${APP_DIR}/migrations/migrate.php"

echo "[7b/9] Configurando tarea automática diaria de recordatorios SMTP..."
cat > /etc/cron.d/mdf-reminders <<'CRON_EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
30 8 * * * www-data php /var/www/mdf/cli/send_reminders.php >/dev/null 2>&1
CRON_EOF
chmod 644 /etc/cron.d/mdf-reminders
chown root:root /etc/cron.d/mdf-reminders

echo "[8/9] Configurando VirtualHost de Apache2 para ${SERVER_IP}..."
cp -f "${APP_DIR}/apache/mdf.conf" "${APACHE_CONF}"
chmod 644 "${APACHE_CONF}"

a2enmod rewrite headers >/dev/null
a2dissite 000-default.conf >/dev/null 2>&1 || true
a2ensite mdf.conf >/dev/null

apache2ctl configtest
systemctl restart apache2

echo "[9/9] Verificando servicios y API local..."
systemctl is-active --quiet mariadb
systemctl is-active --quiet apache2

API_CHECK="$(curl -fsS -H "Host: ${SERVER_IP}" "http://127.0.0.1/api/auth/status" || true)"
if [[ "${API_CHECK}" != *"needsSetup"* ]]; then
  echo "[AVISO] Apache2 está activo pero la comprobación local devolvió: ${API_CHECK}" >&2
else
  echo "      -> API operativa: ${API_CHECK}"
fi

DETECTED_IPS="$(hostname -I 2>/dev/null || echo "${SERVER_IP}")"

echo ""
echo "======================================================================"
echo " INSTALACIÓN DE MDF COMPLETADA"
echo "======================================================================"
echo " URL principal:          http://${SERVER_IP}/"
echo " IP(s) del servidor:     ${DETECTED_IPS}"
echo " Código aplicación:      ${APP_DIR} (DocumentRoot: ${APP_DIR}/public)"
echo " Archivos adjuntos:      ${STORAGE_DIR} (fuera de DocumentRoot)"
echo " Configuración privada:  ${CONFIG_FILE}"
echo " Base de datos MariaDB:  ${DB_NAME} (usuario: ${DB_USER})"
echo " Logs Apache2:           /var/log/apache2/mdf_error.log"
echo " Actualizar más tarde:   cd ${SCRIPT_DIR} && sudo bash update.sh"
echo " Copia de seguridad:     cd ${SCRIPT_DIR} && sudo bash backup.sh"
echo "======================================================================"
