import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, Server, Terminal } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { UbuntuKitFile } from '../types';

export function UbuntuServerView() {
  const [files, setFiles] = useState<UbuntuKitFile[]>([]);
  const [activePath, setActivePath] = useState<string>('install.sh');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [downloadingBundle, setDownloadingBundle] = useState(false);

  useEffect(() => {
    apiFetch('/api/ubuntu-kit')
      .then((r) => r.json())
      .then((data) => {
        const list: UbuntuKitFile[] = data.files || [];
        setFiles(list);
        if (list.length > 0) setActivePath(list[0].path);
      })
      .finally(() => setLoading(false));
  }, []);

  const currentFile = files.find((f) => f.path === activePath) || files[0];

  const handleCopy = async () => {
    if (!currentFile) return;
    await navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadSingle = () => {
    if (!currentFile) return;
    const blob = new Blob([currentFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFile.path.split('/').pop() || 'archivo.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBundle = async () => {
    setDownloadingBundle(true);
    try {
      const res = await apiFetch('/api/ubuntu-kit/bundle');
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'instalar_expediente_ubuntu.sh';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingBundle(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white tracking-tight">
            Paquete de Montaje para Ubuntu Server (PHP + MariaDB)
          </h2>
          <p className="text-sm text-zinc-400 mt-1 max-w-2xl">
            Archivos PHP con login, roles y control de documentos, esquema MariaDB, seguridad Apache y script de
            instalación automática para desplegar en tu servidor Ubuntu.
          </p>
        </div>

        <button
          onClick={handleDownloadBundle}
          disabled={downloadingBundle}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          {downloadingBundle ? 'Generando...' : 'Descargar Instalador Completo (.sh)'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-red-400">
            <Terminal className="w-4 h-4" /> 01. Descargar y subir al servidor
          </div>
          <p className="text-xs text-zinc-300 mt-2 leading-relaxed">
            Descarga el instalador <span className="font-mono text-white">instalar_expediente_ubuntu.sh</span> y
            cópialo a tu servidor Ubuntu 22.04 o 24.04 por SCP o SFTP.
          </p>
        </div>

        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-red-400">
            <Server className="w-4 h-4" /> 02. Ejecutar script de montaje
          </div>
          <pre className="mt-2 p-2.5 rounded-lg bg-[#09090B] border border-white/[0.06] font-mono text-xs text-zinc-200 overflow-x-auto">
            sudo bash instalar_expediente_ubuntu.sh
          </pre>
        </div>

        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-red-400">
            <FileCode2 className="w-4 h-4" /> 03. Datos locales en Ubuntu
          </div>
          <p className="text-xs text-zinc-300 mt-2 leading-relaxed">
            Crea la base <span className="font-mono text-white">expediente_db</span> en MariaDB y guarda las fotos
            de DNI, multas y PDFs en <span className="font-mono text-white">/var/www/expediente/uploads</span>.
          </p>
        </div>
      </div>

      <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[500px]">
        <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0d0d11] p-3">
          <div className="px-2 py-1.5 text-xs font-medium text-zinc-400">
            Archivos incluidos ({files.length})
          </div>
          <div className="mt-1 space-y-0.5">
            {files.map((f) => {
              const active = f.path === currentFile?.path;
              return (
                <button
                  key={f.path}
                  onClick={() => setActivePath(f.path)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors truncate ${
                    active
                      ? 'bg-red-600 text-white font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.04]'
                  }`}
                >
                  {f.path}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-9 flex flex-col min-w-0">
          <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-[#101014]">
            <span className="font-mono text-xs text-zinc-200 truncate">
              ubuntu-server-php/{currentFile?.path || ''}
            </span>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs text-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar código'}
              </button>
              <button
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs text-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> Archivo
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto bg-[#09090B] p-4">
            {loading ? (
              <div className="text-xs text-zinc-500 font-mono">Cargando archivos del servidor...</div>
            ) : (
              <pre className="font-mono text-xs text-zinc-200 leading-relaxed whitespace-pre">
                {currentFile?.content}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
