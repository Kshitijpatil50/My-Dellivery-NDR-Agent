import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bot,
  Columns2,
  Database,
  Download,
  ExternalLink,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  StickyNote,
  UserCheck,
  X,
} from 'lucide-react';
import { AlertSettingsPopover } from '../components/AlertSettingsPopover';
import { AlertToastStack, type AlertToastItem } from '../components/AlertToastStack';
import { CustomerSimulatorPane } from '../components/CustomerSimulatorPane';
import { EvalAndCostView } from '../components/EvalAndCostView';
import { SafetyAndToolsDrawer } from '../components/SafetyAndToolsDrawer';
import { TakeoverMacroBar } from '../components/TakeoverMacroBar';
import {
  getNotificationPermissionState,
  playAlertChime,
  requestDesktopNotificationPermission,
  showDesktopNotification,
  type DesktopPermissionState,
} from '../lib/alert-audio';
import {
  detectNewAlertCandidates,
  loadAlertPrefs,
  saveAlertPrefs,
  type AlertPrefs,
  type ConvSnapshot,
} from '../lib/alert-prefs';
import { buildQueueCsv, downloadCsvFile } from '../lib/csv-export';
import { getSlaStatus, sortConversations, type QueueSortMode } from '../lib/sla';
import type {
  ChatMessage,
  ConsoleConversation,
  OverviewResponse,
  ReasonCode,
  ShipmentView,
  TimelineEvent,
} from '../types';

interface ConsolePageProps {
  onNavigate: (path: string) => void;
}

const REASON_LABELS: Record<ReasonCode, string> = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  FUTURE_DELIVERY_REQUESTED: 'Future delivery',
  ADDRESS_ISSUE: 'Address issue',
  COD_NOT_READY: 'COD not ready',
  CUSTOMER_REFUSED: 'Refused / not ordered',
};

const STATE_LABELS: Record<string, { label: string; colorClass: string }> = {
  OPEN: { label: 'Open', colorClass: 'text-[#0A3566]' },
  COLLECTING: { label: 'Collecting', colorClass: 'text-[#8C5B05]' },
  AWAITING_CONFIRM: { label: 'Awaiting confirm', colorClass: 'text-[#D96228]' },
  WRITING: { label: 'Writing TMS', colorClass: 'text-[#534D45]' },
  RESOLVED: { label: 'Resolved', colorClass: 'text-[#0F7A4D]' },
  CLOSED: { label: 'Closed', colorClass: 'text-[#534D45]' },
  OPTED_OUT: { label: 'Opted out', colorClass: 'text-[#BD342B]' },
  NEEDS_HUMAN: { label: 'Needs human', colorClass: 'text-[#BD342B]' },
};

const BAR_PALETTE = ['bg-[#0F7A4D]', 'bg-[#BD342B]', 'bg-[#0A3566]', 'bg-[#D96228]', 'bg-[#E0A526]'];

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

