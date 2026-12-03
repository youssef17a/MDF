export type TipoDocumento =
  | 'DNI'
  | 'Pasaporte'
  | 'Carnet Conducir'
  | 'Tarjeta Sanitaria'
  | 'Libro Familia'
  | 'Declaración'
  | 'Hacienda'
  | 'Generalitat'
  | 'Ministerio del Interior'
  | 'Aduanas'
  | 'Permiso Circulación'
  | 'ITV / Ficha Técnica'
  | 'Seguro'
  | 'Factura / Garantía'
  | 'Contrato'
  | 'Multa PDF'
  | 'Otro';

export type EstadoVehiculo = 'Activo' | 'Baja temporal' | 'Vendido';
export type EstadoMulta = 'Pendiente' | 'Gestionada' | 'Pagada' | 'Recurrida';
export type UserRole = 'consulta' | 'editor' | 'admin';
export type RecurrenceType = 'ninguno' | 'mensual' | 'anual';

export interface AuthUser {
  id: number;
  username: string;
  nombre_completo: string;
  rol: UserRole;
}

export interface AdminUser extends AuthUser {
  activo: number;
  created_at?: string;
}

export interface Persona {
  id: number;
  nombre: string;
  apellidos: string;
  parentesco?: string | null;
  dni: string;
  num_soporte: string | null;
  fecha_nacimiento: string | null;
  fecha_validez: string | null;
  pasaporte_num?: string | null;
  pasaporte_validez?: string | null;
  carnet_validez?: string | null;
  seguridad_social?: string | null;
  seguro_medico?: string | null;
  grupo_sanguineo?: string | null;
  alergias?: string | null;
  lugar_nacimiento: string | null;
  nacionalidad: string | null;
  sexo: string | null;
  telefono: string;
  email: string;
  direccion: string;
  ciudad: string;
  codigo_postal: string | null;
  notas: string;
  created_at?: string;
  updated_at?: string;
  total_documentos?: number;
  total_vehiculos?: number;
  total_multas?: number;
  dni_preview_url?: string | null;
}

export interface Documento {
  id: number;
  persona_id: number | null;
  vehiculo_id?: number | null;
  titulo: string;
  tipo: TipoDocumento;
  es_principal_dni: number;
  archivo_url: string;
  nombre_archivo: string | null;
  mime_type: string | null;
  crop_x: number;
  crop_y: number;
  crop_w: number;
  crop_h: number;
  rotacion: number;
  pagina_pdf?: number;
  preview_size?: string;
  fecha_documento: string | null;
  fecha_caducidad?: string | null;
  aviso_silenciado?: number;
  notas: string;
  created_at?: string;
  persona_nombre?: string | null;
  persona_dni?: string | null;
  vehiculo_matricula?: string | null;
  vehiculo_marca?: string | null;
  vehiculo_modelo?: string | null;
}

export interface Vehiculo {
  id: number;
  persona_id: number | null;
  matricula: string;
  marca: string;
  modelo: string;
  anio: number | null;
  color: string;
  bastidor: string;
  fecha_itv: string | null;
  fecha_seguro?: string | null;
  seguro_compania: string;
  num_poliza?: string | null;
  estado: EstadoVehiculo;
  notas: string;
  created_at?: string;
  persona_nombre?: string | null;
  persona_dni?: string | null;
  total_multas?: number;
  total_documentos?: number;
}

export interface Multa {
  id: number;
  persona_id: number;
  vehiculo_id: number | null;
  numero_expediente: string;
  concepto: string;
  fecha_infraccion: string;
  lugar: string;
  estado: EstadoMulta;
  archivo_url: string | null;
  nombre_archivo: string | null;
  mime_type: string | null;
  notas: string;
  created_at?: string;
  persona_nombre?: string;
  persona_dni?: string;
  vehiculo_matricula?: string | null;
  vehiculo_marca?: string | null;
  vehiculo_modelo?: string | null;
}

export interface PersonaDetalle extends Persona {
  documentos: Documento[];
  vehiculos: Vehiculo[];
  multas: Multa[];
}

export interface Recordatorio {
  id: number;
  titulo: string;
  categoria: string;
  persona_id: number | null;
  vehiculo_id: number | null;
  fecha_vencimiento: string;
  avisar_dias_antes: number;
  recurrente: RecurrenceType;
  completado: number;
  notas: string;
  created_at?: string;
  persona_nombre?: string | null;
  vehiculo_matricula?: string | null;
}

export interface ExpirationItem {
  key: string;
  tipo: string;
  titulo: string;
  fecha_objetivo: string;
  dias_restantes: number;
  avisar_dias_antes: number;
  persona_id: number | null;
  persona_nombre: string | null;
  persona_email?: string | null;
  vehiculo_id: number | null;
  vehiculo_matricula: string | null;
  documento_id: number | null;
  recordatorio_id: number | null;
  silenciado?: boolean;
  motivo_silencio?: string;
}

export interface BirthdayItem {
  persona_id: number;
  persona_nombre: string;
  parentesco: string;
  fecha: string;
  dias_restantes: number;
  cumple_anios: number;
}

export interface VencimientosResponse {
  items: ExpirationItem[];
  silenced?: ExpirationItem[];
  birthdays: BirthdayItem[];
  counts: {
    expired: number;
    urgent7: number;
    soon30: number;
    totalUrgent: number;
    silenced?: number;
  };
}

export interface SmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'tls' | 'ssl' | 'none';
  username: string;
  has_password: boolean;
  from_email: string;
  from_name: string;
  recipients: string;
  days_before: number;
  send_on_expiry_day: boolean;
  notify_affected_person: boolean;
  notify_birthdays: boolean;
  last_run_at: string | null;
  last_status: string | null;
  last_message: string | null;
  pending_due_count: number;
}

export interface DashboardStats {
  personas: number;
  documentos: number;
  vehiculos: number;
  recordatoriosPendientes?: number;
  vencimientosUrgentes?: number;
  multas: {
    total: number;
    pendientes: number;
  };
  recientesMultas: Multa[];
}

export interface UbuntuKitFile {
  path: string;
  content: string;
}
