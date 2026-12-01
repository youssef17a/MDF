# MDF — Sistema de Gestión de Expedientes, Documentos, Vehículos y Multas

Aplicación web completa (interfaz oscura y roja de MDF/CrimsonDB) preparada para despliegue nativo en **Ubuntu Server 26.04 LTS** (también compatible con Ubuntu 24.04 y 22.04 LTS) mediante **Apache2 + PHP (8.5 o versión estable del sistema) + MariaDB + Git**, **sin Docker** y sin depender de Node.js ni servicios externos en producción.

---

## Funcionalidades incluidas

- **Autenticación y roles**:
  - Configuración inicial del primer administrador desde la pantalla de inicio de sesión (`needsSetup`).
  - Inicio de sesión con protección anti fuerza bruta (bloqueo temporal tras 5 intentos fallidos por IP/usuario o 15 por IP en 15 minutos).
  - Gestión de usuarios desde el panel **Administración**: `Solo consulta`, `Consultar y editar` y `Administrador total`, activación/desactivación y cambio de contraseñas.
- **Personas**: ficha completa con DNI, número de soporte, fecha de nacimiento, fecha de validez, lugar de nacimiento, nacionalidad, sexo, teléfono, correo, dirección, ciudad, código postal y notas.
- **Documentos**: subida de imágenes (`JPG`, `PNG`, `WEBP`) y `PDF`, selección del documento DNI principal mostrado en la ficha, recorte interactivo, rotación, selector de página PDF, autorecorte de bordes blancos y previsualización a medida (`DNI`, `Pasaporte`, `Mediano`, `Grande`, `Página completa`).
- **Vehículos**: alta, edición, asignación a persona, matrícula, bastidor, fecha ITV, compañía de seguro y estado (`Activo`, `Baja temporal`, `Vendido`).
- **Multas**: registro y asociación a persona y vehículo, cambio rápido de estado (`Pendiente`, `Gestionada`, `Pagada`, `Recurrida`) y subida/reemplazo de archivo adjunto (imagen o PDF).

---

## Arquitectura de despliegue y seguridad

- **Código fuente servido por Apache2**: `/var/www/mdf/public` (solo HTML/JS/CSS compilados, `.htaccess` y `api.php`).
- **Lógica PHP privada**: `/var/www/mdf/api` y `/var/www/mdf/config` (fuera del `DocumentRoot`).
- **Archivos adjuntos privados**: `/var/lib/mdf/uploads` (**fuera del `DocumentRoot`**). Ningún documento o multa es accesible por URL directa; todas las descargas y vistas previas pasan por `/api/files/documento/{id}` y `/api/files/multa/{id}` con cabecera `Authorization: Bearer`.
- **Credenciales aisladas**: `/etc/mdf/config.php` con permisos `0640` (`root:www-data`), nunca incluidas en el repositorio. Plantilla de ejemplo en `ubuntu-server-php/config/config.example.php`.
- **Permisos mínimos**: el código en `/var/www/mdf` pertenece a `root:www-data` (`0750` directorios, `0640` archivos), por lo que el usuario web `www-data` no puede modificar ningún archivo PHP ni HTML.
- **Base de datos MariaDB**: consultas preparadas PDO (`ATTR_EMULATE_PREPARES => false`), hashes `PASSWORD_ARGON2ID` y tokens de sesión `SHA-256`.

---

## Instalación en Ubuntu Server 26.04 LTS

1. Conéctate por SSH al servidor (`192.168.1.7`) y clona el repositorio:

```bash
sudo mkdir -p /opt/mdf
sudo chown "$USER":"$USER" /opt/mdf
git clone https://github.com/TU_USUARIO/TU_REPOSITORIO.git /opt/mdf
cd /opt/mdf
```

2. Ejecuta el instalador automático:

```bash
sudo bash install.sh
```

El script `install.sh` realiza de forma idempotente:
- Verificación de versión compatible de Ubuntu Server.
- Instalación de `apache2`, `mariadb-server`, `php`, `libapache2-mod-php`, extensiones PHP (`mysql`, `mbstring`, `gd`, `xml`, `curl`, `zip`), `git`, `openssl`, `curl` y `rsync`.
- Creación de `/etc/mdf/config.php` con contraseña aleatoria segura (si ya existe, la conserva sin sobrescribir nada).
- Creación de la base de datos `mdf_db`, usuario `mdf_user` y aplicación de `schema.sql` + migraciones.
- Creación del almacén privado `/var/lib/mdf/uploads` y configuración de permisos.
- Configuración del VirtualHost `/etc/apache2/sites-available/mdf.conf` para `192.168.1.7` (`http://192.168.1.7/`).

3. Abre en tu navegador local:

```text
http://192.168.1.7/
```

En el primer acceso aparecerá el asistente para crear la cuenta inicial de administrador.

---

## Actualización desde GitHub sin perder datos

Para actualizar MDF más adelante conservando MariaDB, usuarios, documentos adjuntos y `/etc/mdf/config.php`:

```bash
cd /opt/mdf
sudo bash update.sh
```

`update.sh` descarga los cambios con `git pull --ff-only`, sincroniza el código en `/var/www/mdf`, reaplica permisos de solo lectura para `www-data`, ejecuta `migrations/migrate.php` y recarga Apache2.

---

## Copias de seguridad

Consulta [BACKUP.md](BACKUP.md) para realizar copias manuales o programadas con `sudo bash backup.sh` y restaurar el servidor ante cualquier incidencia.

---

## Cómo activar HTTPS más adelante

El archivo `/etc/apache2/sites-available/mdf.conf` incluye al final una plantilla `<VirtualHost *:443>` comentada. Cuando dispongas de dominio o certificado (por ejemplo con Certbot o certificado interno):

```bash
sudo a2enmod ssl
sudo nano /etc/apache2/sites-available/mdf.conf
sudo apache2ctl configtest && sudo systemctl reload apache2
```

---

## Comprobación rápida y solución de problemas

- **Estado de servicios**: `sudo systemctl status apache2 mariadb`
- **Logs de Apache / PHP**: `sudo tail -f /var/log/apache2/mdf_error.log`
- **Comprobar API local**: `curl -i -H "Host: 192.168.1.7" http://127.0.0.1/api/auth/status`
