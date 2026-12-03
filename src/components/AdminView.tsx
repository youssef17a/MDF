import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Mail, Plus, Server, Shield, Trash2, UserCheck, Users, UserX } from 'lucide-react';
import { apiFetch, apiJson } from '../lib/api';
import type { AdminUser, AuthUser, UserRole } from '../types';
import { SmtpConfigView } from './SmtpConfigView';
import { UbuntuServerView } from './UbuntuServerView';

interface Props {
  currentUser: AuthUser;
}

const ROLE_LABELS: Record<UserRole, string> = {
  consulta: 'Solo consulta',
  editor: 'Consultar y editar',
  admin: 'Administrador',
};

export function AdminView({ currentUser }: Props) {
  const [subTab, setSubTab] = useState<'usuarios' | 'smtp' | 'ubuntu'>('usuarios');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Formulario nuevo usuario
  const [showCreate, setShowCreate] = useState(false);
  const [username, setUsername] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<UserRole>('consulta');
  const [saving, setSaving] = useState(false);

  // Modal cambiar contraseña a otro usuario
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetPass, setResetPass] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiJson<AdminUser[]>('/api/admin/users');
      setUsers(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error cargando usuarios');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await apiJson('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          nombre_completo: nombreCompleto,
          password,
          rol,
        }),
      });
      setUsername('');
      setNombreCompleto('');
      setPassword('');
      setRol('consulta');
      setShowCreate(false);
      await loadUsers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el usuario');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUser = async (id: number, patch: Record<string, unknown>) => {
    setError('');
    try {
      const res = await apiFetch(`/api/admin/users/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando usuario');
      await loadUsers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error actualizando usuario');
    }
  };

  const handleDeleteUser = async (id: number) => {
    setError('');
    try {
      const res = await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando usuario');
      await loadUsers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error eliminando usuario');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">
            Panel de Administración
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Gestión de cuentas de acceso con permisos de consulta o edición y despliegue privado para Ubuntu Server.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#121216] border border-white/[0.08]">
          <button
            onClick={() => setSubTab('usuarios')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'usuarios' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Usuarios y Permisos ({users.length})
          </button>
          <button
            onClick={() => setSubTab('smtp')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'smtp' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Correo SMTP y Alertas
          </button>
          <button
            onClick={() => setSubTab('ubuntu')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'ubuntu' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            Ubuntu Server (PHP)
          </button>
        </div>
      </div>

      {subTab === 'ubuntu' ? (
        <UbuntuServerView />
      ) : subTab === 'smtp' ? (
        <SmtpConfigView />
      ) : (
        <div className="space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Shield className="w-4 h-4 text-red-400" />
              <span>
                Solo los administradores acceden a esta sección. Los usuarios de{' '}
                <strong className="text-zinc-200">Solo consulta</strong> no pueden crear, modificar ni borrar datos.
              </span>
            </div>

            <button
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              {showCreate ? 'Ocultar formulario' : 'Crear Usuario'}
            </button>
          </div>

          {showCreate && (
            <form
              onSubmit={handleCreateUser}
              className="bg-[#121216] border border-white/[0.08] rounded-xl p-6 space-y-4"
            >
              <h2 className="text-sm font-semibold text-white">Nuevo Usuario del Sistema</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Usuario (login) *
                  </label>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ej. juan.perez"
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Nombre completo *
                  </label>
                  <input
                    required
                    value={nombreCompleto}
                    onChange={(e) => setNombreCompleto(e.target.value)}
                    placeholder="Juan Pérez"
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Permisos / Rol *
                  </label>
                  <select
                    value={rol}
                    onChange={(e) => setRol(e.target.value as UserRole)}
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                  >
                    <option value="consulta">Solo consulta (lectura)</option>
                    <option value="editor">Consultar y editar</option>
                    <option value="admin">Administrador total</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Contraseña inicial (mín. 6) *
                  </label>
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-white/10 text-xs text-zinc-300 hover:bg-white/5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white"
                >
                  {saving ? 'Creando...' : 'Guardar Usuario'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-8 text-sm text-zinc-400">Cargando usuarios...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#0D0D11] text-xs text-zinc-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="px-5 py-3.5 font-medium">Usuario</th>
                      <th className="px-5 py-3.5 font-medium">Nombre</th>
                      <th className="px-5 py-3.5 font-medium">Nivel de acceso</th>
                      <th className="px-5 py-3.5 font-medium">Estado</th>
                      <th className="px-5 py-3.5 font-medium text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {users.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      return (
                        <tr key={u.id} className="hover:bg-white/[0.02]">
                          <td className="px-5 py-3.5 font-mono text-xs text-white">
                            {u.username}
                            {isSelf && <span className="text-red-400 ml-2">(tú)</span>}
                          </td>
                          <td className="px-5 py-3.5 text-zinc-200">{u.nombre_completo}</td>
                          <td className="px-5 py-3.5">
                            <select
                              disabled={isSelf}
                              aria-label={`Permisos de ${u.username}`}
                              value={u.rol}
                              onChange={(e) => handleUpdateUser(u.id, { rol: e.target.value })}
                              className="bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 disabled:opacity-60 focus:outline-none focus:border-red-500"
                            >
                              <option value="consulta">{ROLE_LABELS.consulta}</option>
                              <option value="editor">{ROLE_LABELS.editor}</option>
                              <option value="admin">{ROLE_LABELS.admin}</option>
                            </select>
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            <span className={u.activo === 1 ? 'text-emerald-400' : 'text-zinc-500'}>
                              {u.activo === 1 ? 'Activo' : 'Desactivado'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPass('');
                                }}
                                title="Cambiar contraseña"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-zinc-300 hover:text-white hover:bg-white/5"
                              >
                                <KeyRound className="w-3.5 h-3.5" /> Clave
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    onClick={() => handleUpdateUser(u.id, { activo: u.activo !== 1 })}
                                    title={u.activo === 1 ? 'Desactivar usuario' : 'Activar usuario'}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/5"
                                  >
                                    {u.activo === 1 ? (
                                      <UserX className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                                    )}
                                  </button>
                                  <button
                                    onClick={() => handleDeleteUser(u.id)}
                                    title="Eliminar usuario"
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal para restablecer clave de un usuario */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md bg-[#121216] border border-white/10 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">
              Cambiar contraseña de {resetTarget.username}
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleUpdateUser(resetTarget.id, { password: resetPass });
                setResetTarget(null);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Nueva contraseña (mínimo 6 caracteres)
                </label>
                <input
                  required
                  minLength={6}
                  type="password"
                  autoFocus
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-lg border border-white/10 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white"
                >
                  Guardar Contraseña
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
