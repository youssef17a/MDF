export type PreviewSizeKey = 'card' | 'passport' | 'md' | 'lg' | 'full';

export const PREVIEW_SIZE_PRESETS: Array<{
  key: PreviewSizeKey;
  label: string;
  px: number | null;
}> = [
  { key: 'card', label: 'Tarjeta (340px)', px: 340 },
  { key: 'passport', label: 'Pasaporte (480px)', px: 480 },
  { key: 'md', label: 'Mediano (640px)', px: 640 },
  { key: 'lg', label: 'Grande (860px)', px: 860 },
  { key: 'full', label: 'Completo', px: null },
];

export function getPreviewWidthPx(sizeKey?: string | null): number | null {
  if (!sizeKey) return 640;
  if (sizeKey.startsWith('px:')) {
    const val = Number(sizeKey.slice(3));
    return Number.isFinite(val) && val >= 220 ? Math.min(1200, val) : 640;
  }
  const found = PREVIEW_SIZE_PRESETS.find((p) => p.key === sizeKey);
  return found ? found.px : 640;
}

export function getExpirationStatus(dateStr?: string | null): {
  status: 'none' | 'expired' | 'soon' | 'ok';
  label: string;
  urgent?: boolean;
  days?: number;
} {
  if (!dateStr) return { status: 'none', label: '' };
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return { status: 'none', label: '' };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { status: 'expired', label: `Caducado (${Math.abs(diffDays)}d)`, urgent: true, days: diffDays };
  }
  if (diffDays <= 60) {
    return {
      status: 'soon',
      label: diffDays === 0 ? 'Caduca hoy' : `Caduca en ${diffDays}d`,
      urgent: diffDays <= 7,
      days: diffDays,
    };
  }
  return { status: 'ok', label: 'Vigente', urgent: false, days: diffDays };
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((row) => row.map(escapeCell).join(';')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
