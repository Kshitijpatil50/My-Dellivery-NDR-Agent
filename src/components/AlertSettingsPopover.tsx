import { useEffect, useRef } from 'react';
import { Bell, BellOff, BellRing, Volume2, VolumeX, X } from 'lucide-react';
import type { AlertPrefs, AlertTriggerMode, ChimeStyle } from '../lib/alert-prefs';
import type { DesktopPermissionState } from '../lib/alert-audio';

interface AlertSettingsPopoverProps {
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  prefs: AlertPrefs;
  onUpdatePrefs: (patch: Partial<AlertPrefs>) => void;
  permissionState: DesktopPermissionState;
  onToggleDesktop: () => Promise<void>;
  onTestAlert: () => void;
  isPlayingChime: boolean;
  bellPulseKey: number;
  unreadCount: number;
  onClearUnread: () => void;
}

const CHIME_OPTIONS: Array<{ value: ChimeStyle; label: string }> = [
  { value: 'bell', label: 'Desk bell' },
  { value: 'ping', label: 'Radio ping' },
  { value: 'urgent', label: 'Urgent double' },
];

const TRIGGER_OPTIONS: Array<{ value: AlertTriggerMode; label: string }> = [
  { value: 'high_priority', label: 'High priority' },
  { value: 'needs_human_only', label: 'Needs human' },
  { value: 'all_new', label: 'All new' },
];

function SwitchRow({
  id,
  title,
  description,
  checked,
  onToggle,
  disabled,
  icon,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 text-[#141311] shrink-0">{icon}</span>
        <div className="min-w-0">
          <label htmlFor={id} className="block text-xs font-bold text-[#141311] cursor-pointer">
            {title}
          </label>
          <p className="text-[11px] text-[#534D45] leading-snug">{description}</p>
        </div>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-[#141311] transition-colors duration-200 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F7A4D] ${
          checked ? 'bg-[#0F7A4D]' : 'bg-[#EDE5D5]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-[#FCF9F2] border border-[#141311] transition-transform duration-200 ease-out ${
            checked ? 'translate-x-[17px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </div>
  );
}

function EqualizerBars({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-[2px] h-3.5 w-4 shrink-0">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          style={{ animationDelay: `${i * 90}ms` }}
          className={`w-[3px] rounded-xs transition-all duration-200 ${
            active
              ? 'h-full bg-[#BD342B] animate-eq-bar'
              : 'h-1.5 bg-[#534D45]/40'
          }`}
        />
      ))}
    </span>
  );
}

function getPermissionLabel(state: DesktopPermissionState, enabled: boolean): string {
  if (state === 'unsupported') return 'Desktop notifications unavailable in this browser.';
  if (state === 'denied') return 'Blocked in browser settings — allow notifications to enable.';
  if (state === 'granted' && enabled) return 'Allowed · alerts pop outside this tab.';
  if (state === 'granted') return 'Permission granted · toggle on to notify.';
  return 'Requests browser permission for urgent chats.';
}

