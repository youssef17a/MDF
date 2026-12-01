export type TipoDocumento =
  | 'DNI'
  | 'Pasaporte'
  | 'Carnet Conducir'
  | 'Declaración'
  | 'Permiso Circulación'
  | 'ITV / Ficha Técnica'
  | 'Seguro'
  | 'Contrato'
  | 'Multa PDF'
  | 'Otro';

export type EstadoVehiculo = 'Activo' | 'Baja temporal' | 'Vendido';
export type EstadoMulta = 'Pendiente' | 'Gestionada' | 'Pagada' | 'Recurrida';
export type UserRole = 'consulta' | 'editor' | 'admin';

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
  dni: string;
  num_soporte: string | null;
  fecha_nacimiento: string | null;
  fecha_validez: string | null;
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
  seguro_compania: string;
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

export interface DashboardStats {
  personas: number;
  documentos: number;
  vehiculos: number;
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
