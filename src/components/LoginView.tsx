import React, { useState } from 'react';
import { Database, Lock, ShieldCheck, User } from 'lucide-react';
import type { AuthUser } from '../types';

interface Props {
  needsSetup: boolean;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export function LoginView({ needsSetup, onAuthenticated }: Props) {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [nombreCompleto, setNombreCompleto] = useState('Administrador Principal');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (needsSetup && password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const payload = needsSetup
        ? { username, nombre_completo: nombreCompleto, password }
        : { username, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const raw = await res.text();
      let data: { error?: string; token?: string; user?: AuthUser } = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        throw new Error(`El servidor devolvió una respuesta inesperada (${res.status}).`);
      }
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'No se pudo iniciar sesión');
      }
      onAuthenticated(data.token, data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#121216] border border-white/[0.08] rounded-xl p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">
              CrimsonDB
            </h1>
            <p className="text-xs text-zinc-400">
              {needsSetup
                ? 'Configuración inicial de administrador'
                : 'Acceso privado a expedientes'}
            </p>
          </div>
        </div>

        {needsSetup && (
          <div className="mb-5 p-3.5 rounded-lg bg-red-950/30 border border-red-500/30 text-xs text-zinc-300 leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>
              Crea la primera cuenta de administrador. Después podrás dar de alta usuarios de{' '}
              <strong className="text-white">Solo Consulta</strong> o{' '}
              <strong className="text-white">Edición</strong> desde el panel de administración.
            </span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-950/60 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Nombre de usuario
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                required
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={needsSetup ? 'admin' : 'Tu usuario'}
                className="w-full bg-[#09090B] border border-white/10 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Nombre completo
              </label>
              <input
                required
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                placeholder="Administrador Principal"
                className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Contraseña {needsSetup ? '(mín. 6 caracteres)' : ''}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#09090B] border border-white/10 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Repetir contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  required
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[#09090B] border border-white/10 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors mt-2"
          >
            {loading
              ? 'Verificando...'
              : needsSetup
                ? 'Crear Administrador y Entrar'
                : 'Iniciar Sesión'}
          </button>
        </form>
      </div>
    </div>
  );
}
