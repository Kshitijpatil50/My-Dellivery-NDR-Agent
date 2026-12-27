import type { ConsoleConversation } from '../types';

export const FIRST_CONTACT_SLA_MIN = 30;
export const RESOLVE_SLA_MIN = 120;
export const AT_RISK_SLA_MIN = 90;

export type SlaTier = 'resolved' | 'breached' | 'at_risk' | 'on_track';
export type QueueSortMode = 'priority' | 'sla_oldest' | 'recent';

export interface SlaStatus {
  elapsedMin: number;
  remainingMin: number | null;
  tier: SlaTier;
  label: string;
  priorityRank: number;
}

const TERMINAL_STATES = new Set(['RESOLVED', 'CLOSED', 'OPTED_OUT']);

function formatDuration(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function getSlaStatus(
  conv: Pick<
    ConsoleConversation,
    'state' | 'created_at' | 'resolved_at' | 'needs_human' | 'takeover' | 'reminder_sent'
  >,
  nowMs: number
): SlaStatus {
  const createdMs = Date.parse(conv.created_at);
  const safeCreatedMs = Number.isFinite(createdMs) ? createdMs : nowMs;

  if (TERMINAL_STATES.has(conv.state)) {
    const endMs = conv.resolved_at ? Date.parse(conv.resolved_at) : nowMs;
    const elapsedMin = Math.max(0, ((Number.isFinite(endMs) ? endMs : nowMs) - safeCreatedMs) / 60_000);
    const label =
      conv.state === 'RESOLVED'
        ? `Done in ${formatDuration(elapsedMin)}`
        : conv.state === 'OPTED_OUT'
          ? 'Opted out'
          : 'Closed';
    return {
      elapsedMin,
      remainingMin: null,
      tier: 'resolved',
      label,
      priorityRank: 6,
    };
  }

  const elapsedMin = Math.max(0, (nowMs - safeCreatedMs) / 60_000);
  const remainingMin = RESOLVE_SLA_MIN - elapsedMin;

  let tier: SlaTier = 'on_track';
  let label = `${formatDuration(remainingMin)} left`;
  if (remainingMin < 0) {
    tier = 'breached';
    label = `${formatDuration(-remainingMin)} overdue`;
  } else if (elapsedMin >= AT_RISK_SLA_MIN || conv.reminder_sent) {
    tier = 'at_risk';
    label = `${formatDuration(remainingMin)} left`;
  }

  let priorityRank = 4;
  if (conv.state === 'NEEDS_HUMAN' || conv.needs_human) {
    priorityRank = 0;
  } else if (tier === 'breached') {
    priorityRank = 1;
  } else if (tier === 'at_risk') {
    priorityRank = 2;
  } else if (conv.state === 'AWAITING_CONFIRM' || conv.state === 'WRITING') {
    priorityRank = 3;
  } else if (conv.takeover) {
    priorityRank = 5;
  }

  return {
    elapsedMin,
    remainingMin,
    tier,
    label,
    priorityRank,
  };
}

export function sortConversations(
  list: ConsoleConversation[],
  sortMode: QueueSortMode,
  nowMs: number
): ConsoleConversation[] {
  const copy = [...list];
  if (sortMode === 'recent') {
    return copy.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  }
  if (sortMode === 'sla_oldest') {
    return copy.sort((a, b) => {
      const sa = getSlaStatus(a, nowMs);
      const sb = getSlaStatus(b, nowMs);
      const aTerminal = sa.remainingMin === null ? 1 : 0;
      const bTerminal = sb.remainingMin === null ? 1 : 0;
      if (aTerminal !== bTerminal) return aTerminal - bTerminal;
      return Date.parse(a.created_at) - Date.parse(b.created_at);
    });
  }
  // Priority: needs human -> SLA breached -> SLA at risk -> awaiting confirm -> active -> takeover -> closed
  return copy.sort((a, b) => {
    const sa = getSlaStatus(a, nowMs);
    const sb = getSlaStatus(b, nowMs);
    if (sa.priorityRank !== sb.priorityRank) return sa.priorityRank - sb.priorityRank;
    if (sa.remainingMin !== null && sb.remainingMin !== null) {
      return sa.remainingMin - sb.remainingMin;
    }
    return Date.parse(b.updated_at) - Date.parse(a.updated_at);
  });
}