export function AlertSettingsPopover({
  open,
  onToggleOpen,
  onClose,
  prefs,
  onUpdatePrefs,
  permissionState,
  onToggleDesktop,
  onTestAlert,
  isPlayingChime,
  bellPulseKey,
  unreadCount,
  onClearUnread,
}: AlertSettingsPopoverProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const anyEnabled = prefs.audioEnabled || (prefs.desktopEnabled && permissionState === 'granted');
  const Icon = !anyEnabled ? BellOff : bellPulseKey > 0 && unreadCount > 0 ? BellRing : Bell;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Alert settings"
        onClick={() => {
          onToggleOpen();
          if (!open && unreadCount > 0) onClearUnread();
        }}
        className={`relative inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
          open
            ? 'bg-[#141311] text-[#FCF9F2] border-[#141311]'
            : unreadCount > 0
              ? 'bg-[#FDECE9] text-[#7D1D17] border-[#BD342B] hover:bg-[#FADBD5]'
              : 'bg-[#FCF9F2] text-[#141311] border-[#141311]/30 hover:bg-[#EDE5D5]'
        }`}
      >
        {bellPulseKey > 0 && (
          <span
            key={`ripple-${bellPulseKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-md border-2 border-[#BD342B] animate-ring-ripple"
          />
        )}
        <span key={`bell-${bellPulseKey}`} className={bellPulseKey > 0 ? 'animate-bell-ring inline-flex' : 'inline-flex'}>
          <Icon className={`w-3.5 h-3.5 ${!anyEnabled ? 'text-[#534D45]' : unreadCount > 0 ? 'text-[#BD342B]' : 'text-[#0F7A4D]'}`} />
        </span>
        <span>Alerts</span>
        {unreadCount > 0 && (
          <span className="font-mono font-bold tabular-nums text-[10.5px] text-[#BD342B]">
            ({unreadCount > 9 ? '9+' : unreadCount})
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={onClose}
            className="sm:hidden fixed inset-0 z-40 bg-[#141311]/40 animate-fade-in"
          />
          <div
            role="dialog"
            aria-label="Alert settings panel"
            className="animate-popover-drop fixed sm:absolute bottom-3 sm:bottom-auto left-3 right-3 sm:left-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-80 max-h-[82vh] overflow-y-auto bg-[#F6F1E6] border border-[#141311] rounded-lg shadow-print z-50"
          >
          <div className="px-4 py-2.5 bg-[#1D1C1A] text-[#FCF9F2] border-b border-[#141311] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-poster font-black uppercase text-xl leading-none tracking-wide">
                Alert Settings
              </h2>
              <EqualizerBars active={isPlayingChime} />
            </div>
            <button
              type="button"
              aria-label="Close alert settings"
              onClick={onClose}
              className="text-[#EDE5D5] hover:text-[#FCF9F2] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 divide-y divide-[#141311]/12">
            {/* Audio & Desktop Toggles */}
            <div className="space-y-1">
              <SwitchRow
                id="toggle-audio-alerts"
                title="Audio alerts"
                description={prefs.audioEnabled ? `Plays ${CHIME_OPTIONS.find((c) => c.value === prefs.chimeStyle)?.label.toLowerCase()} chime on match.` : 'Muted · visual banners only.'}
                checked={prefs.audioEnabled}
                onToggle={() => onUpdatePrefs({ audioEnabled: !prefs.audioEnabled })}
                icon={prefs.audioEnabled ? <Volume2 className="w-4 h-4 text-[#0F7A4D]" /> : <VolumeX className="w-4 h-4 text-[#534D45]" />}
              />
              <SwitchRow
                id="toggle-desktop-alerts"
                title="Desktop notifications"
                description={getPermissionLabel(permissionState, prefs.desktopEnabled)}
                checked={prefs.desktopEnabled && permissionState === 'granted'}
                disabled={permissionState === 'unsupported' || permissionState === 'denied'}
                onToggle={() => void onToggleDesktop()}
                icon={<Bell className={`w-4 h-4 ${prefs.desktopEnabled && permissionState === 'granted' ? 'text-[#0F7A4D]' : 'text-[#534D45]'}`} />}
              />
            </div>

            {/* Volume & Chime */}
            <div className="pt-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="alert-volume-slider" className="font-bold text-[#141311]">
                  Chime volume
                </label>
                <span className="font-mono font-semibold tabular-nums text-[#534D45]">
                  {Math.round(prefs.volume * 100)}%
                </span>
              </div>
              <input
                id="alert-volume-slider"
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(prefs.volume * 100)}
                disabled={!prefs.audioEnabled}
                onChange={(e) => onUpdatePrefs({ volume: Number(e.target.value) / 100 })}
                className="w-full accent-[#0F7A4D] disabled:opacity-40 cursor-pointer"
              />

              <div className="space-y-1.5">
                <span className="block text-[11px] font-bold text-[#534D45]">Chime tone</span>
                <div className="grid grid-cols-3 gap-1 bg-[#EDE5D5] p-0.5 rounded-md border border-[#141311]/15">
                  {CHIME_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdatePrefs({ chimeStyle: opt.value })}
                      className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                        prefs.chimeStyle === opt.value
                          ? 'bg-[#141311] text-[#FCF9F2]'
                          : 'text-[#534D45] hover:text-[#141311]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Trigger Scope */}
            <div className="pt-3 space-y-1.5">
              <span className="block text-[11px] font-bold text-[#534D45]">Alert trigger</span>
              <div className="grid grid-cols-3 gap-1 bg-[#EDE5D5] p-0.5 rounded-md border border-[#141311]/15">
                {TRIGGER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdatePrefs({ triggerMode: opt.value })}
                    className={`px-1.5 py-1 text-[10.5px] font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                      prefs.triggerMode === opt.value
                        ? 'bg-[#0F7A4D] text-[#FCF9F2]'
                        : 'text-[#534D45] hover:text-[#141311]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[10.5px] text-[#534D45] leading-snug">
                High priority catches Needs human escalations, SLA breaches, Attempt #2+, and COD ≥ ₹1,500.
              </p>
            </div>

            {/* Test & Mute Actions */}
            <div className="pt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={onTestAlert}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#FCF9F2] bg-[#BD342B] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
                Test alert
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdatePrefs({
                    audioEnabled: !anyEnabled,
                    ...(anyEnabled ? { desktopEnabled: false } : {}),
                  })
                }
                className="px-3 py-1.5 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/25 rounded-md hover:bg-[#EDE5D5] whitespace-nowrap cursor-pointer transition-colors"
              >
                {anyEnabled ? 'Mute all' : 'Unmute'}
              </button>
            </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