function BarBreakdown({ title, data }: { title: string; data: Record<string, number> }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map((e) => e[1]));

  return (
    <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg p-3 space-y-2">
      <h3 className="font-poster font-black uppercase text-base leading-none tracking-wide text-[#141311]">
        {title}
      </h3>
      {entries.length === 0 ? (
        <p className="text-xs text-[#534D45]">No conversations yet.</p>
      ) : (
        <div className="space-y-1.5">
          {entries.map(([key, count], idx) => (
            <div key={key} className="space-y-0.5">
              <div className="flex items-center justify-between text-xs text-[#534D45]">
                <span className="truncate pr-2 font-medium text-[#141311]">
                  {REASON_LABELS[key as ReasonCode] || key}
                </span>
                <span className="font-mono tabular-nums text-[#141311] font-bold">{count}</span>
              </div>
              <div className="h-2 w-full bg-[#EDE5D5] rounded-xs overflow-hidden border border-[#141311]/10">
                <div
                  style={{
                    width: `${Math.max(5, Math.round((count / max) * 100))}%`,
                    animationDelay: `${idx * 65}ms`,
                  }}
                  className={`h-full animate-bar-grow ${BAR_PALETTE[idx % BAR_PALETTE.length]} transition-all duration-500 ease-out`}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConsolePage({ onNavigate }: ConsolePageProps) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [conversations, setConversations] = useState<ConsoleConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    conversation: ConsoleConversation;
    messages: ChatMessage[];
    timeline: TimelineEvent[];
    shipment: ShipmentView | null;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Filters & view state
  const [activeTab, setActiveTab] = useState<'desk' | 'eval'>('desk');
  const [showSimulator, setShowSimulator] = useState(true);
  const [sortMode, setSortMode] = useState<QueueSortMode>('priority');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [searchAwb, setSearchAwb] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterReason, setFilterReason] = useState('');
  const [filterLang, setFilterLang] = useState('');
  const [filterBrand, setFilterBrand] = useState('');
  const [filterNeedsHuman, setFilterNeedsHuman] = useState(false);

  // Human reply composer & internal note mode
  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply');
  const [humanDraft, setHumanDraft] = useState('');
  const [sendingHuman, setSendingHuman] = useState(false);
  const [ticking, setTicking] = useState(false);
  const [showSafetyDrawer, setShowSafetyDrawer] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);

  // Audio & desktop alert preferences + live notification state
  const [alertPrefs, setAlertPrefs] = useState<AlertPrefs>(() => loadAlertPrefs());
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState<DesktopPermissionState>(() =>
    getNotificationPermissionState()
  );
  const [isPlayingChime, setIsPlayingChime] = useState(false);
  const [bellPulseKey, setBellPulseKey] = useState(0);
  const [unreadAlertCount, setUnreadAlertCount] = useState(0);
  const [alertToasts, setAlertToasts] = useState<AlertToastItem[]>([]);
  const [flashedIds, setFlashedIds] = useState<Set<string>>(() => new Set());

  // Create Sandbox NDR modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newReason, setNewReason] = useState<ReasonCode>('CUSTOMER_NOT_REACHABLE');
  const [newLang, setNewLang] = useState<'en' | 'hi' | 'ta'>('en');
  const [newCustomer, setNewCustomer] = useState('Aarav Mehta');
  const [creating, setCreating] = useState(false);

  const messagesPaneRef = useRef<HTMLDivElement | null>(null);
  const lastThreadStateRef = useRef<{ id: string | null; count: number }>({ id: null, count: 0 });
  const selectedIdRef = useRef<string | null>(null);
  const detailVersionRef = useRef(0);
  const hasLoadedListRef = useRef(false);
  const prevSnapshotsRef = useRef<Map<string, ConvSnapshot>>(new Map());
  const alertPrefsRef = useRef<AlertPrefs>(alertPrefs);
  const chimeTimerRef = useRef<number | null>(null);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  alertPrefsRef.current = alertPrefs;
  selectedIdRef.current = selectedId;

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setAlertToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const triggerChimeVisual = useCallback((shouldPlayAudio: boolean, prefsSnapshot: AlertPrefs) => {
    setBellPulseKey((k) => k + 1);
    if (shouldPlayAudio) {
      playAlertChime(prefsSnapshot.chimeStyle, prefsSnapshot.volume);
      setIsPlayingChime(true);
      if (chimeTimerRef.current !== null) {
        window.clearTimeout(chimeTimerRef.current);
      }
      chimeTimerRef.current = window.setTimeout(() => {
        setIsPlayingChime(false);
      }, 950);
    }
  }, []);

  const pushToast = useCallback(
    (item: AlertToastItem) => {
      setAlertToasts((prev) => [item, ...prev].slice(0, 3));
      const timer = window.setTimeout(() => {
        dismissToast(item.id);
      }, 6500);
      toastTimersRef.current.set(item.id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    return () => {
      if (chimeTimerRef.current !== null) window.clearTimeout(chimeTimerRef.current);
      for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer);
      toastTimersRef.current.clear();
    };
  }, []);

  const updateAlertPrefs = useCallback((patch: Partial<AlertPrefs>) => {
    setAlertPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAlertPrefs(next);
      return next;
    });
  }, []);

  const handleToggleDesktop = useCallback(async () => {
    const current = getNotificationPermissionState();
    setNotifPermission(current);
    if (current === 'unsupported' || current === 'denied') return;

    if (alertPrefsRef.current.desktopEnabled && current === 'granted') {
      updateAlertPrefs({ desktopEnabled: false });
      return;
    }

    const result = current === 'granted' ? 'granted' : await requestDesktopNotificationPermission();
    setNotifPermission(result);
    updateAlertPrefs({ desktopEnabled: result === 'granted' });
  }, [updateAlertPrefs]);

  const handleTestAlert = useCallback(() => {
    const prefsNow = alertPrefsRef.current;
    triggerChimeVisual(prefsNow.audioEnabled, prefsNow);
    const toastId = `test_${Date.now()}`;
    const sampleConv = conversations[0];
    pushToast({
      id: toastId,
      conversationId: sampleConv?.id ?? null,
      awb: sampleConv?.awb ?? 'DLVSAMPLE001',
      brand: sampleConv?.brand ?? 'boAt',
      title: 'Test high-priority alert',
      detail: `${prefsNow.audioEnabled ? 'Audio chime played' : 'Audio muted'} · ${
        prefsNow.desktopEnabled && getNotificationPermissionState() === 'granted'
          ? 'Desktop alert sent'
          : 'In-app preview only'
      }`,
      isUrgent: true,
    });
    if (prefsNow.desktopEnabled) {
      showDesktopNotification({
        title: 'Dellivery NDR Desk — Test Alert',
        body: sampleConv
          ? `${sampleConv.awb} (${sampleConv.brand}) requires operator attention.`
          : 'High-priority NDR desktop alerts are active.',
        tag: 'dellivery-ndr-test',
      });
    }
  }, [conversations, pushToast, triggerChimeVisual]);

  const fetchListAndOverview = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filterStatus) qs.set('status', filterStatus);
      if (filterReason) qs.set('reason', filterReason);
      if (filterLang) qs.set('language', filterLang);
      if (filterBrand) qs.set('brand', filterBrand);
      if (filterNeedsHuman) qs.set('needs_human', 'true');
      if (searchAwb.trim()) qs.set('awb', searchAwb.trim());

      const [ovRes, listRes] = await Promise.all([
        fetch('/api/console/overview'),
        fetch(`/api/console/conversations?${qs.toString()}`),
      ]);
      if (!ovRes.ok || !listRes.ok) {
        throw new Error('Failed to load console data.');
      }
      const ovData = (await ovRes.json()) as OverviewResponse;
      const listData = (await listRes.json()) as { conversations: ConsoleConversation[] };
      setOverview(ovData);
      setConversations(listData.conversations);
      setPollError(null);

      // Detect newly arrived or escalated high-priority NDR chats (skip initial load to avoid spam)
      const activeFilterCount =
        (filterStatus ? 1 : 0) +
        (filterReason ? 1 : 0) +
        (filterLang ? 1 : 0) +
        (filterBrand ? 1 : 0) +
        (filterNeedsHuman ? 1 : 0) +
        (searchAwb.trim() ? 1 : 0);

      if (activeFilterCount === 0) {
        const prefsNow = alertPrefsRef.current;
        const { candidates, nextSnapshots } = detectNewAlertCandidates({
          prevSnapshots: prevSnapshotsRef.current,
          nextList: listData.conversations,
          triggerMode: prefsNow.triggerMode,
          nowMs: Date.now(),
          isInitialLoad: !hasLoadedListRef.current,
        });
        prevSnapshotsRef.current = nextSnapshots;
        hasLoadedListRef.current = true;

        if (candidates.length > 0) {
          setUnreadAlertCount((c) => c + candidates.length);
          triggerChimeVisual(prefsNow.audioEnabled, prefsNow);

          const newlyFlashed = candidates.map((c) => c.conv.id);
          setFlashedIds((prev) => {
            const next = new Set(prev);
            for (const id of newlyFlashed) next.add(id);
            return next;
          });
          window.setTimeout(() => {
            setFlashedIds((prev) => {
              const next = new Set(prev);
              for (const id of newlyFlashed) next.delete(id);
              return next;
            });
          }, 4000);

          for (const cand of candidates.slice(0, 2)) {
            const detailText = cand.reasons.join(' · ');
            pushToast({
              id: `alert_${cand.conv.id}_${Date.now()}`,
              conversationId: cand.conv.id,
              awb: cand.conv.awb,
              brand: cand.conv.brand,
              title: cand.kind === 'escalated' ? 'Escalated to desk' : 'High-priority NDR',
              detail: detailText,
              isUrgent: cand.conv.state === 'NEEDS_HUMAN' || cand.kind === 'escalated' || cand.reasons.includes('SLA breached'),
            });
            if (prefsNow.desktopEnabled) {
              showDesktopNotification({
                title: `${cand.kind === 'escalated' ? 'Escalated NDR' : 'High-priority NDR'} · ${cand.conv.awb}`,
                body: `${cand.conv.brand} — ${detailText}`,
                tag: `ndr-${cand.conv.id}`,
                onClick: () => {
                  selectedIdRef.current = cand.conv.id;
                  setSelectedId(cand.conv.id);
                },
              });
            }
          }
        }
      }

      if (!selectedIdRef.current && listData.conversations.length > 0) {
        const prioritized = sortConversations(listData.conversations, sortMode, Date.now());
        selectedIdRef.current = prioritized[0].id;
        setSelectedId(prioritized[0].id);
      }
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }, [
    filterBrand,
    filterLang,
    filterNeedsHuman,
    filterReason,
    filterStatus,
    pushToast,
    searchAwb,
    sortMode,
    triggerChimeVisual,
  ]);

  const fetchDetail = useCallback(async (id: string) => {
    const reqVersion = detailVersionRef.current;
    try {
      const res = await fetch(`/api/console/conversations/${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (selectedIdRef.current === id && detailVersionRef.current === reqVersion) {
        setDetail(data);
      }
    } catch {
      // Keep last known detail during transient poll failures
    }
  }, []);

  // Poll list + selected conversation every 3 s
  useEffect(() => {
    fetchListAndOverview();
    const timer = window.setInterval(() => {
      fetchListAndOverview();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [fetchListAndOverview]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    fetchDetail(selectedId);
    const timer = window.setInterval(() => {
      fetchDetail(selectedId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [selectedId, fetchDetail]);

  useEffect(() => {
    const convId = detail?.conversation.id ?? null;
    const count = detail?.messages.length ?? 0;
    const prev = lastThreadStateRef.current;
    if (convId && (convId !== prev.id || count > prev.count)) {
      const el = messagesPaneRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
    lastThreadStateRef.current = { id: convId, count };
  }, [detail?.conversation.id, detail?.messages.length]);

  const handleRunTick = useCallback(async () => {
    setTicking(true);
    setActionMsg(null);
    try {
      const res = await fetch('/api/console/tick', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tick failed');
      setActionMsg(
        data.note
          ? `${data.note} (${data.reminders_processed} reminders checked)`
          : `Tick done: ${data.started} started · ${data.duplicates_ignored ?? data.skipped} duplicates ignored · ${data.pages_scanned} page${data.pages_scanned === 1 ? '' : 's'} · ${data.reminders_processed} reminders`
      );
      await fetchListAndOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tick failed.');
    } finally {
      setTicking(false);
    }
  }, [fetchListAndOverview]);

  // Update SLA timers smoothly every 15 s
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Automatic 60 s console-triggered ingestion tick (admin secret never sent to browser)
  useEffect(() => {
    const timer = window.setInterval(() => {
      fetch('/api/console/tick', { method: 'POST' }).catch(() => {});
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const sortedConversations = useMemo(
    () => sortConversations(conversations, sortMode, nowMs),
    [conversations, sortMode, nowMs]
  );

  const selectedSla = detail ? getSlaStatus(detail.conversation, nowMs) : null;

  const handleToggleTakeover = async () => {
    if (!detail) return;
    const nextVal = !detail.conversation.takeover;
    try {
      const res = await fetch(`/api/console/conversations/${encodeURIComponent(detail.conversation.id)}/takeover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ takeover: nextVal }),
      });
      if (!res.ok) throw new Error('Could not update takeover state.');
      await fetchDetail(detail.conversation.id);
      await fetchListAndOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Takeover update failed.');
    }
  };

  const sendHumanText = async (rawText: string, mode: 'reply' | 'note' = composerMode) => {
    const trimmed = rawText.trim();
    if (!detail || !trimmed) return;
    setSendingHuman(true);
    setError(null);
    setActionMsg(null);
    try {
      if (mode === 'note') {
        const res = await fetch(`/api/console/conversations/${encodeURIComponent(detail.conversation.id)}/notes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save internal note.');
        setHumanDraft('');
        setActionMsg('Saved private internal note to timeline (not sent to customer).');
        await fetchDetail(detail.conversation.id);
        await fetchListAndOverview();
      } else {
        const res = await fetch(`/api/console/conversations/${encodeURIComponent(detail.conversation.id)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not send message.');
        setHumanDraft('');
        await fetchDetail(detail.conversation.id);
        await fetchListAndOverview();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit.');
    } finally {
      setSendingHuman(false);
    }
  };

  const handleSendHuman = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendHumanText(humanDraft, composerMode);
  };

  const handleSeedDemoBatch = useCallback(async () => {
    setSeedingDemo(true);
    setError(null);
    setActionMsg(null);
    try {
      const res = await fetch('/api/console/sandbox/seed-demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not seed demo batch.');
      await fetchListAndOverview();
      setActionMsg(
        data.created > 0
          ? `Seeded ${data.created} demo NDRs across brands, languages, and SLA states.`
          : `Demo batch already loaded (${data.skipped} skipped).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo batch seed failed.');
    } finally {
      setSeedingDemo(false);
    }
  }, [fetchListAndOverview]);

  const handleGenerateTmsKey = useCallback(async () => {
    setGeneratingKey(true);
    setError(null);
    setActionMsg(null);
    try {
      const res = await fetch('/api/console/tms/key', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate TMS sandbox key.');
      await fetchListAndOverview();
      setActionMsg(data.note || 'Sandbox TMS key updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate TMS key.');
    } finally {
      setGeneratingKey(false);
    }
  }, [fetchListAndOverview]);

  const handleExportCsv = useCallback(() => {
    const csv = buildQueueCsv(sortedConversations, nowMs);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(csv, `dellivery-ndr-queue-${stamp}.csv`);
    setActionMsg(`Exported ${sortedConversations.length} filtered conversations to CSV.`);
  }, [sortedConversations, nowMs]);

  const handleCreateSandboxNdr = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/console/sandbox/ndr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason_code: newReason,
          language: newLang,
          customer_name: newCustomer.trim() || 'Demo Customer',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create sandbox NDR.');
      setShowCreateModal(false);
      selectedIdRef.current = data.conversation.id;
      setSelectedId(data.conversation.id);
      await fetchListAndOverview();
      await fetchDetail(data.conversation.id);
      setActionMsg(`Created sandbox NDR ${data.conversation.awb} (${data.conversation.language}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create sandbox NDR.');
    } finally {
      setCreating(false);
    }
  };

  const m = overview?.metrics;

  return (
    <div className="min-h-screen bg-[#EDE5D5] text-[#141311] flex flex-col">
      {/* Editorial Top Bar */}
      <header className="border-b-2 border-[#141311] bg-[#F6F1E6]">
        <div className="px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-center gap-3 sm:gap-5 min-w-0">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="inline-flex items-baseline font-poster font-black uppercase text-2xl sm:text-3xl leading-none tracking-tight whitespace-nowrap shrink-0"
            >
              <span className="text-[#BD342B]">Dell</span>
              <span className="text-[#0F7A4D]">ivery</span>
              <span className="text-[#141311] text-base tracking-wide ml-2 hidden sm:inline">NDR Desk</span>
            </a>

            <nav aria-label="Console views" className="flex items-center gap-1 border-l border-[#141311]/20 pl-3 sm:pl-4">
              <button
                type="button"
                onClick={() => setActiveTab('desk')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === 'desk'
                    ? 'bg-[#141311] text-[#FCF9F2]'
                    : 'text-[#534D45] hover:bg-[#EDE5D5] hover:text-[#141311]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Live Desk
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('eval')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === 'eval'
                    ? 'bg-[#141311] text-[#FCF9F2]'
                    : 'text-[#534D45] hover:bg-[#EDE5D5] hover:text-[#141311]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Eval &amp; Cost
              </button>
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <AlertSettingsPopover
              open={alertsOpen}
              onToggleOpen={() => setAlertsOpen((v) => !v)}
              onClose={() => setAlertsOpen(false)}
              prefs={alertPrefs}
              onUpdatePrefs={updateAlertPrefs}
              permissionState={notifPermission}
              onToggleDesktop={handleToggleDesktop}
              onTestAlert={handleTestAlert}
              isPlayingChime={isPlayingChime}
              bellPulseKey={bellPulseKey}
              unreadCount={unreadAlertCount}
              onClearUnread={() => setUnreadAlertCount(0)}
            />
            <button
              type="button"
              onClick={() => setShowSafetyDrawer(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/30 rounded-md hover:bg-[#EDE5D5] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F7A4D]" />
              Safety &amp; Tools
            </button>
            <button
              type="button"
              onClick={handleRunTick}
              disabled={ticking}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/30 rounded-md hover:bg-[#EDE5D5] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ticking ? 'animate-spin' : ''}`} />
              Run tick now
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-[#FCF9F2] bg-[#BD342B] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create sandbox NDR
            </button>
          </div>
        </div>
      </header>

      {/* Alerts */}
      {(error || pollError) && (
        <div className="animate-panel-expand px-5 py-2 bg-[#FDECE9] border-b border-[#BD342B]/50 text-xs text-[#7D1D17] font-medium flex items-center justify-between">
          <span>{error || pollError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => {
              setError(null);
              setPollError(null);
            }}
            className="text-[#7D1D17] hover:text-[#141311] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {actionMsg && (
        <div className="animate-panel-expand px-5 py-2 bg-[#E7F2EC] border-b border-[#0F7A4D]/40 text-xs text-[#0A5F3B] font-medium flex items-center justify-between">
          <span>{actionMsg}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setActionMsg(null)}
            className="text-[#0A5F3B] hover:text-[#141311] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'eval' ? (
        <EvalAndCostView />
      ) : (
        <>
          {/* KPI Strip + Breakdown Charts */}
          <section className="px-5 py-3 border-b border-[#141311]/20 bg-paper-grain space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                { label: 'Contacted', value: m?.contacted ?? 0, tone: 'text-[#141311]' },
                { label: 'Resolved', value: m?.resolved ?? 0, tone: 'text-[#0F7A4D]' },
                { label: 'Rescued %', value: `${m?.rescued_pct ?? 0}%`, tone: 'text-[#0F7A4D]' },
                {
                  label: 'Median resolve',
                  value:
                    m?.median_resolve_min !== null && m?.median_resolve_min !== undefined
                      ? `${m.median_resolve_min}m`
                      : '—',
                  tone: 'text-[#0A3566]',
                },
                { label: 'RTO confirmed', value: m?.rto_confirmed ?? 0, tone: 'text-[#BD342B]' },
                {
                  label: 'Cost / rescue',
                  value: `₹${(m?.cost_per_rescued_inr ?? 0).toFixed(2)}`,
                  tone: 'text-[#141311]',
                },
              ].map((kpi, idx) => (
                <div
                  key={kpi.label}
                  style={{ animationDelay: `${idx * 45}ms` }}
                  className="animate-fade-up kpi-card-lift bg-[#FCF9F2] border border-[#141311]/20 rounded-lg px-3 py-2"
                >
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#534D45]">{kpi.label}</p>
                  <p
                    key={`${kpi.label}-${String(kpi.value)}`}
                    className={`animate-kpi-pop font-poster font-black text-3xl leading-none tabular-nums mt-0.5 ${kpi.tone}`}
                  >
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid md:grid-cols-3 gap-2.5 items-stretch">
              <BarBreakdown title="By failure reason" data={overview?.by_reason || {}} />
              <BarBreakdown title="By language" data={overview?.by_language || {}} />
              <div className="bg-[#1D1C1A] text-[#FCF9F2] border border-[#141311] rounded-lg p-3 flex flex-col justify-between gap-2 text-xs">
                <div className="space-y-1">
                  <p className="font-poster font-black uppercase text-base leading-none tracking-wide text-[#E0A526]">
                    Cost &amp; storage note
                  </p>
                  <p className="text-[#EDE5D5]/90 leading-snug text-[11.5px]">
                    {overview?.pricing_assumptions.note ||
                      'Gemini token cost logged per fallback invocation (deterministic replies cost ₹0).'}
                  </p>
                  <p className="font-mono tabular-nums text-[#FCF9F2] font-semibold text-[11.5px]">
                    Calls: {m?.llm_calls ?? 0} · Total: ₹{(m?.total_llm_cost_inr ?? 0).toFixed(4)}
                  </p>
                </div>
                <div className="space-y-1 text-[11px] text-[#EDE5D5]/75 border-t border-[#FCF9F2]/15 pt-1.5">
                  <p>
                    TMS:{' '}
                    <span className="font-mono font-semibold text-[#FCF9F2]">
                      {overview?.tms_configured
                        ? `${overview.tms_key_masked || 'connected'} (${overview.tms_key_source})`
                        : 'pending key'}
                    </span>
                    {overview?.poller.last_poll_at
                      ? ` · Polled +${overview.poller.last_started} (${overview.poller.last_duplicates_ignored} dup)`
                      : overview?.poller.enabled
                        ? ' · Poller active'
                        : ''}
                  </p>
                  <p>
                    Storage:{' '}
                    <span className="font-semibold text-[#FCF9F2]">
                      {overview?.storage_mode === 'firestore'
                        ? 'Firestore'
                        : 'Preview in-memory (upgrade Firebase project for server-side Firestore)'}
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Main 3-Column Workspace */}
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
            {/* Left: Live List & Filters */}
            <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#141311]/20 bg-[#F6F1E6] flex flex-col">
              <div className="p-3 border-b border-[#141311]/15 space-y-2">
                <label className="relative block">
                  <span className="sr-only">Search by AWB</span>
                  <Search className="w-3.5 h-3.5 text-[#534D45] absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchAwb}
                    onChange={(e) => setSearchAwb(e.target.value)}
                    placeholder="Search AWB..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#FCF9F2] text-[#141311] placeholder:text-[#534D45]/75 border border-[#141311]/25 rounded-md focus:outline-none focus:border-[#0F7A4D]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Filter by status"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="text-xs border border-[#141311]/25 rounded-md px-2 py-1 bg-[#FCF9F2] text-[#141311]"
                  >
                    <option value="">All statuses</option>
                    {Object.keys(STATE_LABELS).map((st) => (
                      <option key={st} value={st}>
                        {STATE_LABELS[st].label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by language"
                    value={filterLang}
                    onChange={(e) => setFilterLang(e.target.value)}
                    className="text-xs border border-[#141311]/25 rounded-md px-2 py-1 bg-[#FCF9F2] text-[#141311]"
                  >
                    <option value="">All languages</option>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                    <option value="ta">Tamil</option>
                  </select>
                  <select
                    aria-label="Filter by reason"
                    value={filterReason}
                    onChange={(e) => setFilterReason(e.target.value)}
                    className="text-xs border border-[#141311]/25 rounded-md px-2 py-1 bg-[#FCF9F2] text-[#141311]"
                  >
                    <option value="">All reasons</option>
                    {(Object.keys(REASON_LABELS) as ReasonCode[]).map((r) => (
                      <option key={r} value={r}>
                        {REASON_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by brand"
                    value={filterBrand}
                    onChange={(e) => setFilterBrand(e.target.value)}
                    className="text-xs border border-[#141311]/25 rounded-md px-2 py-1 bg-[#FCF9F2] text-[#141311]"
                  >
                    <option value="">All brands</option>
                    {(overview?.brands || []).map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#141311] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filterNeedsHuman}
                      onChange={(e) => setFilterNeedsHuman(e.target.checked)}
                      className="rounded border-[#141311]/40 accent-[#BD342B]"
                    />
                    Needs human
                  </label>
                  <select
                    aria-label="Sort queue"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as QueueSortMode)}
                    className="text-[11px] border border-[#141311]/25 rounded-md px-1.5 py-1 bg-[#FCF9F2] text-[#141311]"
                  >
                    <option value="priority">Sort: Priority</option>
                    <option value="sla_oldest">Sort: SLA oldest</option>
                    <option value="recent">Sort: Recent</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#141311]/10">
                  <span className="text-[11px] font-mono tabular-nums text-[#534D45]">
                    {sortedConversations.length} shown
                  </span>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={sortedConversations.length === 0}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F7A4D] hover:text-[#141311] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export CSV
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#141311]/10 max-h-[600px]">
                {loading ? (
                  <div className="p-4 space-y-3">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-14 bg-[#EDE5D5] rounded-md animate-pulse" />
                    ))}
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="font-poster font-black uppercase text-xl text-[#141311]">
                      No NDR conversations yet
                    </p>
                    <p className="text-xs text-[#534D45]">
                      Seed a 6-row demo batch or create a live sandbox NDR to test the queue.
                    </p>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSeedDemoBatch()}
                        disabled={seedingDemo}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#0F7A4D] text-[#FCF9F2] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover disabled:opacity-50 cursor-pointer"
                      >
                        <Database className="w-3.5 h-3.5" />
                        {seedingDemo ? 'Seeding...' : 'Seed 6 demo NDRs'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCreateModal(true)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/25 rounded-md hover:bg-[#EDE5D5] cursor-pointer transition-colors"
                      >
                        Create sandbox NDR
                      </button>
                    </div>
                  </div>
                ) : (
                  sortedConversations.map((c, idx) => {
                    const stMeta = STATE_LABELS[c.state] || { label: c.state, colorClass: 'text-[#534D45]' };
                    const sla = getSlaStatus(c, nowMs);
                    const slaColor =
                      sla.tier === 'breached'
                        ? 'text-[#BD342B] font-bold'
                        : sla.tier === 'at_risk'
                          ? 'text-[#8C5B05] font-semibold'
                          : sla.tier === 'resolved'
                            ? 'text-[#0F7A4D] font-semibold'
                            : 'text-[#534D45]';
                    const active = c.id === selectedId;
                    const isUrgent = sla.tier === 'breached' || c.state === 'NEEDS_HUMAN';
                    const isFlashed = flashedIds.has(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedId(c.id)}
                        style={{ animationDelay: idx < 10 ? `${idx * 25}ms` : '0ms' }}
                        className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                          isFlashed ? 'animate-row-flash' : idx < 10 ? 'animate-queue-row-in' : ''
                        } ${
                          active
                            ? 'bg-[#E7F2EC]'
                            : isUrgent
                              ? 'bg-[#FDECE9]/75 hover:bg-[#FDECE9]'
                              : 'bg-transparent hover:bg-[#EDE5D5]/75'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#141311] truncate">
                            {c.awb}
                            {isUrgent && !active && (
                              <span className="font-sans text-[10px] font-bold uppercase tracking-wide text-[#BD342B]">
                                · Urgent
                              </span>
                            )}
                          </span>
                          <span className={`text-[11px] font-mono tabular-nums shrink-0 ${slaColor}`}>
                            {sla.label}
                          </span>
                        </div>
                        <div className="text-xs text-[#141311]/90 mt-0.5 truncate">
                          {c.brand} · {REASON_LABELS[c.reason_code]}
                        </div>
                        <div className="text-[11px] mt-1 flex items-center gap-1.5 text-[#534D45]">
                          <span className={`font-semibold ${stMeta.colorClass}`}>{stMeta.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.language}</span>
                          {c.takeover && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-bold text-[#0F7A4D]">Takeover</span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Middle: Chat Thread + Embedded Simulator */}
            <main className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-[#141311]/20 bg-[#EDE5D5] flex flex-col">
              {!detail ? (
                <div className="flex-1 flex items-center justify-center p-8 text-center">
                  <div className="space-y-3 max-w-sm">
                    <p className="font-poster font-black uppercase text-3xl text-[#141311] leading-none">
                      Split-pane simulator ready
                    </p>
                    <p className="text-xs text-[#534D45]">
                      Select an NDR from the queue or start a live sandbox conversation to test customer replies, safety guards, and takeover side by side.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#BD342B] text-[#FCF9F2] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Launch simulator chat
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="px-3.5 py-2.5 bg-[#FCF9F2] border-b border-[#141311]/20 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h2 className="text-sm font-bold font-mono text-[#141311] truncate">
                          {detail.conversation.awb}
                        </h2>
                        <span className="text-xs text-[#534D45] truncate">· {detail.conversation.brand}</span>
                      </div>
                      <p className="text-[11px] text-[#534D45] truncate">
                        {detail.conversation.customer_name} · {detail.conversation.phone_masked} ·{' '}
                        {STATE_LABELS[detail.conversation.state]?.label || detail.conversation.state}
                        {selectedSla && (
                          <>
                            {' · '}
                            <span
                              className={`font-mono tabular-nums ${
                                selectedSla.tier === 'breached'
                                  ? 'text-[#BD342B] font-bold'
                                  : selectedSla.tier === 'at_risk'
                                    ? 'text-[#8C5B05] font-semibold'
                                    : selectedSla.tier === 'resolved'
                                      ? 'text-[#0F7A4D] font-semibold'
                                      : 'text-[#534D45]'
                              }`}
                            >
                              SLA: {selectedSla.label}
                            </span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowSimulator((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          showSimulator
                            ? 'bg-[#E7F2EC] border-[#0F7A4D] text-[#0A5F3B]'
                            : 'bg-[#F6F1E6] border-[#141311]/25 text-[#141311] hover:bg-[#EDE5D5]'
                        }`}
                      >
                        <Columns2 className="w-3.5 h-3.5" />
                        {showSimulator ? 'Hide sim' : 'Show sim'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/chat/${detail.conversation.id}`)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#141311] border border-[#141311]/25 bg-[#F6F1E6] rounded-md hover:bg-[#EDE5D5] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Full chat
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleTakeover}
                        disabled={detail.conversation.state === 'OPTED_OUT'}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold border border-[#141311] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors ${
                          detail.conversation.takeover
                            ? 'bg-[#141311] text-[#FCF9F2] hover:bg-[#BD342B]'
                            : 'bg-[#0F7A4D] text-[#FCF9F2] hover:bg-[#0A5F3B]'
                        }`}
                      >
                        {detail.conversation.takeover ? (
                          <>
                            <Bot className="w-3.5 h-3.5" />
                            Hand back
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            Take over
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className={`flex-1 grid gap-3 p-3 items-start ${showSimulator ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
                    {/* Desk operator thread & composer */}
                    <div className="flex flex-col h-[420px] bg-[#FCF9F2] border border-[#141311]/25 rounded-lg overflow-hidden shadow-print-sm">
                      <div className="px-3 py-2 bg-[#F6F1E6] border-b border-[#141311]/20 flex items-center justify-between gap-2 shrink-0">
                        <span className="font-poster font-black uppercase text-base leading-none tracking-wide text-[#141311]">
                          Desk transcript
                        </span>
                        <div className="flex items-center gap-0.5 bg-[#EDE5D5] p-0.5 rounded border border-[#141311]/15">
                          <button
                            type="button"
                            onClick={() => setComposerMode('reply')}
                            className={`px-2 py-0.5 text-[10.5px] font-bold rounded transition-colors cursor-pointer ${
                              composerMode === 'reply' ? 'bg-[#141311] text-[#FCF9F2]' : 'text-[#534D45]'
                            }`}
                          >
                            Reply
                          </button>
                          <button
                            type="button"
                            onClick={() => setComposerMode('note')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold rounded transition-colors cursor-pointer ${
                              composerMode === 'note' ? 'bg-[#E0A526] text-[#141311]' : 'text-[#534D45]'
                            }`}
                          >
                            <StickyNote className="w-2.5 h-2.5" />
                            Note
                          </button>
                        </div>
                      </div>

                      <div
                        ref={messagesPaneRef}
                        className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 bg-[#FCF9F2] scroll-smooth"
                      >
                        {detail.messages.map((msg) => {
                          const isCustomer = msg.role === 'customer';
                          const isHuman = msg.role === 'human';
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col animate-msg-in ${isCustomer ? 'items-start' : 'items-end'}`}
                            >
                              <div
                                className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed border ${
                                  isCustomer
                                    ? 'bg-[#F6F1E6] border-[#141311]/20 text-[#141311] rounded-tl-xs'
                                    : isHuman
                                      ? 'bg-[#141311] border-[#141311] text-[#FCF9F2] rounded-tr-xs'
                                      : 'bg-[#E7F2EC] border-[#0F7A4D]/35 text-[#141311] rounded-tr-xs'
                                }`}
                              >
                                <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                              </div>
                              <span className="text-[10.5px] text-[#534D45] mt-1 px-1 font-mono tabular-nums">
                                {msg.role === 'customer' ? 'Customer' : msg.role === 'human' ? 'Desk operator' : 'Agent'} ·{' '}
                                {formatTime(msg.created_at)}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {composerMode === 'reply' && detail.conversation.state !== 'OPTED_OUT' && (
                        <TakeoverMacroBar
                          defaultLanguage={detail.conversation.language}
                          brand={detail.conversation.brand}
                          awb={detail.conversation.awb}
                          disabled={sendingHuman}
                          onInsert={(val) => setHumanDraft(val)}
                          onQuickSend={(val) => void sendHumanText(val, 'reply')}
                        />
                      )}

                      <form
                        onSubmit={handleSendHuman}
                        className={`p-2.5 border-t border-[#141311]/20 flex gap-2 shrink-0 ${
                          composerMode === 'note' ? 'bg-[#FBF2DC]' : 'bg-[#F6F1E6]'
                        }`}
                      >
                        <input
                          type="text"
                          value={humanDraft}
                          onChange={(e) => setHumanDraft(e.target.value)}
                          disabled={
                            sendingHuman ||
                            (composerMode === 'reply' && detail.conversation.state === 'OPTED_OUT')
                          }
                          placeholder={
                            composerMode === 'note'
                              ? 'Private note (never sent to customer)...'
                              : detail.conversation.state === 'OPTED_OUT'
                                ? 'Opted out (STOP) — replies blocked'
                                : 'Reply as desk operator...'
                          }
                          className={`flex-1 px-3 py-1.5 text-xs bg-[#FCF9F2] text-[#141311] placeholder:text-[#534D45]/75 border rounded-md focus:outline-none disabled:bg-[#EDE5D5] ${
                            composerMode === 'note'
                              ? 'border-[#E0A526] focus:border-[#8C5B05]'
                              : 'border-[#141311]/25 focus:border-[#0F7A4D]'
                          }`}
                        />
                        <button
                          type="submit"
                          disabled={
                            !humanDraft.trim() ||
                            sendingHuman ||
                            (composerMode === 'reply' && detail.conversation.state === 'OPTED_OUT')
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-[#141311] rounded-md disabled:opacity-45 cursor-pointer shrink-0 transition-colors ${
                            composerMode === 'note'
                              ? 'bg-[#E0A526] text-[#141311] hover:bg-[#D96228] hover:text-[#FCF9F2]'
                              : 'bg-[#141311] text-[#FCF9F2] hover:bg-[#BD342B]'
                          }`}
                        >
                          {composerMode === 'note' ? (
                            <>
                              <StickyNote className="w-3.5 h-3.5" />
                              Save
                            </>
                          ) : (
                            <>
                              <Send className="w-3.5 h-3.5" />
                              Send
                            </>
                          )}
                        </button>
                      </form>
                    </div>

                    {/* Split-pane Customer Simulator */}
                    {showSimulator && (
                      <CustomerSimulatorPane
                        conversation={detail.conversation}
                        messages={detail.messages}
                        onCreateNew={() => setShowCreateModal(true)}
                        onMessageSent={async (updatedConv, updatedMessages) => {
                          detailVersionRef.current += 1;
                          setDetail((prev) =>
                            prev && prev.conversation.id === updatedConv.id
                              ? { ...prev, conversation: updatedConv, messages: updatedMessages }
                              : prev
                          );
                          await Promise.all([fetchDetail(updatedConv.id), fetchListAndOverview()]);
                        }}
                      />
                    )}
                  </div>
                </>
              )}
            </main>

            {/* Right: Shipment Facts + Audit Timeline */}
            <aside className="lg:col-span-3 bg-[#F6F1E6] p-4 space-y-5 overflow-y-auto max-h-[680px]">
              {!detail ? (
                <p className="text-xs text-[#534D45]">Shipment details and timeline appear here.</p>
              ) : (
                <>
                  <div className="space-y-3">
                    <h3 className="font-poster font-black uppercase text-xl leading-none tracking-wide text-[#141311] border-b-2 border-[#141311] pb-2">
                      Shipment facts
                    </h3>
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-2 text-xs">
                      <dt className="text-[#534D45]">Status</dt>
                      <dd className="font-mono font-semibold text-[#141311] text-right">
                        {detail.shipment?.status || 'NDR'}
                      </dd>
                      <dt className="text-[#534D45]">Payment</dt>
                      <dd className="font-mono font-semibold text-[#141311] text-right">
                        {detail.shipment?.payment_mode || detail.conversation.payment_mode}
                      </dd>
                      <dt className="text-[#534D45]">COD amount</dt>
                      <dd className="font-mono font-bold tabular-nums text-[#141311] text-right">
                        ₹{detail.conversation.cod_amount}
                      </dd>
                      <dt className="text-[#534D45]">Attempt</dt>
                      <dd className="font-mono tabular-nums text-[#141311] text-right">
                        #{detail.conversation.attempt_no}
                      </dd>
                      <dt className="text-[#534D45]">Phone</dt>
                      <dd className="font-mono text-[#141311] text-right">
                        {detail.conversation.phone_masked}
                      </dd>
                      <dt className="text-[#534D45]">City / Pin</dt>
                      <dd className="font-mono text-[#141311] text-right">
                        {detail.shipment?.city || detail.conversation.city} ·{' '}
                        {detail.shipment?.pincode || detail.conversation.pincode}
                      </dd>
                      <dt className="text-[#534D45]">Next attempt</dt>
                      <dd className="font-mono text-[#141311] text-right">
                        {detail.shipment?.next_attempt
                          ? `${detail.shipment.next_attempt.date} ${detail.shipment.next_attempt.slot}`
                          : '—'}
                      </dd>
                      <dt className="text-[#534D45]">Opted out</dt>
                      <dd className="font-semibold text-[#141311] text-right">
                        {detail.shipment?.opted_out || detail.conversation.state === 'OPTED_OUT' ? 'Yes' : 'No'}
                      </dd>
                    </dl>
                    <div className="pt-2 border-t border-[#141311]/15 text-xs text-[#534D45] space-y-1">
                      <p>
                        <span className="font-semibold text-[#141311]">Remark:</span>{' '}
                        {detail.conversation.courier_remark}
                      </p>
                      <p>
                        <span className="font-semibold text-[#141311]">Items:</span>{' '}
                        {detail.conversation.items_summary}
                      </p>
                      {detail.conversation.last_payment_link && (
                        <p className="text-[#0F7A4D] font-medium break-all">
                          TMS payment link issued (system sent directly to customer).
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="font-poster font-black uppercase text-xl leading-none tracking-wide text-[#141311] border-b-2 border-[#141311] pb-2">
                      Masked timeline
                    </h3>
                    {detail.timeline.length === 0 ? (
                      <p className="text-xs text-[#534D45]">No events recorded yet.</p>
                    ) : (
                      <ol className="space-y-2.5 text-xs">
                        {detail.timeline.map((ev) => {
                          const isNote = ev.type === 'internal_note';
                          return (
                            <li
                              key={ev.id}
                              className={`space-y-0.5 pb-2 border-b border-[#141311]/10 last:border-0 ${
                                isNote
                                  ? 'bg-[#FBF2DC] border border-[#E0A526] px-2.5 py-2 rounded-md'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-mono font-bold ${
                                    isNote ? 'text-[#5C3D04]' : 'text-[#141311]'
                                  }`}
                                >
                                  {isNote ? 'internal_note (private)' : ev.type}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-[#534D45]">
                                  {formatTime(ev.created_at)}
                                </span>
                              </div>
                              <p className={`leading-snug ${isNote ? 'text-[#5C3D04]' : 'text-[#534D45]'}`}>
                                {ev.summary}
                              </p>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}

      {/* Create Sandbox NDR Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-ndr-title"
          className="animate-fade-in fixed inset-0 bg-[#141311]/45 flex items-center justify-center p-4 z-50"
        >
          <div className="animate-scale-in bg-[#F6F1E6] border border-[#141311] rounded-lg shadow-print max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b-2 border-[#141311] pb-2">
              <h2 id="create-ndr-title" className="font-poster font-black uppercase text-2xl leading-none text-[#141311]">
                Create sandbox NDR
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setShowCreateModal(false)}
                className="text-[#534D45] hover:text-[#141311] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSandboxNdr} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-[#534D45] mb-1" htmlFor="ndr-reason">
                  Failure reason
                </label>
                <select
                  id="ndr-reason"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value as ReasonCode)}
                  className="w-full px-3 py-2 text-sm border border-[#141311]/30 rounded-md bg-[#FCF9F2] text-[#141311]"
                >
                  {(Object.keys(REASON_LABELS) as ReasonCode[]).map((r) => (
                    <option key={r} value={r}>
                      {REASON_LABELS[r]} ({r})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-[#534D45] mb-1" htmlFor="ndr-lang">
                  Preferred language
                </label>
                <select
                  id="ndr-lang"
                  value={newLang}
                  onChange={(e) => setNewLang(e.target.value as 'en' | 'hi' | 'ta')}
                  className="w-full px-3 py-2 text-sm border border-[#141311]/30 rounded-md bg-[#FCF9F2] text-[#141311]"
                >
                  <option value="en">English (en)</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="ta">Tamil (ta)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-[#534D45] mb-1" htmlFor="ndr-name">
                  Customer name
                </label>
                <input
                  id="ndr-name"
                  type="text"
                  value={newCustomer}
                  onChange={(e) => setNewCustomer(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#141311]/30 rounded-md bg-[#FCF9F2] text-[#141311]"
                  required
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/30 rounded-md hover:bg-[#EDE5D5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-bold text-[#FCF9F2] bg-[#BD342B] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Creating...' : 'Create & start chat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Operator & Safety Tools Drawer */}
      <SafetyAndToolsDrawer
        open={showSafetyDrawer}
        onClose={() => setShowSafetyDrawer(false)}
        onSeedDemo={handleSeedDemoBatch}
        seeding={seedingDemo}
        onExportCsv={handleExportCsv}
        filteredCount={sortedConversations.length}
        overview={overview}
        onGenerateTmsKey={handleGenerateTmsKey}
        generatingKey={generatingKey}
      />

      {/* Animated High-Priority Alert Toasts */}
      <AlertToastStack
        items={alertToasts}
        onDismiss={dismissToast}
        onOpenConversation={(id) => {
          selectedIdRef.current = id;
          setSelectedId(id);
          setActiveTab('desk');
        }}
      />
    </div>
  );
}
