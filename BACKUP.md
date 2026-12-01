# Guía de Copias de Seguridad y Restauración — MDF

Este documento describe cómo respaldar y restaurar de forma íntegra la base de datos MariaDB, los archivos adjuntos privados (`/var/lib/mdf/uploads`) y la configuración (`/etc/mdf/config.php`).

---

## 1. Realizar una copia de seguridad manual

Ejecuta desde el directorio del repositorio (`/opt/mdf`):

```bash
cd /opt/mdf
sudo bash backup.sh
```

El script crea una carpeta con fecha y hora dentro de `/var/backups/mdf/YYYYMMDD_HHMMSS/` (permisos `0700`) que contiene:
- `mdf_db.sql.gz`: volcado consistente de MariaDB (`--single-transaction --routines --triggers`).
- `uploads.tar.gz`: copia completa de `/var/lib/mdf/uploads` (DNIs, pasaportes, PDFs y multas).
- `config.tar.gz`: copia de `/etc/mdf` (incluye `config.php`).
- `SHA256SUMS`: firmas para verificar integridad.

Por defecto conserva las últimas **14** copias (`MDF_BACKUP_RETENTION=14`) y borra las más antiguas.

---

## 2. Automatizar copias diarias con cron

Para programar una copia automática todos los días a las `03:15`:

```bash
sudo crontab -e
```

Añade la línea:

```cron
15 3 * * * /usr/bin/bash /opt/mdf/backup.sh >> /var/log/mdf_backup.log 2>&1
```

Se recomienda copiar periódicamente `/var/backups/mdf` a un disco externo o NAS mediante `rsync` o `scp`.

---

## 3. Verificar integridad de una copia

Sustituye `FECHA_BACKUP` por la carpeta correspondiente:

```bash
cd /var/backups/mdf/FECHA_BACKUP
sudo sha256sum -c SHA256SUMS
```

---

## 4. Restauración completa en un servidor Ubuntu

Si necesitas restaurar en el mismo servidor o en uno nuevo (tras haber ejecutado `sudo bash install.sh`):

```bash
BACKUP_DIR="/var/backups/mdf/FECHA_BACKUP"

# 1. Verificar integridad antes de restaurar
cd "${BACKUP_DIR}"
sudo sha256sum -c SHA256SUMS

# 2. Restaurar configuración privada (/etc/mdf)
sudo tar -xzf "${BACKUP_DIR}/config.tar.gz" -C /etc
sudo chown -R root:www-data /etc/mdf
sudo chmod 750 /etc/mdf
sudo chmod 640 /etc/mdf/config.php

# 3. Restaurar archivos adjuntos privados (/var/lib/mdf/uploads)
sudo rm -rf /var/lib/mdf/uploads
sudo tar -xzf "${BACKUP_DIR}/uploads.tar.gz" -C /var/lib/mdf
sudo chown -R www-data:www-data /var/lib/mdf/uploads
sudo chmod 750 /var/lib/mdf/uploads

# 4. Restaurar base de datos MariaDB
DB_NAME="$(sudo php -r '$c = require "/etc/mdf/config.php"; echo $c["db"]["name"];')"
DB_USER="$(sudo php -r '$c = require "/etc/mdf/config.php"; echo $c["db"]["user"];')"
DB_PASS="$(sudo php -r '$c = require "/etc/mdf/config.php"; echo $c["db"]["pass"];')"

# Si es un servidor nuevo, asegurarse de que el usuario y BD coincidan con config.php
sudo mysql -u root <<MYSQL_EOF
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
MYSQL_EOF

zcat "${BACKUP_DIR}/mdf_db.sql.gz" | MYSQL_PWD="${DB_PASS}" mysql -h 127.0.0.1 -u "${DB_USER}" "${DB_NAME}"

# 5. Ejecutar migraciones por si el código es más reciente que el backup
sudo php /var/www/mdf/migrations/migrate.php
sudo systemctl reload apache2
```
