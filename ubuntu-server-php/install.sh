#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Script de montaje automático para Ubuntu Server 22.04 / 24.04 LTS
# Instala Apache2 + PHP 8 + MariaDB, crea la base de datos y despliega la app
# ==============================================================================

if [[ $EUID -ne 0 ]]; then
  echo "Ejecuta este script como root o con sudo: sudo bash install.sh"
  exit 1
fi

APP_DIR="/var/www/expediente"
DB_NAME="expediente_db"
DB_USER="expediente_user"
DB_PASS="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 24)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "[1/6] Actualizando paquetes e instalando Apache2, PHP y MariaDB..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y apache2 mariadb-server php libapache2-mod-php php-mysql php-gd php-mbstring php-fileinfo openssl

echo "[2/6] Habilitando servicios Apache2 y MariaDB..."
systemctl enable --now mariadb
systemctl enable --now apache2

echo "[3/6] Configurando base de datos MariaDB (${DB_NAME})..."
mysql -u root <<MYSQL_EOF
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
MYSQL_EOF

mysql -u root "${DB_NAME}" < "${SCRIPT_DIR}/schema.sql"

echo "[4/6] Copiando archivos PHP y preparando directorio de subidas..."
mkdir -p "${APP_DIR}/config" "${APP_DIR}/api" "${APP_DIR}/uploads"
cp -f "${SCRIPT_DIR}/index.php" "${APP_DIR}/index.php"
cp -f "${SCRIPT_DIR}/.htaccess" "${APP_DIR}/.htaccess"
cp -f "${SCRIPT_DIR}/config/db.php" "${APP_DIR}/config/db.php"
cp -f "${SCRIPT_DIR}/api/"*.php "${APP_DIR}/api/"

cat > "${APP_DIR}/.env.php" <<ENV_EOF
<?php
return [
    'host' => '127.0.0.1',
    'port' => '3306',
    'name' => '${DB_NAME}',
    'user' => '${DB_USER}',
    'pass' => '${DB_PASS}',
];
ENV_EOF

chown -R www-data:www-data "${APP_DIR}"
chmod 750 "${APP_DIR}" "${APP_DIR}/uploads"
chmod 640 "${APP_DIR}/.env.php"

echo "[5/6] Configurando VirtualHost de Apache2..."
cat > /etc/apache2/sites-available/expediente.conf <<VHOST_EOF
<VirtualHost *:80>
    ServerName expediente.local
    DocumentRoot ${APP_DIR}

    <Directory ${APP_DIR}>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    <Directory ${APP_DIR}/uploads>
        php_admin_flag engine off
        Options -ExecCGI -Indexes
    </Directory>

    ErrorLog \${APACHE_LOG_DIR}/expediente_error.log
    CustomLog \${APACHE_LOG_DIR}/expediente_access.log combined
</VirtualHost>
VHOST_EOF

a2enmod rewrite headers
a2dissite 000-default.conf >/dev/null 2>&1 || true
a2ensite expediente.conf
systemctl reload apache2

echo "[6/6] Despliegue completado."
echo "------------------------------------------------------------------"
echo "URL local:      http://$(hostname -I | awk '{print $1}')/"
echo "Directorio:     ${APP_DIR}"
echo "Subidas (DNI):  ${APP_DIR}/uploads"
echo "Base de datos:  ${DB_NAME} (usuario: ${DB_USER})"
echo "Credenciales:   ${APP_DIR}/.env.php"
echo "------------------------------------------------------------------"
