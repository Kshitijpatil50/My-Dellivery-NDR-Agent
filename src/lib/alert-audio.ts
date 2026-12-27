import type { ChimeStyle } from './alert-prefs';

export type DesktopPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

interface ToneSpec {
  freq: number;
  start: number;
  duration: number;
  type: OscillatorType;
  gain: number;
}

function getChimePattern(style: ChimeStyle): ToneSpec[] {
  if (style === 'ping') {
    return [
      { freq: 659.25, start: 0, duration: 0.14, type: 'sine', gain: 0.28 },
      { freq: 987.77, start: 0.11, duration: 0.28, type: 'sine', gain: 0.24 },
    ];
  }
  if (style === 'urgent') {
    return [
      { freq: 880, start: 0, duration: 0.1, type: 'triangle', gain: 0.26 },
      { freq: 1174.66, start: 0.11, duration: 0.12, type: 'triangle', gain: 0.28 },
      { freq: 880, start: 0.28, duration: 0.1, type: 'triangle', gain: 0.24 },
      { freq: 1174.66, start: 0.39, duration: 0.22, type: 'triangle', gain: 0.3 },
    ];
  }
  // Crisp warm desk bell harmonic chord
  return [
    { freq: 587.33, start: 0, duration: 0.32, type: 'sine', gain: 0.26 },
    { freq: 1174.66, start: 0, duration: 0.26, type: 'sine', gain: 0.14 },
    { freq: 880, start: 0.13, duration: 0.42, type: 'sine', gain: 0.22 },
  ];
}

/**
 * Synthesizes a clean, zero-asset alert chime via Web Audio API.
 * Returns true if audio playback was scheduled.
 */
export function playAlertChime(style: ChimeStyle, volume: number): boolean {
  const safeVolume = Math.min(1, Math.max(0, volume));
  if (safeVolume <= 0) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime + 0.01;
    const notes = getChimePattern(style);
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      const peak = Math.max(0.001, n.gain * safeVolume);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(peak, now + n.start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export function getNotificationPermissionState(): DesktopPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission as DesktopPermissionState;
}

export async function requestDesktopNotificationPermission(): Promise<DesktopPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission as DesktopPermissionState;
  }
  try {
    const result = await Notification.requestPermission();
    return result as DesktopPermissionState;
  } catch {
    return getNotificationPermissionState();
  }
}

export function showDesktopNotification(params: {
  title: string;
  body: string;
  tag: string;
  onClick?: () => void;
}): boolean {
  if (getNotificationPermissionState() !== 'granted') {
    return false;
  }
  try {
    const notif = new Notification(params.title, {
      body: params.body,
      tag: params.tag,
    });
    if (params.onClick) {
      notif.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus restrictions in embedded frames
        }
        params.onClick?.();
        notif.close();
      };
    }
    return true;
  } catch {
    return false;
  }
}
