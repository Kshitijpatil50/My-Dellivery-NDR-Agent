import { getSlaStatus } from './sla';
import type { ConsoleConversation } from '../types';

export type ChimeStyle = 'bell' | 'ping' | 'urgent';
export type AlertTriggerMode = 'high_priority' | 'needs_human_only' | 'all_new';

export interface AlertPrefs {
  audioEnabled: boolean;
  desktopEnabled: boolean;
  volume: number; // 0.0 to 1.0
  chimeStyle: ChimeStyle;
  triggerMode: AlertTriggerMode;
}

export const ALERT_PREFS_STORAGE_KEY = 'dellivery_ndr_alert_prefs_v1';
export const HIGH_COD_THRESHOLD_INR = 1500;

export const DEFAULT_ALERT_PREFS: AlertPrefs = {
  audioEnabled: true,
  desktopEnabled: false,
  volume: 0.65,
  chimeStyle: 'bell',
  triggerMode: 'high_priority',
};

const VALID_CHIMES: ReadonlySet<string> = new Set(['bell', 'ping', 'urgent']);
const VALID_TRIGGERS: ReadonlySet<string> = new Set(['high_priority', 'needs_human_only', 'all_new']);

export function normalizeAlertPrefs(raw: unknown): AlertPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ALERT_PREFS };
  }
  const obj = raw as Partial<Record<keyof AlertPrefs, unknown>>;
  const volumeNum = typeof obj.volume === 'number' && Number.isFinite(obj.volume) ? obj.volume : DEFAULT_ALERT_PREFS.volume;
  return {
    audioEnabled: typeof obj.audioEnabled === 'boolean' ? obj.audioEnabled : DEFAULT_ALERT_PREFS.audioEnabled,
    desktopEnabled: typeof obj.desktopEnabled === 'boolean' ? obj.desktopEnabled : DEFAULT_ALERT_PREFS.desktopEnabled,
    volume: Math.min(1, Math.max(0, Math.round(volumeNum * 100) / 100)),
    chimeStyle: typeof obj.chimeStyle === 'string' && VALID_CHIMES.has(obj.chimeStyle)
      ? (obj.chimeStyle as ChimeStyle)
      : DEFAULT_ALERT_PREFS.chimeStyle,
    triggerMode: typeof obj.triggerMode === 'string' && VALID_TRIGGERS.has(obj.triggerMode)
      ? (obj.triggerMode as AlertTriggerMode)
      : DEFAULT_ALERT_PREFS.triggerMode,
  };
}

export function loadAlertPrefs(storage?: Pick<Storage, 'getItem'>): AlertPrefs {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return { ...DEFAULT_ALERT_PREFS };
  try {
    const raw = target.getItem(ALERT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_PREFS };
    return normalizeAlertPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ALERT_PREFS };
  }
}

export function saveAlertPrefs(prefs: AlertPrefs, storage?: Pick<Storage, 'setItem'>): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(ALERT_PREFS_STORAGE_KEY, JSON.stringify(normalizeAlertPrefs(prefs)));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export interface PriorityAssessment {
  isHighPriority: boolean;
  reasons: string[];
}

export function classifyPriority(conv: ConsoleConversation, nowMs = Date.now()): PriorityAssessment {
  if (conv.state === 'RESOLVED' || conv.state === 'CLOSED' || conv.state === 'OPTED_OUT') {
    return { isHighPriority: false, reasons: [] };
  }
  const reasons: string[] = [];
  if (conv.state === 'NEEDS_HUMAN' || conv.needs_human) {
    reasons.push('Needs human');
  }
  const sla = getSlaStatus(conv, nowMs);
  if (sla.tier === 'breached') {
    reasons.push('SLA breached');
  }
  if (conv.attempt_no >= 2) {
    reasons.push(`Attempt #${conv.attempt_no}`);
  }
  if (conv.cod_amount >= HIGH_COD_THRESHOLD_INR) {
    reasons.push(`COD ₹${conv.cod_amount}`);
  }
  return {
    isHighPriority: reasons.length > 0,
    reasons,
  };
}

export interface ConvSnapshot {
  state: ConsoleConversation['state'];
  needs_human: boolean;
}

export interface AlertCandidate {
  conv: ConsoleConversation;
  reasons: string[];
  kind: 'escalated' | 'incoming';
}

export function detectNewAlertCandidates(params: {
  prevSnapshots: Map<string, ConvSnapshot>;
  nextList: ConsoleConversation[];
  triggerMode: AlertTriggerMode;
  nowMs?: number;
  isInitialLoad: boolean;
}): { candidates: AlertCandidate[]; nextSnapshots: Map<string, ConvSnapshot> } {
  const { prevSnapshots, nextList, triggerMode, nowMs = Date.now(), isInitialLoad } = params;
  const nextSnapshots = new Map<string, ConvSnapshot>(prevSnapshots);
  const candidates: AlertCandidate[] = [];

  for (const conv of nextList) {
    const prev = prevSnapshots.get(conv.id);
    nextSnapshots.set(conv.id, { state: conv.state, needs_human: conv.needs_human });

    if (isInitialLoad) continue;
    if (conv.state === 'RESOLVED' || conv.state === 'CLOSED' || conv.state === 'OPTED_OUT') continue;

    const escalatedToHuman =
      prev !== undefined &&
      !prev.needs_human &&
      prev.state !== 'NEEDS_HUMAN' &&
      (conv.needs_human || conv.state === 'NEEDS_HUMAN');

    const isNew = prev === undefined;
    if (!isNew && !escalatedToHuman) continue;

    const assessment = classifyPriority(conv, nowMs);

    if (triggerMode === 'needs_human_only') {
      if (conv.state === 'NEEDS_HUMAN' || conv.needs_human) {
        candidates.push({
          conv,
          reasons: assessment.reasons.length > 0 ? assessment.reasons : ['Needs human'],
          kind: escalatedToHuman ? 'escalated' : 'incoming',
        });
      }
      continue;
    }

    if (triggerMode === 'all_new') {
      candidates.push({
        conv,
        reasons: assessment.reasons.length > 0 ? assessment.reasons : ['New NDR chat'],
        kind: escalatedToHuman ? 'escalated' : 'incoming',
      });
      continue;
    }

    // Default: high_priority
    if (assessment.isHighPriority) {
      candidates.push({
        conv,
        reasons: assessment.reasons,
        kind: escalatedToHuman ? 'escalated' : 'incoming',
      });
    }
  }

  return { candidates, nextSnapshots };
}
