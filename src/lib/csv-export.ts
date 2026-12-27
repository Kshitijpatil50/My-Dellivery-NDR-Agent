import { getSlaStatus } from './sla';
import type { ConsoleConversation } from '../types';

function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildQueueCsv(conversations: ConsoleConversation[], nowMs: number = Date.now()): string {
  const headers = [
    'awb',
    'brand',
    'state',
    'reason_code',
    'language',
    'city',
    'pincode',
    'cod_amount',
    'attempt_no',
    'needs_human',
    'takeover',
    'resolved_action',
    'sla_tier',
    'sla_status',
    'created_at',
    'resolved_at',
  ];

  const rows = conversations.map((c) => {
    const sla = getSlaStatus(c, nowMs);
    return [
      c.awb,
      c.brand,
      c.state,
      c.reason_code,
      c.language,
      c.city,
      c.pincode,
      c.cod_amount,
      c.attempt_no,
      c.needs_human,
      c.takeover,
      c.resolved_action || '',
      sla.tier,
      sla.label,
      c.created_at,
      c.resolved_at || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function downloadCsvFile(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
