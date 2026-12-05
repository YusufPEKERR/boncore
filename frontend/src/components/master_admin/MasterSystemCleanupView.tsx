import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles, HardDrive, RefreshCw, Trash2, Database, FileText,
  Archive, ShieldAlert, Megaphone, LifeBuoy, WifiOff, Layers,
  Image as ImageIcon, CheckCircle2, AlertTriangle, Clock, Cpu,
  DownloadCloud, Loader2, SlidersHorizontal, X
} from 'lucide-react';
import { sound } from '../../services/sound';

interface LatestDailyBackup {
  name: string;
  size_mb: number;
  modified_at: string;
}

interface MaintenanceHealth {
  disk_total_gb: number;
  disk_used_gb: number;
  disk_free_gb: number;
  disk_used_percent: number;
  disk_warning: boolean;
  process_ram_mb: number;
  process_sys_mb: number;
  goroutines: number;
  uptime_seconds: number;
  tenants_count: number;
  total_backups_count: number;
  total_backups_mb: number;
  latest_daily_backup?: LatestDailyBackup | null;
  reclaimable_mb: number;
}

interface MaintenanceItem {
  id: string;
  title: string;
  description: string;
  count: number;
  unit: string;
  size_bytes: number;
  size_mb: number;
  safe_auto: boolean;
  configurable_days?: boolean;
  days?: number;
  keep_latest?: number;
  severity: 'clean' | 'low' | 'medium' | 'high';
  details: string[];
  extra?: string;
}

interface MaintenanceOverview {
  scanned_at: string;
  health: MaintenanceHealth;
  items: MaintenanceItem[];
}

const ITEM_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  server_logs: FileText,
  old_backups: Archive,
  sqlite_optimize: Database,
  orphan_files: ShieldAlert,
  old_audit_logs: Clock,
  expired_announcements: Megaphone,
  closed_tickets: LifeBuoy,
  stale_fleet_devices: WifiOff,
  static_cache: Layers,
  unused_uploads: ImageIcon,
};

