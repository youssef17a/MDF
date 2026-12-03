import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Cake,
  Car,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Expand,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Plus,
  ReceiptText,
  Search,
  Shield,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { DocCardPreview } from './components/DocCardPreview';
import { DocumentLightboxModal } from './components/DocumentLightboxModal';
import { LoginView } from './components/LoginView';
import {
  ChangePasswordModal,
  DocumentoEditModal,
  DocumentoUploadModal,
  MultaModal,
  PersonaModal,
  VehiculoModal,
} from './components/Modals';
import { PersonaDetailView } from './components/PersonaDetailView';
import { VehiculoDocumentsModal } from './components/VehiculoDocumentsModal';
import { VencimientosView } from './components/VencimientosView';
import {
  apiFetch,
  downloadAuthenticatedFile,
  setAuthToken,
  setUnauthorizedHandler,
} from './lib/api';
import { downloadCsv, getExpirationStatus } from './lib/utils';
import type {
  AuthUser,
  DashboardStats,
  Documento,
  EstadoMulta,
  Multa,
  Persona,
  PersonaDetalle,
  Recordatorio,
  TipoDocumento,
  Vehiculo,
  VencimientosResponse,
} from './types';

type NavTab =
  | 'resumen'
  | 'personas'
  | 'documentos'
  | 'vehiculos'
  | 'multas'
  | 'vencimientos'
  | 'admin';

const DOC_FILTERS: Array<'Todos' | TipoDocumento> = [
  'Todos',
  'DNI',
  'Pasaporte',
  'Carnet Conducir',
  'Tarjeta Sanitaria',
  'Libro Familia',
  'Declaración',
  'Hacienda',
  'Generalitat',
  'Ministerio del Interior',
  'Aduanas',
  'Permiso Circulación',
  'ITV / Ficha Técnica',
  'Seguro',
  'Factura / Garantía',
  'Contrato',
  'Multa PDF',
  'Otro',
];

