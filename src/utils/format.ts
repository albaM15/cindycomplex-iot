const timeFormatter = new Intl.DateTimeFormat('es-ES', {
  hour: '2-digit',
  minute: '2-digit',
});

const clockFormatter = new Intl.DateTimeFormat('es-ES', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const shortDateFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const relativeFormatter = new Intl.RelativeTimeFormat('es-ES', {
  numeric: 'auto',
});

export function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return shortDateFormatter.format(date);
}

export function formatClock(value?: string | number): string {
  if (value === undefined) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return clockFormatter.format(date);
}

export function formatFriendlyTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return 'Ahora';
  if (absSec < 3600) {
    return relativeFormatter.format(Math.round(diffSec / 60), 'minute');
  }

  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return `Hoy, ${timeFormatter.format(date)}`;
  }

  return dateTimeFormatter.format(date);
}

export function formatSince(ms: number | null): string {
  if (ms === null) return 'Sin lecturas';
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 5) return 'Hace un instante';
  if (sec < 60) return `Hace ${sec} s`;
  return relativeFormatter.format(-Math.round(sec / 60), 'minute');
}

export function describeSignal(rssi?: number): { label: string; level: 0 | 1 | 2 | 3 } {
  if (rssi === undefined) return { label: 'Sin datos', level: 0 };
  if (rssi >= -60) return { label: 'Excelente', level: 3 };
  if (rssi >= -70) return { label: 'Buena', level: 2 };
  if (rssi >= -80) return { label: 'Débil', level: 1 };
  return { label: 'Muy débil', level: 0 };
}