function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}g ${hours}s ${mins}dk`;
  if (hours > 0) return `${hours}s ${mins}dk`;
  return `${mins}dk`;
}

export const MasterSystemCleanupView: React.FC = () => {
  const [overview, setOverview] = useState<MaintenanceOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Configurable retention parameters
  const [backupDays, setBackupDays] = useState<number>(14);
  const [keepLatest, setKeepLatest] = useState<number>(5);
  const [auditDays, setAuditDays] = useState<number>(90);
  const [ticketDays, setTicketDays] = useState<number>(90);
  const [fleetDays, setFleetDays] = useState<number>(30);

  // Confirmation modal state
  const [confirmTarget, setConfirmTarget] = useState<{
    action: string;
    title: string;
    description: string;
    days?: number;
    keepLatest?: number;
    details?: string[];
  } | null>(null);

  const loadOverview = useCallback(async (isManual = false) => {
    if (isManual) sound.beep();
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        backup_days: String(backupDays),
        keep_latest: String(keepLatest),
        audit_days: String(auditDays),
        ticket_days: String(ticketDays),
        fleet_days: String(fleetDays),
        _t: String(Date.now()),
      });
      const res = await fetch(`/api/master/maintenance/overview?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || 'Bakım verileri alınamadı.');
      }
      const data: MaintenanceOverview = await res.json();
      setOverview(data);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Sistem taraması başarısız oldu.' });
    } finally {
      setLoading(false);
    }
  }, [backupDays, keepLatest, auditDays, ticketDays, fleetDays]);

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  const executeCleanup = async (action: string, days?: number, keep?: number) => {
    setConfirmTarget(null);
    setRunningAction(action);
    setNotice(null);
    sound.beep();
    try {
      const res = await fetch('/api/master/maintenance/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          days: days || 0,
          keep_latest: keep || keepLatest,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || data?.message || 'Temizlik işlemi başarısız oldu.');
      }
      sound.cashDrawer();
      const freedLabel = Number(data?.freed_mb || 0) > 0 ? ` (Açılan alan: ${Number(data.freed_mb).toFixed(2)} MB)` : '';
      setNotice({
        type: 'success',
        text: `${data?.message || 'İşlem tamamlandı.'}${freedLabel}`,
      });
      await loadOverview(false);
    } catch (err: any) {
      sound.warning();
      setNotice({ type: 'error', text: err?.message || 'Temizlik işlemi sırasında hata oluştu.' });
    } finally {
      setRunningAction(null);
    }
  };

  const getDaysForItem = (id: string): number | undefined => {
    if (id === 'old_backups') return backupDays;
    if (id === 'old_audit_logs') return auditDays;
    if (id === 'closed_tickets') return ticketDays;
    if (id === 'stale_fleet_devices') return fleetDays;
    return undefined;
  };

  const requestItemCleanup = (item: MaintenanceItem) => {
    const days = getDaysForItem(item.id);
    if (!item.safe_auto) {
      setConfirmTarget({
        action: item.id,
        title: item.title,
        description: `${item.count} ${item.unit}${item.size_mb > 0 ? ` (${item.size_mb.toFixed(2)} MB)` : ''} kalıcı olarak temizlenecek. Devam etmek istiyor musunuz?`,
        days,
        keepLatest: item.id === 'old_backups' ? keepLatest : undefined,
        details: item.details,
      });
    } else {
      executeCleanup(item.id, days, item.id === 'old_backups' ? keepLatest : undefined);
    }
  };

  const health = overview?.health;
  const diskPct = health?.disk_used_percent || 0;
  const diskBarColor =
    diskPct >= 85 ? 'bg-rose-500' : diskPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header & Quick Global Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
              Sistem Bakım & Temizlik Merkezi
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Zamanla biriken sunucu logları, eski yedekler, SQLite WAL/boş alanları, sahipsiz dosyalar ve geçmiş kayıtları tek ekrandan yönetin.
            </p>
            {overview?.scanned_at && (
              <p className="text-[11px] font-bold text-slate-400 mt-1">
                Son tarama: {overview.scanned_at}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadOverview(true)}
            disabled={loading || runningAction !== null}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Yeniden Tara</span>
          </button>

          <button
            type="button"
            onClick={() => executeCleanup('run_daily_backup')}
            disabled={runningAction !== null}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {runningAction === 'run_daily_backup' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="w-3.5 h-3.5" />
            )}
            <span>Anlık Tam Yedek Al</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setConfirmTarget({
                action: 'run_all_safe',
                title: 'Güvenli Toplu Sistem Temizliği',
                description:
                  'Sunucu logları sıfırlanır, eski yedekler budanır (en yeni ' +
                  keepLatest +
                  ' yedek korunur), tüm SQLite veritabanları WAL+VACUUM ile optimize edilir, süresi dolmuş duyurular, pasif filo cihazları ve .fiber.gz önbellekleri temizlenir. Restoran sipariş/satış verilerine dokunulmaz.',
                days: backupDays,
                keepLatest,
              })
            }
            disabled={runningAction !== null}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-emerald-600 hover:from-brand-700 hover:to-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-50"
          >
            {runningAction === 'run_all_safe' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>Güvenli Toplu Temizlik</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 animate-fadeIn ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* System Health KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Disk Health */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">Sunucu Diski</span>
            <HardDrive className={`w-4 h-4 ${health?.disk_warning ? 'text-rose-500' : 'text-emerald-500'}`} />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xl font-black text-slate-900 dark:text-white font-mono">
              {health ? `${health.disk_free_gb.toFixed(2)} GB` : '—'}
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              Boş / {health ? `${health.disk_total_gb.toFixed(1)} GB` : '—'}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${diskBarColor}`} style={{ width: `${Math.min(100, diskPct)}%` }} />
          </div>
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className={health?.disk_warning ? 'text-rose-600' : 'text-slate-500'}>
              %{diskPct.toFixed(1)} Dolu {health?.disk_warning ? '(⚠️ Kritik Eşik)' : ''}
            </span>
            <span className="text-slate-400">{health?.tenants_count || 0} Restoran</span>
          </div>
        </div>

        {/* Runtime RAM & Uptime */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">Go Sunucu Sağlığı</span>
            <Cpu className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">
            {health ? `${health.process_ram_mb.toFixed(1)} MB` : '—'}
          </div>
          <div className="text-[11px] font-bold text-slate-500 flex items-center justify-between">
            <span>Sys: {health ? `${health.process_sys_mb.toFixed(1)} MB` : '—'}</span>
            <span>{health?.goroutines || 0} Goroutine</span>
          </div>
          <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
            Çalışma süresi: {health ? formatUptime(health.uptime_seconds) : '—'}
          </div>
        </div>

        {/* Last Automatic Daily Backup */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">Son Günlük Yedek</span>
            <Archive className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white truncate">
            {health?.latest_daily_backup ? health.latest_daily_backup.modified_at : 'Henüz alınmadı'}
          </div>
          <div className="text-[11px] font-mono text-slate-500 truncate">
            {health?.latest_daily_backup
              ? `${health.latest_daily_backup.name} (${health.latest_daily_backup.size_mb.toFixed(2)} MB)`
              : 'Günlük yedek klasörü boş'}
          </div>
          <div className="text-[11px] font-bold text-purple-600 dark:text-purple-400">
            Toplam {health?.total_backups_count || 0} yedek ({health ? health.total_backups_mb.toFixed(2) : '0.00'} MB)
          </div>
        </div>

        {/* Reclaimable Space */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">Temizlenebilir Alan</span>
            <Trash2 className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono">
            {health ? `${health.reclaimable_mb.toFixed(2)} MB` : '—'}
          </div>
          <div className="text-[11px] font-bold text-slate-500">
            Loglar, eski yedekler, WAL & önbellek
          </div>
          <div className="text-[11px] font-bold text-slate-400">
            10 bakım kategorisi tarandı
          </div>
        </div>
      </div>

      {/* Retention Policy Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5 font-black text-slate-700 dark:text-slate-200 mr-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
            <span>Saklama Süreleri:</span>
          </div>

          <label className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
            <span>Yedek:</span>
            <select
              value={backupDays}
              onChange={(e) => setBackupDays(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
            >
              <option value={7}>7+ gün</option>
              <option value={14}>14+ gün</option>
              <option value={30}>30+ gün</option>
              <option value={60}>60+ gün</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
            <span>Korunacak Yedek:</span>
            <select
              value={keepLatest}
              onChange={(e) => setKeepLatest(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
            >
              <option value={3}>Son 3</option>
              <option value={5}>Son 5</option>
              <option value={10}>Son 10</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
            <span>Audit Log:</span>
            <select
              value={auditDays}
              onChange={(e) => setAuditDays(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
            >
              <option value={30}>30+ gün</option>
              <option value={60}>60+ gün</option>
              <option value={90}>90+ gün</option>
              <option value={180}>180+ gün</option>
              <option value={365}>365+ gün</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
            <span>Destek Talebi:</span>
            <select
              value={ticketDays}
              onChange={(e) => setTicketDays(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
            >
              <option value={30}>30+ gün</option>
              <option value={90}>90+ gün</option>
              <option value={180}>180+ gün</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
            <span>Pasif Cihaz:</span>
            <select
              value={fleetDays}
              onChange={(e) => setFleetDays(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
            >
              <option value={7}>7+ gün</option>
              <option value={30}>30+ gün</option>
              <option value={60}>60+ gün</option>
            </select>
          </label>
        </div>
      </div>

      {/* 10 Maintenance Categories Grid */}
      {loading && !overview ? (
        <div className="p-12 text-center text-xs font-bold text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
          <span>Sunucu ve veritabanları taranıyor...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(overview?.items || []).map((item) => {
            const Icon = ITEM_ICONS[item.id] || Trash2;
            const isRunningThis = runningAction === item.id;
            const hasWork = item.id === 'sqlite_optimize' || item.count > 0 || item.size_bytes > 0;

            const severityStyle =
              item.severity === 'high'
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                : item.severity === 'medium'
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                : item.severity === 'low'
                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';

            const severityText =
              item.severity === 'high'
                ? 'Yüksek'
                : item.severity === 'medium'
                ? 'Temizlik Önerilir'
                : item.severity === 'low'
                ? 'Normal'
                : 'Temiz';

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${severityStyle}`}>
                      {severityText}
                    </span>
                  </div>

                  {/* Metrics Row */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono font-black text-slate-800 dark:text-slate-200">
                      {item.count} {item.unit}
                    </span>
                    {item.size_mb > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 font-mono font-black text-amber-700 dark:text-amber-300">
                        {item.size_mb.toFixed(2)} MB
                      </span>
                    )}
                    {item.extra && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-500">
                        {item.extra}
                      </span>
                    )}
                    <span
                      className={`px-2 py-1 rounded-lg font-bold ${
                        item.safe_auto
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.safe_auto ? 'Toplu Temizliğe Dahil' : 'Manuel Onaylı'}
                    </span>
                  </div>

                  {/* Preview Details */}
                  {item.details && item.details.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1 max-h-28 overflow-y-auto">
                      {item.details.map((d, idx) => (
                        <div key={idx} className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                          • {d}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                  <button
                    type="button"
                    disabled={!hasWork || runningAction !== null}
                    onClick={() => requestItemCleanup(item)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      item.id === 'sqlite_optimize'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : item.safe_auto
                        ? 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white'
                        : 'bg-rose-600 hover:bg-rose-700 text-white'
                    }`}
                  >
                    {isRunningThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : item.id === 'sqlite_optimize' ? (
                      <Database className="w-3.5 h-3.5" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>{item.id === 'sqlite_optimize' ? 'Optimize Et (VACUUM)' : 'Temizle'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-fadeIn">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">{confirmTarget.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {confirmTarget.description}
                </p>
              </div>
            </div>

            {confirmTarget.details && confirmTarget.details.length > 0 && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 max-h-36 overflow-y-auto space-y-1">
                {confirmTarget.details.map((line, i) => (
                  <div key={i} className="text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate">
                    • {line}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => executeCleanup(confirmTarget.action, confirmTarget.days, confirmTarget.keepLatest)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
              >
                Onayla ve Çalıştır
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