const MULTA_FILTERS: Array<'Todas' | EstadoMulta> = [
  'Todas',
  'Pendiente',
  'Gestionada',
  'Pagada',
  'Recurrida',
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [tab, setTab] = useState<NavTab>('personas');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [selectedPersona, setSelectedPersona] = useState<PersonaDetalle | null>(null);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [docFilter, setDocFilter] = useState<'Todos' | TipoDocumento>('Todos');
  const [vehiculos, setVehiculos] = useState<Vehiculo[]>([]);
  const [multas, setMultas] = useState<Multa[]>([]);
  const [multaFilter, setMultaFilter] = useState<'Todas' | EstadoMulta>('Todas');
  const [vencimientos, setVencimientos] = useState<VencimientosResponse | null>(null);
  const [recordatorios, setRecordatorios] = useState<Recordatorio[]>([]);

  // Modales globales
  const [personaModal, setPersonaModal] = useState<{ open: boolean; item?: Persona | null }>({
    open: false,
  });
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadDefaultVehiculoId, setUploadDefaultVehiculoId] = useState<number | undefined>(undefined);
  const [editingDoc, setEditingDoc] = useState<Documento | null>(null);
  const [vehiculoDocsTarget, setVehiculoDocsTarget] = useState<Vehiculo | null>(null);
  const [vehiculoModal, setVehiculoModal] = useState<{ open: boolean; item?: Vehiculo | null }>({
    open: false,
  });
  const [multaModal, setMultaModal] = useState<{ open: boolean; item?: Multa | null }>({
    open: false,
  });
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [lightboxDoc, setLightboxDoc] = useState<Documento | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<{
    label: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setCurrentUser(null);
    setSelectedPersona(null);
    setTab('personas');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setCurrentUser(null);
      setSelectedPersona(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      const data = await res.json();
      setNeedsSetup(Boolean(data.needsSetup));
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const loadAll = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const [statsRes, perRes, docRes, vehRes, mulRes, vencRes, recRes] = await Promise.all([
        apiFetch('/api/stats').then((r) => r.json()),
        apiFetch(`/api/personas?q=${encodeURIComponent(search)}`).then((r) => r.json()),
        apiFetch(
          `/api/documentos?q=${encodeURIComponent(search)}${
            docFilter !== 'Todos' ? `&tipo=${encodeURIComponent(docFilter)}` : ''
          }`
        ).then((r) => r.json()),
        apiFetch(`/api/vehiculos?q=${encodeURIComponent(search)}`).then((r) => r.json()),
        apiFetch(
          `/api/multas?q=${encodeURIComponent(search)}${
            multaFilter !== 'Todas' ? `&estado=${encodeURIComponent(multaFilter)}` : ''
          }`
        ).then((r) => r.json()),
        apiFetch('/api/vencimientos').then((r) => (r.ok ? r.json() : null)),
        apiFetch(`/api/recordatorios?q=${encodeURIComponent(search)}`).then((r) =>
          r.ok ? r.json() : []
        ),
      ]);

      setStats(statsRes);
      setPersonas(Array.isArray(perRes) ? perRes : []);
      setDocumentos(Array.isArray(docRes) ? docRes : []);
      setVehiculos(Array.isArray(vehRes) ? vehRes : []);
      setMultas(Array.isArray(mulRes) ? mulRes : []);
      setVencimientos(vencRes);
      setRecordatorios(Array.isArray(recRes) ? recRes : []);

      if (selectedPersona) {
        const detailRes = await apiFetch(`/api/personas/${selectedPersona.id}`);
        if (detailRes.ok) {
          setSelectedPersona(await detailRes.json());
        } else {
          setSelectedPersona(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser, search, docFilter, multaFilter, selectedPersona?.id]);

  useEffect(() => {
    if (currentUser) {
      loadAll();
    }
  }, [currentUser, loadAll]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-zinc-400">
        Iniciando sistema...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        needsSetup={needsSetup}
        onAuthenticated={(token, user) => {
          setAuthToken(token);
          setNeedsSetup(false);
          setCurrentUser(user);
        }}
      />
    );
  }

  const canEdit = currentUser.rol === 'editor' || currentUser.rol === 'admin';
  const isAdmin = currentUser.rol === 'admin';

  const openPersonaDetail = async (id: number) => {
    const res = await apiFetch(`/api/personas/${id}`);
    if (res.ok) {
      const detail: PersonaDetalle = await res.json();
      setSelectedPersona(detail);
      setTab('personas');
    }
  };

  const requestDeletePersona = (p: Persona) => {
    setConfirmDelete({
      label: `¿Eliminar a ${p.nombre} ${p.apellidos} (${p.dni}) y todos sus documentos y multas asociados?`,
      onConfirm: async () => {
        await apiFetch(`/api/personas/${p.id}`, { method: 'DELETE' });
        if (selectedPersona?.id === p.id) setSelectedPersona(null);
        await loadAll();
      },
    });
  };

  const urgentCount = vencimientos?.counts.totalUrgent ?? stats?.vencimientosUrgentes ?? 0;
  const silencedKeys = new Set((vencimientos?.silenced || []).map((s) => s.key));

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'resumen', label: 'Resumen General', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'personas', label: 'Familia y Personas', icon: <Users className="w-4 h-4" /> },
    { id: 'documentos', label: 'Documentos', icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'vehiculos', label: 'Vehículos', icon: <Car className="w-4 h-4" /> },
    { id: 'multas', label: 'Multas', icon: <ReceiptText className="w-4 h-4" /> },
    {
      id: 'vencimientos',
      label: 'Vencimientos',
      icon: <Bell className="w-4 h-4" />,
      badge: urgentCount > 0 ? urgentCount : undefined,
    },
  ];

  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'Administración', icon: <Shield className="w-4 h-4" /> });
  }

  const roleBadgeText =
    currentUser.rol === 'admin'
      ? 'Administrador'
      : currentUser.rol === 'editor'
        ? 'Editor'
        : 'Solo consulta';

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col lg:flex-row">
      {/* Barra lateral */}
      <aside className="lg:w-64 shrink-0 bg-[#0D0D11] border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col">
        <div className="px-5 py-5 border-b border-white/[0.06] flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap leading-none">
              MDF
            </div>
            <div className="text-[11px] text-zinc-500 mt-1 whitespace-nowrap">Archivo Familiar</div>
          </div>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'personas') setSelectedPersona(null);
                }}
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums ${
                      active ? 'bg-black/30 text-white' : 'bg-red-950/70 text-red-300 border border-red-500/30'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Cuenta del usuario actual + cambiar contraseña + cerrar sesión */}
        <div className="mt-auto p-4 border-t border-white/[0.06] space-y-3">
          <div>
            <div className="text-xs font-medium text-white truncate">{currentUser.nombre_completo}</div>
            <div className="text-xs text-zinc-400 mt-0.5 flex items-center gap-1.5">
              <span className="font-mono">{currentUser.username}</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-400">{roleBadgeText}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setChangePassOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs text-zinc-300 transition-colors whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" /> Contraseña
            </button>
            <button
              onClick={handleLogout}
              title="Cerrar sesión"
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:border-red-500/40 hover:text-red-400 text-xs text-zinc-400 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" /> Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="px-6 py-4 border-b border-white/[0.08] bg-[#0B0B0E] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <span className="text-zinc-200 font-medium">MDF</span>
            <span aria-hidden="true">/</span>
            <span className="text-red-400 font-medium">
              {selectedPersona
                ? `${selectedPersona.nombre} ${selectedPersona.apellidos}`
                : navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-3 flex-1 sm:flex-initial justify-end">
            {tab !== 'admin' && !selectedPersona && (
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar DNI, pasaporte, matrícula..."
                  className="w-full bg-[#121216] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
            )}

            {canEdit && tab === 'personas' && !selectedPersona && (
              <button
                onClick={() => setPersonaModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> Nueva Persona
              </button>
            )}
            {canEdit && tab === 'documentos' && (
              <button
                onClick={() => setUploadModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" /> Subir Documento
              </button>
            )}
            {canEdit && tab === 'vehiculos' && (
              <button
                onClick={() => setVehiculoModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> Nuevo Vehículo
              </button>
            )}
            {canEdit && tab === 'multas' && (
              <button
                onClick={() => setMultaModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" /> Subir Multa
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading && personas.length === 0 ? (
            <div className="space-y-4">
              <div className="h-10 w-64 rounded-lg bg-white/[0.04] animate-pulse" />
              <div className="h-64 w-full rounded-xl bg-white/[0.04] animate-pulse" />
            </div>
          ) : tab === 'admin' && isAdmin ? (
            <AdminView currentUser={currentUser} />
          ) : tab === 'vencimientos' ? (
            <VencimientosView
              vencimientos={vencimientos}
              recordatorios={recordatorios}
              personas={personas}
              vehiculos={vehiculos}
              canEdit={canEdit}
              onRefresh={loadAll}
              onOpenPersona={(pid) => openPersonaDetail(pid)}
              onOpenVehiculos={() => setTab('vehiculos')}
            />
          ) : tab === 'personas' && selectedPersona ? (
            <PersonaDetailView
              persona={selectedPersona}
              allPersonas={personas}
              allVehiculos={vehiculos}
              silencedKeys={silencedKeys}
              canEdit={canEdit}
              onBack={() => setSelectedPersona(null)}
              onRefresh={loadAll}
              onDeletePersona={async (id) => {
                const target = personas.find((p) => p.id === id) || selectedPersona;
                requestDeletePersona(target);
              }}
            />
          ) : tab === 'resumen' ? (
            <div className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                    Resumen del Archivo Familiar MDF
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Control centralizado de familiares, documentación, vehículos, multas y alertas por correo.
                  </p>
                </div>
                {canEdit && (
                  <button
                    onClick={() => setPersonaModal({ open: true, item: null })}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" /> Registrar Persona
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <button
                  onClick={() => {
                    setSelectedPersona(null);
                    setTab('personas');
                  }}
                  className="text-left bg-[#121216] border border-white/[0.08] hover:border-red-500/40 rounded-xl p-5 transition-colors"
                >
                  <div className="text-xs text-zinc-400">Miembros familia</div>
                  <div className="text-3xl font-semibold font-mono tabular-nums text-white mt-2">
                    {stats?.personas ?? personas.length}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1">DNI, pasaportes y salud</div>
                </button>

                <button
                  onClick={() => setTab('documentos')}
                  className="text-left bg-[#121216] border border-white/[0.08] hover:border-red-500/40 rounded-xl p-5 transition-colors"
                >
                  <div className="text-xs text-zinc-400">Documentos</div>
                  <div className="text-3xl font-semibold font-mono tabular-nums text-white mt-2">
                    {stats?.documentos ?? documentos.length}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1">Archivos y descargas</div>
                </button>

                <button
                  onClick={() => setTab('vehiculos')}
                  className="text-left bg-[#121216] border border-white/[0.08] hover:border-red-500/40 rounded-xl p-5 transition-colors"
                >
                  <div className="text-xs text-zinc-400">Vehículos</div>
                  <div className="text-3xl font-semibold font-mono tabular-nums text-white mt-2">
                    {stats?.vehiculos ?? vehiculos.length}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1">ITV, pólizas y carpetas</div>
                </button>

                <button
                  onClick={() => setTab('multas')}
                  className="text-left bg-[#121216] border border-white/[0.08] hover:border-red-500/40 rounded-xl p-5 transition-colors"
                >
                  <div className="text-xs text-zinc-400">Multas</div>
                  <div className="text-3xl font-semibold font-mono tabular-nums text-red-400 mt-2">
                    {stats?.multas?.total ?? multas.length}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1 font-mono tabular-nums">
                    {stats?.multas?.pendientes ?? 0} pendientes
                  </div>
                </button>

                <button
                  onClick={() => setTab('vencimientos')}
                  className="text-left bg-[#121216] border border-amber-500/25 hover:border-red-500/40 rounded-xl p-5 transition-colors"
                >
                  <div className="text-xs text-zinc-400">Vencimientos ≤7d</div>
                  <div className="text-3xl font-semibold font-mono tabular-nums text-amber-400 mt-2">
                    {urgentCount}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1 font-mono tabular-nums">
                    {stats?.recordatoriosPendientes ?? recordatorios.filter((r) => !r.completado).length} recordatorios
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Fichas de Personas</h2>
                    <button
                      onClick={() => setTab('personas')}
                      className="text-xs text-red-400 hover:text-red-300"
                    >
                      Ver todas
                    </button>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {personas.slice(0, 5).map((p) => (
                      <div
                        key={p.id}
                        onClick={() => openPersonaDetail(p.id)}
                        className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">
                            {p.nombre} {p.apellidos}
                          </div>
                          <div className="text-xs text-zinc-400 mt-0.5 font-mono tabular-nums">
                            {p.dni}
                            {p.num_soporte ? ` · Sop. ${p.num_soporte}` : ''}
                            {` · ${p.total_documentos ?? 0} docs · ${p.total_vehiculos ?? 0} veh`}
                          </div>
                        </div>
                        <span className="text-xs font-medium text-red-400 whitespace-nowrap shrink-0">
                          Abrir ficha →
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Multas Recientes</h2>
                    <button
                      onClick={() => setTab('multas')}
                      className="text-xs text-red-400 hover:text-red-300"
                    >
                      Ver todas
                    </button>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {(stats?.recientesMultas || multas.slice(0, 5)).map((m) => (
                      <div key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{m.concepto}</div>
                          <div className="text-xs text-zinc-400 mt-0.5 truncate">
                            {m.persona_nombre}
                            {m.vehiculo_matricula ? ` · ${m.vehiculo_matricula}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-xs text-zinc-300">
                            {m.fecha_infraccion}
                          </div>
                          <div
                            className={`text-xs ${
                              m.estado === 'Pagada' || m.estado === 'Gestionada'
                                ? 'text-emerald-400'
                                : m.estado === 'Recurrida'
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                            }`}
                          >
                            {m.estado}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Avisos unificados de caducidad próxima o vencida y cumpleaños */}
              {(() => {
                const soonItems = (vencimientos?.items || []).filter((i) => i.dias_restantes <= 30);
                const birthdays = vencimientos?.birthdays || [];

                if (soonItems.length === 0 && birthdays.length === 0) return null;

                return (
                  <div className="bg-[#121216] border border-amber-500/25 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        Avisos próximos (DNI, Pasaportes, ITV, Seguros, Documentos y Cumpleaños)
                      </div>
                      <button
                        onClick={() => setTab('vencimientos')}
                        className="text-xs text-red-400 hover:text-red-300 font-medium"
                      >
                        Abrir agenda completa →
                      </button>
                    </div>

                    {soonItems.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                        {soonItems.slice(0, 8).map((it) => (
                          <button
                            key={it.key}
                            onClick={() =>
                              it.persona_id
                                ? openPersonaDetail(it.persona_id)
                                : it.vehiculo_id
                                  ? setTab('vehiculos')
                                  : setTab('vencimientos')
                            }
                            className="text-left px-3.5 py-2.5 rounded-lg bg-[#09090B] border border-white/10 hover:border-red-500/40 flex items-center justify-between gap-2"
                          >
                            <span className="text-zinc-200 truncate">
                              <span className="text-red-400 font-medium">{it.tipo}</span> · {it.titulo}
                            </span>
                            <span
                              className={`font-mono shrink-0 ${
                                it.dias_restantes < 0
                                  ? 'text-red-400'
                                  : it.dias_restantes <= 7
                                    ? 'text-amber-300'
                                    : 'text-zinc-400'
                              }`}
                            >
                              {it.dias_restantes < 0
                                ? `Caducado (${Math.abs(it.dias_restantes)}d)`
                                : it.dias_restantes === 0
                                  ? 'Hoy'
                                  : `en ${it.dias_restantes}d`}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {birthdays.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06] text-xs">
                        <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                          <Cake className="w-3.5 h-3.5" /> Cumpleaños cercanos:
                        </span>
                        {birthdays.slice(0, 4).map((b) => (
                          <button
                            key={b.persona_id}
                            onClick={() => openPersonaDetail(b.persona_id)}
                            className="px-2.5 py-1 rounded bg-[#09090B] border border-white/10 hover:border-emerald-500/40 text-zinc-200"
                          >
                            {b.persona_nombre} ({b.dias_restantes === 0 ? '¡Hoy!' : `en ${b.dias_restantes}d`})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : tab === 'personas' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold text-white tracking-tight">
                    Directorio de Personas
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Haz clic en cualquier persona para ver todos sus datos de DNI, foto lateral con recorte, documentos, vehículos y multas.
                  </p>
                </div>
                {personas.length > 0 && (
                  <button
                    onClick={() =>
                      downloadCsv(
                        'personas_mdf.csv',
                        [
                          'Nombre',
                          'Apellidos',
                          'Parentesco',
                          'DNI',
                          'Soporte',
                          'Nacimiento',
                          'Validez DNI',
                          'Pasaporte',
                          'Validez Pasaporte',
                          'Validez Carnet',
                          'Nº Seguridad Social',
                          'Número TSI',
                          'Teléfono',
                          'Email',
                          'Ciudad',
                        ],
                        personas.map((p) => [
                          p.nombre,
                          p.apellidos,
                          p.parentesco,
                          p.dni,
                          p.num_soporte,
                          p.fecha_nacimiento,
                          p.fecha_validez,
                          p.pasaporte_num,
                          p.pasaporte_validez,
                          p.carnet_validez,
                          p.seguridad_social,
                          p.seguro_medico,
                          p.telefono,
                          p.email,
                          p.ciudad,
                        ])
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-300 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" /> Exportar CSV
                  </button>
                )}
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                {personas.length === 0 ? (
                  <div className="p-12 text-center">
                    <Users className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
                    <p className="text-sm text-zinc-300">No se encontraron personas</p>
                    {canEdit && (
                      <button
                        onClick={() => setPersonaModal({ open: true, item: null })}
                        className="mt-4 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white"
                      >
                        Registrar Primera Persona
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-[#0D0D11] text-xs text-zinc-400 border-b border-white/[0.08]">
                        <tr>
                          <th className="px-5 py-3.5 font-medium">Titular</th>
                          <th className="px-5 py-3.5 font-medium">DNI / Pasaporte</th>
                          <th className="px-5 py-3.5 font-medium">Nacimiento / Validez</th>
                          <th className="px-5 py-3.5 font-medium">Contacto</th>
                          <th className="px-5 py-3.5 font-medium">Registros</th>
                          <th className="px-5 py-3.5 font-medium text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {personas.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => openPersonaDetail(p.id)}
                            className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                          >
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-white">
                                {p.apellidos}, {p.nombre}
                              </div>
                              <div className="text-xs text-zinc-500">
                                {[p.parentesco, p.lugar_nacimiento].filter(Boolean).join(' · ') || '—'}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 font-mono tabular-nums">
                              <div className="text-red-400 font-medium">{p.dni}</div>
                              {p.num_soporte && (
                                <div className="text-xs text-zinc-500">Sop: {p.num_soporte}</div>
                              )}
                              {p.pasaporte_num && (
                                <div className="text-xs text-zinc-400">Pas: {p.pasaporte_num}</div>
                              )}
                            </td>
                            <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-zinc-300">
                              <div>Nac: {p.fecha_nacimiento || '—'}</div>
                              {(() => {
                                const exp = getExpirationStatus(p.fecha_validez);
                                const pasExp = getExpirationStatus(p.pasaporte_validez);
                                return (
                                  <>
                                    <div
                                      className={
                                        exp.status === 'expired'
                                          ? 'text-red-400'
                                          : exp.status === 'soon'
                                            ? 'text-amber-400'
                                            : 'text-zinc-500'
                                      }
                                    >
                                      DNI: {p.fecha_validez || '—'}
                                      {exp.status === 'expired' || exp.status === 'soon'
                                        ? ` (${exp.label})`
                                        : ''}
                                    </div>
                                    {p.pasaporte_validez && (
                                      <div
                                        className={
                                          pasExp.status === 'expired'
                                            ? 'text-red-400'
                                            : pasExp.status === 'soon'
                                              ? 'text-amber-400'
                                              : 'text-zinc-500'
                                        }
                                      >
                                        Pas: {p.pasaporte_validez}
                                        {pasExp.status === 'expired' || pasExp.status === 'soon'
                                          ? ` (${pasExp.label})`
                                          : ''}
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                            </td>
                            <td className="px-5 py-3.5 text-xs text-zinc-300">
                              <div className="font-mono tabular-nums">{p.telefono || '—'}</div>
                              <div className="text-zinc-500">{p.email || ''}</div>
                            </td>
                            <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-zinc-300">
                              {p.total_documentos ?? 0} docs · {p.total_vehiculos ?? 0} veh ·{' '}
                              {p.total_multas ?? 0} multas
                            </td>
                            <td
                              className="px-5 py-3.5 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => openPersonaDetail(p.id)}
                                  className="px-2.5 py-1.5 rounded-md text-xs text-red-400 hover:bg-red-950/30 font-medium whitespace-nowrap"
                                >
                                  Ver Ficha
                                </button>
                                {canEdit && (
                                  <>
                                    <button
                                      onClick={() => setPersonaModal({ open: true, item: p })}
                                      title="Editar"
                                      className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/5"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => requestDeletePersona(p)}
                                      title="Eliminar"
                                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'documentos' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold text-white tracking-tight">
                    Archivo Global de Documentos
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Haz clic en cualquier pasaporte, DNI o PDF para previsualizarlo sin bordes blancos y elegir el tamaño.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#121216] border border-white/[0.08]">
                  {DOC_FILTERS.map((f) => (
                    <button
                      key={f}
                      onClick={() => setDocFilter(f)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        docFilter === f
                          ? 'bg-red-600 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {documentos.length === 0 ? (
                <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-12 text-center">
                  <FileText className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
                  <p className="text-sm text-zinc-300">No hay documentos para este filtro</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {documentos.map((doc) => (
                    <div
                      key={doc.id}
                      onClick={() => setLightboxDoc(doc)}
                      className="group bg-[#121216] border border-white/[0.08] hover:border-red-500/40 rounded-xl overflow-hidden cursor-pointer transition-colors flex flex-col"
                    >
                      <div className="relative h-48 bg-[#09090B] overflow-hidden border-b border-white/[0.06]">
                        <DocCardPreview doc={doc} />
                        <div className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/75 border border-white/15 text-xs text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
                          <Expand className="w-3 h-3 text-red-400" /> Previsualizar
                        </div>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <div className="text-xs text-red-400 font-medium flex flex-wrap items-center gap-x-1.5">
                            <span>{doc.tipo}</span>
                            {doc.es_principal_dni === 1 && <span>· Principal</span>}
                            {doc.vehiculo_matricula && (
                              <span className="font-mono text-zinc-300">· {doc.vehiculo_matricula}</span>
                            )}
                          </div>
                          <h3 className="text-sm font-semibold text-white mt-1 line-clamp-1">
                            {doc.titulo}
                          </h3>
                          {doc.persona_id ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPersonaDetail(doc.persona_id!);
                              }}
                              className="text-xs text-zinc-400 hover:text-red-400 mt-1 text-left transition-colors"
                            >
                              {doc.persona_nombre} · <span className="font-mono">{doc.persona_dni}</span>
                            </button>
                          ) : doc.vehiculo_matricula ? (
                            <div className="text-xs text-zinc-400 mt-1 font-mono">
                              Vehículo {doc.vehiculo_matricula}
                              {doc.vehiculo_marca ? ` · ${doc.vehiculo_marca} ${doc.vehiculo_modelo || ''}` : ''}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs text-zinc-500">
                          <div className="min-w-0 font-mono tabular-nums truncate">
                            <span>{doc.fecha_documento || 'Sin fecha'}</span>
                            {doc.fecha_caducidad && (() => {
                              const exp = getExpirationStatus(doc.fecha_caducidad);
                              const isSilenced =
                                Number(doc.aviso_silenciado ?? 0) === 1 ||
                                silencedKeys.has(`documento:${doc.id}`);
                              return (
                                <span
                                  className={`ml-2 ${
                                    isSilenced
                                      ? 'text-zinc-500 line-through'
                                      : exp.status === 'expired'
                                        ? 'text-red-400'
                                        : exp.status === 'soon'
                                          ? 'text-amber-400'
                                          : 'text-zinc-400'
                                  }`}
                                >
                                  · Cad: {doc.fecha_caducidad}
                                  {isSilenced ? ' (Sil.)' : ''}
                                </span>
                              );
                            })()}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canEdit &&
                              doc.fecha_caducidad &&
                              (Number(doc.aviso_silenciado ?? 0) === 1 ||
                                silencedKeys.has(`documento:${doc.id}`) ||
                                getExpirationStatus(doc.fecha_caducidad).status !== 'ok') && (
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    const isSilenced =
                                      Number(doc.aviso_silenciado ?? 0) === 1 ||
                                      silencedKeys.has(`documento:${doc.id}`);
                                    await apiFetch(
                                      isSilenced
                                        ? '/api/vencimientos/unsilence'
                                        : '/api/vencimientos/silence',
                                      {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          key: `documento:${doc.id}`,
                                          target_date: doc.fecha_caducidad,
                                          motivo: 'Ya renovado / silenciado desde documentos',
                                        }),
                                      }
                                    );
                                    await loadAll();
                                  }}
                                  title={
                                    Number(doc.aviso_silenciado ?? 0) === 1 ||
                                    silencedKeys.has(`documento:${doc.id}`)
                                      ? 'Reactivar aviso de caducidad'
                                      : 'Ya lo sé / Silenciar aviso'
                                  }
                                  className={
                                    Number(doc.aviso_silenciado ?? 0) === 1 ||
                                    silencedKeys.has(`documento:${doc.id}`)
                                      ? 'text-emerald-400 hover:text-emerald-300'
                                      : 'text-amber-400 hover:text-amber-300'
                                  }
                                >
                                  {Number(doc.aviso_silenciado ?? 0) === 1 ||
                                  silencedKeys.has(`documento:${doc.id}`) ? (
                                    <Bell className="w-3.5 h-3.5" />
                                  ) : (
                                    <BellOff className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                downloadAuthenticatedFile(
                                  doc.archivo_url,
                                  doc.nombre_archivo || `${doc.titulo}.bin`
                                );
                              }}
                              title="Descargar archivo original"
                              className="inline-flex items-center gap-1 text-zinc-300 hover:text-white"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingDoc(doc);
                                }}
                                title="Editar parámetros del documento"
                                className="text-zinc-300 hover:text-white"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {doc.persona_id ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPersonaDetail(doc.persona_id!);
                                }}
                                className="text-zinc-300 hover:text-white"
                              >
                                Ficha
                              </button>
                            ) : doc.vehiculo_id ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const veh = vehiculos.find((item) => item.id === doc.vehiculo_id);
                                  if (veh) setVehiculoDocsTarget(veh);
                                }}
                                className="text-zinc-300 hover:text-white"
                              >
                                Vehículo
                              </button>
                            ) : null}
                            {canEdit && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDelete({
                                    label: `¿Eliminar el documento "${doc.titulo}"?`,
                                    onConfirm: async () => {
                                      await apiFetch(`/api/documentos/${doc.id}`, { method: 'DELETE' });
                                      await loadAll();
                                    },
                                  });
                                }}
                                title="Eliminar documento"
                                className="text-zinc-400 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : tab === 'vehiculos' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold text-white tracking-tight">
                    Vehículos Asignados
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Control de matrículas, propietarios asignados, fechas de ITV, aseguradoras y bastidor.
                  </p>
                </div>
                {vehiculos.length > 0 && (
                  <button
                    onClick={() =>
                      downloadCsv(
                        'vehiculos_mdf.csv',
                        [
                          'Matrícula',
                          'Marca',
                          'Modelo',
                          'Año',
                          'Titular',
                          'DNI Titular',
                          'ITV',
                          'Aseguradora',
                          'Póliza',
                          'Caducidad Seguro',
                          'Bastidor',
                          'Estado',
                        ],
                        vehiculos.map((v) => [
                          v.matricula,
                          v.marca,
                          v.modelo,
                          v.anio,
                          v.persona_nombre,
                          v.persona_dni,
                          v.fecha_itv,
                          v.seguro_compania,
                          v.num_poliza,
                          v.fecha_seguro,
                          v.bastidor,
                          v.estado,
                        ])
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-300 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" /> Exportar CSV
                  </button>
                )}
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                {vehiculos.length === 0 ? (
                  <div className="p-12 text-center">
                    <Car className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
                    <p className="text-sm text-zinc-300">No hay vehículos registrados</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-[#0D0D11] text-xs text-zinc-400 border-b border-white/[0.08]">
                        <tr>
                          <th className="px-5 py-3.5 font-medium">Matrícula</th>
                          <th className="px-5 py-3.5 font-medium">Vehículo</th>
                          <th className="px-5 py-3.5 font-medium">Titular Asignado</th>
                          <th className="px-5 py-3.5 font-medium">ITV / Seguro</th>
                          <th className="px-5 py-3.5 font-medium">Documentos</th>
                          <th className="px-5 py-3.5 font-medium">Estado</th>
                          {canEdit && <th className="px-5 py-3.5 font-medium text-right">Acciones</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {vehiculos.map((v) => (
                          <tr
                            key={v.id}
                            onClick={() => setVehiculoDocsTarget(v)}
                            className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                          >
                            <td className="px-5 py-3.5 font-mono tabular-nums font-semibold text-red-400">
                              {v.matricula}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-white">
                                {v.marca} {v.modelo}
                              </div>
                              <div className="text-xs text-zinc-500 font-mono">
                                {[v.anio, v.color, v.bastidor].filter(Boolean).join(' · ') || '—'}
                              </div>
                            </td>
                            <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                              {v.persona_id ? (
                                <button
                                  onClick={() => openPersonaDetail(v.persona_id!)}
                                  className="text-left hover:text-red-400 transition-colors"
                                >
                                  <div className="text-sm text-zinc-200">{v.persona_nombre}</div>
                                  <div className="text-xs font-mono text-zinc-500">{v.persona_dni}</div>
                                </button>
                              ) : (
                                <span className="text-xs text-zinc-500">Sin asignar</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-xs text-zinc-300">
                              {(() => {
                                const itvExp = getExpirationStatus(v.fecha_itv);
                                const segExp = getExpirationStatus(v.fecha_seguro);
                                return (
                                  <>
                                    <div
                                      className={`font-mono tabular-nums ${
                                        itvExp.status === 'expired'
                                          ? 'text-red-400'
                                          : itvExp.status === 'soon'
                                            ? 'text-amber-400'
                                            : ''
                                      }`}
                                    >
                                      ITV: {v.fecha_itv || '—'}
                                      {itvExp.status === 'expired' || itvExp.status === 'soon'
                                        ? ` (${itvExp.label})`
                                        : ''}
                                    </div>
                                    <div className="text-zinc-500">
                                      {v.seguro_compania || 'Sin seguro'}
                                      {v.num_poliza ? ` · Pól. ${v.num_poliza}` : ''}
                                    </div>
                                    {v.fecha_seguro && (
                                      <div
                                        className={`font-mono tabular-nums ${
                                          segExp.status === 'expired'
                                            ? 'text-red-400'
                                            : segExp.status === 'soon'
                                              ? 'text-amber-400'
                                              : 'text-zinc-500'
                                        }`}
                                      >
                                        Seguro: {v.fecha_seguro}
                                        {segExp.status === 'expired' || segExp.status === 'soon'
                                          ? ` (${segExp.label})`
                                          : ''}
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                            </td>
                            <td className="px-5 py-3.5 text-xs" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => setVehiculoDocsTarget(v)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:border-red-500/40 text-xs text-zinc-200 transition-colors whitespace-nowrap"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-red-400" />
                                <span>{v.total_documentos ?? 0} docs</span>
                              </button>
                            </td>
                            <td className="px-5 py-3.5 text-xs">
                              <span
                                className={
                                  v.estado === 'Activo'
                                    ? 'text-emerald-400 font-medium'
                                    : v.estado === 'Baja temporal'
                                      ? 'text-amber-400 font-medium'
                                      : 'text-zinc-400'
                                }
                              >
                                {v.estado}
                              </span>
                            </td>
                            {canEdit && (
                              <td className="px-5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUploadDefaultVehiculoId(v.id);
                                      setUploadModalOpen(true);
                                    }}
                                    title="Subir documento al vehículo"
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs text-zinc-200 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                                  >
                                    <Upload className="w-3.5 h-3.5" />
                                    <span className="hidden xl:inline">Subir</span>
                                  </button>
                                  <button
                                    onClick={() => setVehiculoModal({ open: true, item: v })}
                                    title="Editar vehículo"
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/5"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() =>
                                      setConfirmDelete({
                                        label: `¿Eliminar el vehículo ${v.matricula} (${v.marca} ${v.modelo})?`,
                                        onConfirm: async () => {
                                          await apiFetch(`/api/vehiculos/${v.id}`, { method: 'DELETE' });
                                          await loadAll();
                                        },
                                      })
                                    }
                                    title="Eliminar vehículo"
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold text-white tracking-tight">
                    Archivo de Multas
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Sube el documento o foto de cada multa y relaciónala directamente con una persona y un vehículo.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {multas.length > 0 && (
                    <button
                      onClick={() =>
                        downloadCsv(
                          'multas_mdf.csv',
                          ['Expediente', 'Concepto', 'Persona', 'DNI', 'Matrícula', 'Fecha', 'Lugar', 'Estado'],
                          multas.map((m) => [
                            m.numero_expediente,
                            m.concepto,
                            m.persona_nombre,
                            m.persona_dni,
                            m.vehiculo_matricula,
                            m.fecha_infraccion,
                            m.lugar,
                            m.estado,
                          ])
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-300 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#121216] border border-white/[0.08]">
                    {MULTA_FILTERS.map((f) => (
                      <button
                        key={f}
                        onClick={() => setMultaFilter(f)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          multaFilter === f
                            ? 'bg-red-600 text-white'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                {multas.length === 0 ? (
                  <div className="p-12 text-center">
                    <ReceiptText className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
                    <p className="text-sm text-zinc-300">No hay multas registradas</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-[#0D0D11] text-xs text-zinc-400 border-b border-white/[0.08]">
                        <tr>
                          <th className="px-5 py-3.5 font-medium">Expediente</th>
                          <th className="px-5 py-3.5 font-medium">Concepto</th>
                          <th className="px-5 py-3.5 font-medium">Persona y Vehículo</th>
                          <th className="px-5 py-3.5 font-medium">Fecha</th>
                          <th className="px-5 py-3.5 font-medium">Documento</th>
                          <th className="px-5 py-3.5 font-medium">Estado</th>
                          {canEdit && <th className="px-5 py-3.5 font-medium text-right">Acciones</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {multas.map((m) => (
                          <tr key={m.id} className="hover:bg-white/[0.02]">
                            <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-zinc-300">
                              {m.numero_expediente}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-white max-w-xs truncate">
                                {m.concepto}
                              </div>
                              {m.lugar && <div className="text-xs text-zinc-500">{m.lugar}</div>}
                            </td>
                            <td className="px-5 py-3.5">
                              <button
                                onClick={() => openPersonaDetail(m.persona_id)}
                                className="text-left hover:text-red-400 transition-colors"
                              >
                                <div className="text-xs font-medium text-zinc-200">
                                  {m.persona_nombre}
                                </div>
                                <div className="text-xs font-mono text-zinc-500">
                                  {m.vehiculo_matricula
                                    ? `${m.vehiculo_matricula}${m.vehiculo_marca ? ` · ${m.vehiculo_marca}` : ''}`
                                    : 'Sin vehículo'}
                                </div>
                              </button>
                            </td>
                            <td className="px-5 py-3.5 font-mono tabular-nums text-xs text-zinc-300">
                              {m.fecha_infraccion}
                            </td>
                            <td className="px-5 py-3.5 text-xs">
                              {m.archivo_url ? (
                                <div className="inline-flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxDoc({
                                        id: -m.id,
                                        persona_id: m.persona_id,
                                        titulo: `Multa ${m.numero_expediente} — ${m.concepto}`,
                                        tipo: 'Multa PDF',
                                        es_principal_dni: 0,
                                        archivo_url: m.archivo_url!,
                                        nombre_archivo: m.nombre_archivo,
                                        mime_type: m.mime_type,
                                        crop_x: 0,
                                        crop_y: 0,
                                        crop_w: 100,
                                        crop_h: 100,
                                        rotacion: 0,
                                        preview_size: 'lg',
                                        fecha_documento: m.fecha_infraccion,
                                        notas: m.notas,
                                        persona_nombre: m.persona_nombre,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 whitespace-nowrap"
                                  >
                                    <Expand className="w-3.5 h-3.5" />
                                    Ver
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadAuthenticatedFile(
                                        m.archivo_url!,
                                        m.nombre_archivo || `multa_${m.numero_expediente}.bin`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-zinc-300 hover:text-white whitespace-nowrap"
                                    title="Descargar adjunto de multa"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    Descargar
                                  </button>
                                </div>
                              ) : (
                                <span className="text-zinc-500">Sin adjunto</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-xs">
                              <span
                                className={`font-medium ${
                                  m.estado === 'Pagada' || m.estado === 'Gestionada'
                                    ? 'text-emerald-400'
                                    : m.estado === 'Recurrida'
                                      ? 'text-amber-400'
                                      : 'text-red-400'
                                }`}
                              >
                                {m.estado}
                              </span>
                            </td>
                            {canEdit && (
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  {m.estado === 'Pendiente' && (
                                    <button
                                      onClick={async () => {
                                        await apiFetch(`/api/multas/${m.id}/estado`, {
                                          method: 'PATCH',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({ estado: 'Gestionada' }),
                                        });
                                        await loadAll();
                                      }}
                                      title="Marcar como gestionada"
                                      className="p-1.5 rounded-md text-emerald-400 hover:bg-emerald-950/30"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    onClick={() => setMultaModal({ open: true, item: m })}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/5"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() =>
                                      setConfirmDelete({
                                        label: `¿Eliminar la multa ${m.numero_expediente}?`,
                                        onConfirm: async () => {
                                          await apiFetch(`/api/multas/${m.id}`, { method: 'DELETE' });
                                          await loadAll();
                                        },
                                      })
                                    }
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {canEdit && personaModal.open && (
        <PersonaModal
          initial={personaModal.item}
          onClose={() => setPersonaModal({ open: false })}
          onSaved={loadAll}
        />
      )}

      {canEdit && uploadModalOpen && (
        <DocumentoUploadModal
          personas={personas}
          vehiculos={vehiculos}
          defaultVehiculoId={uploadDefaultVehiculoId}
          onClose={() => {
            setUploadModalOpen(false);
            setUploadDefaultVehiculoId(undefined);
          }}
          onUploaded={loadAll}
        />
      )}

      {vehiculoDocsTarget && (
        <VehiculoDocumentsModal
          vehiculo={vehiculoDocsTarget}
          personas={personas}
          vehiculos={vehiculos}
          canEdit={canEdit}
          onClose={() => setVehiculoDocsTarget(null)}
          onUpdated={loadAll}
          onOpenPersona={(pid) => openPersonaDetail(pid)}
        />
      )}

      {canEdit && vehiculoModal.open && (
        <VehiculoModal
          personas={personas}
          initial={vehiculoModal.item}
          onClose={() => setVehiculoModal({ open: false })}
          onSaved={loadAll}
        />
      )}

      {canEdit && multaModal.open && (
        <MultaModal
          personas={personas}
          vehiculos={vehiculos}
          initial={multaModal.item}
          onClose={() => setMultaModal({ open: false })}
          onSaved={loadAll}
        />
      )}

      {canEdit && editingDoc && (
        <DocumentoEditModal
          doc={editingDoc}
          personas={personas}
          vehiculos={vehiculos}
          onClose={() => setEditingDoc(null)}
          onSaved={loadAll}
        />
      )}

      {changePassOpen && <ChangePasswordModal onClose={() => setChangePassOpen(false)} />}

      {lightboxDoc && (
        <DocumentLightboxModal
          documento={lightboxDoc}
          allDocs={lightboxDoc.id > 0 ? documentos : undefined}
          canEdit={canEdit}
          onClose={() => setLightboxDoc(null)}
          onSelectDoc={(next) => setLightboxDoc(next)}
          onEditDoc={canEdit ? (doc) => setEditingDoc(doc) : undefined}
          onOpenPersona={(pid) => openPersonaDetail(pid)}
          onOpenCrop={
            lightboxDoc.persona_id
              ? (doc) => {
                  if (doc.persona_id) openPersonaDetail(doc.persona_id);
                }
              : undefined
          }
          onSaveCropAndSize={async (docId, payload) => {
            await apiFetch(`/api/documentos/${docId}/crop`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            await loadAll();
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="w-full max-w-md bg-[#121216] border border-red-500/30 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">Confirmar eliminación</h3>
            <p className="text-sm text-zinc-300 leading-relaxed">{confirmDelete.label}</p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-lg border border-white/10 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancelar
              </button>
              <button
                onClick={async () => {
                  const fn = confirmDelete.onConfirm;
                  setConfirmDelete(null);
                  await fn();
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
