#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MDF — Script de copia de seguridad (MariaDB + archivos adjuntos + config)
# ==============================================================================

CONFIG_FILE="/etc/mdf/config.php"
BACKUP_ROOT="${MDF_BACKUP_DIR:-/var/backups/mdf}"
RETENTION_COUNT="${MDF_BACKUP_RETENTION:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
DEST_DIR="${BACKUP_ROOT}/${TIMESTAMP}"

if [[ ${EUID} -ne 0 ]]; then
  echo "[ERROR] Ejecuta este script como root o con sudo: sudo bash backup.sh" >&2
  exit 1
fi

if [[ ! -f "${CONFIG_FILE}" ]]; then
  echo "[ERROR] No existe ${CONFIG_FILE}. ¿Está MDF instalado en este servidor?" >&2
  exit 1
fi

DB_HOST="$(php -r '$c = require $argv[1]; echo $c["db"]["host"] ?? "127.0.0.1";' "${CONFIG_FILE}")"
DB_PORT="$(php -r '$c = require $argv[1]; echo $c["db"]["port"] ?? "3306";' "${CONFIG_FILE}")"
DB_NAME="$(php -r '$c = require $argv[1]; echo $c["db"]["name"] ?? "mdf_db";' "${CONFIG_FILE}")"
DB_USER="$(php -r '$c = require $argv[1]; echo $c["db"]["user"] ?? "mdf_user";' "${CONFIG_FILE}")"
DB_PASS="$(php -r '$c = require $argv[1]; echo $c["db"]["pass"] ?? "";' "${CONFIG_FILE}")"
UPLOADS_DIR="$(php -r '$c = require $argv[1]; echo $c["storage"]["uploads_dir"] ?? "/var/lib/mdf/uploads";' "${CONFIG_FILE}")"

mkdir -p "${DEST_DIR}"
chmod 700 "${BACKUP_ROOT}" "${DEST_DIR}"

echo "[1/4] Volcando base de datos MariaDB (${DB_NAME})..."
MYSQL_PWD="${DB_PASS}" mysqldump \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --user="${DB_USER}" \
  --single-transaction \
  --routines \
  --triggers \
  --quick \
  "${DB_NAME}" | gzip -9 > "${DEST_DIR}/mdf_db.sql.gz"

echo "[2/4] Empaquetando archivos adjuntos (${UPLOADS_DIR})..."
if [[ -d "${UPLOADS_DIR}" ]]; then
  tar -czf "${DEST_DIR}/uploads.tar.gz" -C "$(dirname "${UPLOADS_DIR}")" "$(basename "${UPLOADS_DIR}")"
else
  echo "[AVISO] No existe ${UPLOADS_DIR}, se omite archivo de adjuntos."
fi

echo "[3/4] Respaldando configuración privada (/etc/mdf)..."
tar -czf "${DEST_DIR}/config.tar.gz" -C "/etc" "mdf"

echo "[4/4] Generando sumas SHA256 y rotando copias antiguas (retención: ${RETENTION_COUNT})..."
(
  cd "${DEST_DIR}"
  sha256sum ./*.gz > SHA256SUMS
)
chmod 600 "${DEST_DIR}/"*

# Eliminar copias antiguas conservando las N más recientes
mapfile -t ALL_BACKUPS < <(find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d | sort -r)
if [[ ${#ALL_BACKUPS[@]} -gt ${RETENTION_COUNT} ]]; then
  for OLD_DIR in "${ALL_BACKUPS[@]:${RETENTION_COUNT}}"; do
    rm -rf "${OLD_DIR}"
  done
fi

echo "======================================================================"
echo " COPIA DE SEGURIDAD COMPLETADA"
echo "======================================================================"
echo " Ruta: ${DEST_DIR}"
ls -lh "${DEST_DIR}"
echo "======================================================================"
