import React, { useState, useEffect, useCallback } from 'react';
import {
  Database, Trash2, Edit, RefreshCw, AlertTriangle, CheckCircle2,
  Calendar, Search, Layers, Package, Receipt, Wallet, RotateCcw,
  ShieldAlert, HardDrive, UtensilsCrossed, Users, FileText, X,
  CheckSquare, Square, Sparkles, ArrowRight
} from 'lucide-react';
import { sound } from '../../services/sound';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface MasterDataManagementViewProps {
  tenants: any[];
  selectedTenantId: number | null;
  onSelectTenant: (id: number) => void;
  onNavigateTab?: (tab: string) => void;
  onRefreshMasterData?: () => void;
}

type SubTab = 'reset_center' | 'z_reports' | 'orders' | 'expenses';

const getMasterHeaders = (includeJson = false): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  try {
    const token = localStorage.getItem('boncore_master_token') || localStorage.getItem('boncore_token') || '';
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {}
  return headers;
};

const PAYMENT_OPTIONS = [
  { value: 'cash', label: 'Nakit' },
  { value: 'credit_card', label: 'Kredi Kartı / POS' },
  { value: 'sodexo', label: 'Sodexo' },
  { value: 'multinet', label: 'Multinet / Ticket' },
  { value: 'open_account', label: 'Açık Hesap (Cari)' },
  { value: 'online', label: 'Online Ödeme' }
];

export const MasterDataManagementView: React.FC<MasterDataManagementViewProps> = ({
  tenants,
  selectedTenantId,
  onSelectTenant,
  onNavigateTab,
  onRefreshMasterData
}) => {
  const currentTenantId = selectedTenantId || (tenants.length > 0 ? tenants[0].id : null);
  const selectedTenant = tenants.find(t => t.id === currentTenantId) || tenants[0] || null;

  const [subTab, setSubTab] = useState<SubTab>('z_reports');
  const [loading, setLoading] = useState<boolean>(false);
  const [summary, setSummary] = useState<any>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Z-Reports state
  const [zReports, setZReports] = useState<any[]>([]);
  const [zStartDate, setZStartDate] = useState<string>('');
  const [zEndDate, setZEndDate] = useState<string>('');
  const [zStatus, setZStatus] = useState<string>('all');
  const [selectedZIds, setSelectedZIds] = useState<number[]>([]);
  const [editingZ, setEditingZ] = useState<any | null>(null);
  const [zAutoRecalc, setZAutoRecalc] = useState<boolean>(true);

  // Orders state
  const [orders, setOrders] = useState<any[]>([]);
  const [orderStartDate, setOrderStartDate] = useState<string>('');
  const [orderEndDate, setOrderEndDate] = useState<string>('');
  const [orderStatus, setOrderStatus] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);
  const [editingOrder, setEditingOrder] = useState<any | null>(null);
  const [dateDeleteIncludeZ, setDateDeleteIncludeZ] = useState<boolean>(true);
  const [dateDeleteIncludeExp, setDateDeleteIncludeExp] = useState<boolean>(false);

  // Expenses state
  const [expenses, setExpenses] = useState<any[]>([]);
  const [selectedExpIds, setSelectedExpIds] = useState<number[]>([]);
  const [editingExpense, setEditingExpense] = useState<any | null>(null);

  // Reset center state
  const [resetOpts, setResetOpts] = useState({
    preset: 'custom',
    reset_reports_and_orders: false,
    reset_products_only: false,
    reset_categories_and_menu: false,
    category_ids: [] as number[],
    reset_stock_movements: false,
    reset_ingredients_full: false,
    clear_open_tables_state: false,
    reset_tables_and_areas: false,
    reset_customers_and_reservations: false,
    reset_audit_logs: false,
    reset_staff_non_admin: false,
    start_date: '',
    end_date: '',
    auto_backup: true
  });
  const [previewResult, setPreviewResult] = useState<any | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [executeModalOpen, setExecuteModalOpen] = useState<boolean>(false);
  const [confirmCodeInput, setConfirmCodeInput] = useState<string>('');
  const [executing, setExecuting] = useState<boolean>(false);
  const [lastResetResult, setLastResetResult] = useState<any | null>(null);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => Promise<void> | void;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadSummary = useCallback(async () => {
    if (!currentTenantId) return;
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/data-summary?_t=${Date.now()}`, {
        headers: getMasterHeaders(),
        cache: 'no-store'
      });
      if (res.ok) {
        setSummary(await res.json());
      }
    } catch {}
  }, [currentTenantId]);

  const loadZReports = useCallback(async () => {
    if (!currentTenantId) return;
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (zStatus && zStatus !== 'all') q.set('status', zStatus);
      if (zStartDate) q.set('start_date', zStartDate);
      if (zEndDate) q.set('end_date', zEndDate);
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/z-reports?${q.toString()}`, {
        headers: getMasterHeaders(),
        cache: 'no-store'
      });
      if (res.ok) {
        const d = await res.json();
        setZReports(d.items || []);
        setSelectedZIds([]);
      }
    } finally {
      setLoading(false);
    }
  }, [currentTenantId, zStatus, zStartDate, zEndDate]);

  const loadOrders = useCallback(async () => {
    if (!currentTenantId) return;
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (orderStatus && orderStatus !== 'all') q.set('status', orderStatus);
      if (orderStartDate) q.set('start_date', orderStartDate);
      if (orderEndDate) q.set('end_date', orderEndDate);
      if (orderSearch.trim()) q.set('search', orderSearch.trim());
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/orders?${q.toString()}`, {
        headers: getMasterHeaders(),
        cache: 'no-store'
      });
      if (res.ok) {
        const d = await res.json();
        setOrders(d.items || []);
        setSelectedOrderIds([]);
      }
    } finally {
      setLoading(false);
    }
  }, [currentTenantId, orderStatus, orderStartDate, orderEndDate, orderSearch]);

  const loadExpenses = useCallback(async () => {
    if (!currentTenantId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/expenses?_t=${Date.now()}`, {
        headers: getMasterHeaders(),
        cache: 'no-store'
      });
      if (res.ok) {
        const d = await res.json();
        setExpenses(d.items || []);
        setSelectedExpIds([]);
      }
    } finally {
      setLoading(false);
    }
  }, [currentTenantId]);

  useEffect(() => {
    if (!currentTenantId) return;
    setPreviewResult(null);
    setLastResetResult(null);
    loadSummary();
    if (subTab === 'z_reports') loadZReports();
    if (subTab === 'orders') loadOrders();
    if (subTab === 'expenses') loadExpenses();
  }, [currentTenantId, subTab, loadSummary, loadZReports, loadOrders, loadExpenses]);

  const handleSaveZReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenantId || !editingZ) return;
    sound.beep();
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/z-reports/${editingZ.id}`, {
        method: 'PUT',
        headers: getMasterHeaders(true),
        body: JSON.stringify({ ...editingZ, auto_recalc_total: zAutoRecalc })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Z-Raporu güncellenemedi.');
      sound.cashDrawer();
      showToast('Z-Raporu güncellendi.');
      setEditingZ(null);
      loadZReports();
      loadSummary();
    } catch (err: any) {
      sound.warning();
      showToast(err.message || 'Güncelleme hatası.', 'error');
    }
  };

  const handleDeleteZReports = (ids: number[]) => {
    if (!currentTenantId || ids.length === 0) return;
    setConfirmState({
      isOpen: true,
      title: 'Z-Raporlarını Sil',
      message: `${ids.length} adet Z-Raporu kaydı silinecek (işlem öncesi otomatik veritabanı yedeği alınır). Onaylıyor musunuz?`,
      onConfirm: async () => {
        setConfirmState(prev => ({ ...prev, isOpen: false }));
        const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/z-reports`, {
          method: 'DELETE',
          headers: getMasterHeaders(true),
          body: JSON.stringify({ ids, auto_backup: true })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sound.warning();
          showToast(data.detail || 'Z-Raporları silinemedi.', 'error');
          return;
        }
        sound.cashDrawer();
        showToast(data.message || 'Z-Raporları silindi.');
        loadZReports();
        loadSummary();
      }
    });
  };

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenantId || !editingOrder) return;
    sound.beep();
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/orders/${editingOrder.id}`, {
        method: 'PUT',
        headers: getMasterHeaders(true),
        body: JSON.stringify(editingOrder)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Adisyon güncellenemedi.');
      sound.cashDrawer();
      showToast('Adisyon kaydı güncellendi.');
      setEditingOrder(null);
      loadOrders();
      loadSummary();
    } catch (err: any) {
      sound.warning();
      showToast(err.message || 'Güncelleme hatası.', 'error');
    }
  };

  const handleDeleteOrders = (ids: number[], byDateRange = false) => {
    if (!currentTenantId) return;
    const msg = byDateRange
      ? `${orderStartDate || 'Başlangıç'} – ${orderEndDate || 'Bugün'} aralığındaki tüm adisyonlar${dateDeleteIncludeZ ? ' + Z-Raporları' : ''}${dateDeleteIncludeExp ? ' + Kasa Hareketleri' : ''} silinecek. İşlem öncesi otomatik yedek alınacaktır.`
      : `${ids.length} adet adisyon kalemleri ve ödemeleriyle birlikte silinecek. İşlem öncesi otomatik yedek alınacaktır.`;

    setConfirmState({
      isOpen: true,
      title: byDateRange ? 'Tarih Aralığına Göre Rapor Sil' : 'Seçili Adisyonları Sil',
      message: msg,
      onConfirm: async () => {
        setConfirmState(prev => ({ ...prev, isOpen: false }));
        const payload = byDateRange
          ? {
              start_date: orderStartDate,
              end_date: orderEndDate,
              include_z_reports: dateDeleteIncludeZ,
              include_expenses: dateDeleteIncludeExp,
              auto_backup: true
            }
          : { ids, auto_backup: true };
        const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/orders`, {
          method: 'DELETE',
          headers: getMasterHeaders(true),
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sound.warning();
          showToast(data.detail || 'Silme işlemi başarısız.', 'error');
          return;
        }
        sound.cashDrawer();
        showToast(data.message || 'Adisyon kayıtları silindi.');
        loadOrders();
        loadSummary();
      }
    });
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenantId || !editingExpense) return;
    sound.beep();
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/expenses/${editingExpense.id}`, {
        method: 'PUT',
        headers: getMasterHeaders(true),
        body: JSON.stringify(editingExpense)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Kasa hareketi güncellenemedi.');
      sound.cashDrawer();
      showToast('Kasa hareketi güncellendi.');
      setEditingExpense(null);
      loadExpenses();
      loadSummary();
    } catch (err: any) {
      sound.warning();
      showToast(err.message || 'Güncelleme hatası.', 'error');
    }
  };

  const handleDeleteExpenses = (ids: number[]) => {
    if (!currentTenantId || ids.length === 0) return;
    setConfirmState({
      isOpen: true,
      title: 'Kasa Hareketlerini Sil',
      message: `${ids.length} adet kasa giriş/çıkış hareketi silinecek. Onaylıyor musunuz?`,
      onConfirm: async () => {
        setConfirmState(prev => ({ ...prev, isOpen: false }));
        const res = await fetch(`/api/master/tenants/${currentTenantId}/reports/expenses`, {
          method: 'DELETE',
          headers: getMasterHeaders(true),
          body: JSON.stringify({ ids, auto_backup: true })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sound.warning();
          showToast(data.detail || 'Silinemedi.', 'error');
          return;
        }
        sound.cashDrawer();
        showToast(data.message || 'Kasa hareketleri silindi.');
        loadExpenses();
        loadSummary();
      }
    });
  };

  const applyPresetSelection = (presetName: string) => {
    sound.beep();
    setPreviewResult(null);
    if (presetName === 'live_readiness') {
      setResetOpts(prev => ({
        ...prev,
        preset: 'live_readiness',
        reset_reports_and_orders: true,
        reset_products_only: false,
        reset_categories_and_menu: false,
        category_ids: [],
        reset_stock_movements: true,
        reset_ingredients_full: false,
        clear_open_tables_state: true,
        reset_tables_and_areas: false,
        reset_customers_and_reservations: true,
        reset_audit_logs: true,
        reset_staff_non_admin: false
      }));
    } else if (presetName === 'reports_only') {
      setResetOpts(prev => ({
        ...prev,
        preset: 'reports_only',
        reset_reports_and_orders: true,
        reset_products_only: false,
        reset_categories_and_menu: false,
        category_ids: [],
        reset_stock_movements: false,
        reset_ingredients_full: false,
        clear_open_tables_state: true,
        reset_tables_and_areas: false,
        reset_customers_and_reservations: false,
        reset_audit_logs: false,
        reset_staff_non_admin: false
      }));
    } else if (presetName === 'products_only') {
      setResetOpts(prev => ({
        ...prev,
        preset: 'products_only',
        reset_reports_and_orders: false,
        reset_products_only: true,
        reset_categories_and_menu: false,
        category_ids: [],
        reset_stock_movements: false,
        reset_ingredients_full: false,
        clear_open_tables_state: false,
        reset_tables_and_areas: false,
        reset_customers_and_reservations: false,
        reset_audit_logs: false,
        reset_staff_non_admin: false
      }));
    } else if (presetName === 'menu_full') {
      setResetOpts(prev => ({
        ...prev,
        preset: 'menu_full',
        reset_reports_and_orders: false,
        reset_products_only: false,
        reset_categories_and_menu: true,
        category_ids: [],
        reset_stock_movements: false,
        reset_ingredients_full: false,
        clear_open_tables_state: false,
        reset_tables_and_areas: false,
        reset_customers_and_reservations: false,
        reset_audit_logs: false,
        reset_staff_non_admin: false
      }));
    }
  };

  const handlePreviewReset = async () => {
    if (!currentTenantId) return;
    sound.beep();
    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/data-reset/preview`, {
        method: 'POST',
        headers: getMasterHeaders(true),
        body: JSON.stringify(resetOpts)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Önizleme alınamadı.');
      setPreviewResult(data);
    } catch (err: any) {
      sound.warning();
      showToast(err.message || 'Önizleme hatası.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenExecuteModal = async () => {
    await handlePreviewReset();
    setConfirmCodeInput('');
    setExecuteModalOpen(true);
  };

  const handleExecuteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenantId || !selectedTenant) return;
    if (confirmCodeInput.trim().toLowerCase() !== String(selectedTenant.code || '').toLowerCase()) {
      sound.warning();
      showToast(`Onay için restoran kodunu (@${selectedTenant.code}) eksiksiz yazın.`, 'error');
      return;
    }
    setExecuting(true);
    try {
      const res = await fetch(`/api/master/tenants/${currentTenantId}/data-reset/execute`, {
        method: 'POST',
        headers: getMasterHeaders(true),
        body: JSON.stringify({ ...resetOpts, confirm_code: confirmCodeInput.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Sıfırlama başarısız.');
      sound.cashDrawer();
      setExecuteModalOpen(false);
      setLastResetResult(data);
      setPreviewResult(null);
      showToast(data.message || 'Seçilen veriler sıfırlandı!');
      loadSummary();
      onRefreshMasterData?.();
    } catch (err: any) {
      sound.warning();
      showToast(err.message || 'Sıfırlama hatası.', 'error');
    } finally {
      setExecuting(false);
    }
  };

  const toggleCategoryID = (catID: number) => {
    setResetOpts(prev => {
      const exists = prev.category_ids.includes(catID);
      return {
        ...prev,
        preset: 'custom',
        category_ids: exists ? prev.category_ids.filter(id => id !== catID) : [...prev.category_ids, catID]
      };
    });
  };

  const counts = summary?.counts || {};
  const financials = summary?.financials || {};
  const categoriesList: any[] = summary?.categories || [];

  const AFFECTED_LABELS: Record<string, string> = {
    orders: 'Adisyon / Sipariş',
    order_items: 'Adisyon Ürün Kalemi',
    payments: 'Ödeme Kaydı',
    cash_registers: 'Gün Sonu Z-Raporu / Vardiya',
    cash_expenses: 'Kasa Giriş/Çıkış Masrafı',
    delivery_orders: 'Paket Sipariş Kaydı',
    categories: 'Menü Kategorisi',
    products: 'Menü Ürünü',
    variants: 'Ürün Varyantı',
    modifier_groups: 'Opsiyon / İlave Grubu',
    recipes: 'Ürün Reçetesi',
    recipes_deleted: 'Silinecek Reçete',
    stock_movements: 'Stok Hareketi',
    ingredients_zeroed: 'Stoğu Sıfırlanacak Hammadde',
    ingredients: 'Silinecek Hammadde',
    tables_cleared: 'Boşa Çekilecek Dolu Masa',
    tables: 'Silinecek Masa',
    areas: 'Silinecek Salon/Bölge',
    customers: 'Müşteri / Cari Kaydı',
    reservations: 'Rezervasyon Kaydı',
    campaigns: 'Sadakat Kampanyası',
    audit_logs: 'Denetim (Audit) Logu',
    non_admin_staff: 'Yönetici Dışı Personel'
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl shadow-2xl text-xs font-extrabold flex items-center gap-2 ${
          toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Header + Restaurant Picker */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
              Veri, Rapor Düzenleme & Sıfırlama Merkezi
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Seçili restoranın geçmiş Z-raporlarını, adisyonlarını, kasa hareketlerini düzenleyin/silin veya menü, stok ve test verilerini sıfırlayın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={currentTenantId || ''}
            onChange={(e) => { sound.beep(); onSelectTenant(Number(e.target.value)); }}
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-black text-slate-900 dark:text-white outline-none min-w-[240px]"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (@{t.code})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              sound.beep();
              loadSummary();
              if (subTab === 'z_reports') loadZReports();
              if (subTab === 'orders') loadOrders();
              if (subTab === 'expenses') loadExpenses();
            }}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Yenile</span>
          </button>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => { sound.beep(); onNavigateTab('backups'); }}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Yedekler & Geri Yükle</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Z-Raporları</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">{counts.cash_registers ?? 0}</div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold font-mono">
            ₺{Number(financials.total_z_revenue || 0).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Adisyonlar</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">{counts.orders ?? 0}</div>
          <div className="text-[11px] text-blue-500 font-bold font-mono">
            ₺{Number(financials.total_paid_turnover || 0).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Kategori / Ürün</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">
            {counts.categories ?? 0} / {counts.products ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 font-semibold">{counts.recipes ?? 0} reçete</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Stok / Hareket</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">
            {counts.ingredients ?? 0} / {counts.stock_movements ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 font-semibold">{counts.cash_expenses ?? 0} kasa masrafı</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Salon / Masa</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">
            {counts.areas ?? 0} / {counts.tables ?? 0}
          </div>
          <div className="text-[11px] text-amber-500 font-semibold">{counts.open_orders ?? 0} açık sipariş</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Cari / Log</div>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">
            {counts.customers ?? 0} / {counts.audit_logs ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 font-semibold">{counts.reservations ?? 0} rezervasyon</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 flex-wrap bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        {[
          { id: 'z_reports', label: '1. Z-Raporları (Düzenle / Sil)', icon: Receipt },
          { id: 'orders', label: '2. Adisyon & Tarih Bazlı Silme', icon: FileText },
          { id: 'expenses', label: '3. Kasa Masraf Hareketleri', icon: Wallet },
          { id: 'reset_center', label: '4. Toplu Sıfırlama & Menü Temizliği', icon: ShieldAlert }
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { sound.beep(); setSubTab(t.id as SubTab); }}
              className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer ${
                active
                  ? (t.id === 'reset_center' ? 'bg-rose-600 text-white shadow-md' : 'bg-emerald-600 text-white shadow-md')
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: Z-REPORTS ================= */}
      {subTab === 'z_reports' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" value={zStartDate} onChange={e => setZStartDate(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold" />
              <span className="text-xs text-slate-400">–</span>
              <input type="date" value={zEndDate} onChange={e => setZEndDate(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold" />
              <select value={zStatus} onChange={e => setZStatus(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold">
                <option value="all">Tüm Durumlar</option>
                <option value="closed">Kapalı (Z Alındı)</option>
                <option value="open">Açık Vardiya</option>
              </select>
            </div>

            {selectedZIds.length > 0 && (
              <button
                type="button"
                onClick={() => handleDeleteZReports(selectedZIds)}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Seçilenleri Sil ({selectedZIds.length})</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-400 font-black">
                  <th className="py-3 px-2 w-8">
                    <input
                      type="checkbox"
                      checked={zReports.length > 0 && selectedZIds.length === zReports.length}
                      onChange={(e) => setSelectedZIds(e.target.checked ? zReports.map(r => r.id) : [])}
                    />
                  </th>
                  <th className="py-3 px-3">Z Rapor No / ID</th>
                  <th className="py-3 px-3">Durum</th>
                  <th className="py-3 px-3">Açılış / Kapanış</th>
                  <th className="py-3 px-3">Yetkili</th>
                  <th className="py-3 px-3 text-right">Nakit</th>
                  <th className="py-3 px-3 text-right">Kart</th>
                  <th className="py-3 px-3 text-right">Masraf</th>
                  <th className="py-3 px-3 text-right">Toplam Ciro</th>
                  <th className="py-3 px-3 text-center">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-semibold">
                {zReports.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">Kayıtlı Z-Raporu veya vardiya bulunamadı.</td>
                  </tr>
                ) : zReports.map((reg) => (
                  <tr key={reg.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-2">
                      <input
                        type="checkbox"
                        checked={selectedZIds.includes(reg.id)}
                        onChange={(e) => setSelectedZIds(prev => e.target.checked ? [...prev, reg.id] : prev.filter(id => id !== reg.id))}
                      />
                    </td>
                    <td className="py-3 px-3 font-mono font-black text-slate-900 dark:text-white">
                      {reg.z_report_no || `Vardiya #${reg.id}`}
                    </td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        reg.status === 'closed'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}>
                        {reg.status === 'closed' ? 'KAPALI (Z)' : 'AÇIK'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <div>Açılış: {reg.opened_at_fmt}</div>
                      {reg.closed_at_fmt && <div>Kapanış: {reg.closed_at_fmt}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <div>{reg.opened_by}</div>
                      {reg.closed_by && <div className="text-[10px] text-slate-400">Kapatan: {reg.closed_by}</div>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">₺{Number(reg.total_cash || 0).toFixed(2)}</td>
                    <td className="py-3 px-3 text-right font-mono">₺{Number(reg.total_card || 0).toFixed(2)}</td>
                    <td className="py-3 px-3 text-right font-mono text-rose-500">-₺{Number(reg.total_expenses || 0).toFixed(2)}</td>
                    <td className="py-3 px-3 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                      ₺{Number(reg.total_revenue || 0).toFixed(2)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { sound.beep(); setZAutoRecalc(true); setEditingZ({ ...reg }); }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Edit className="w-3 h-3 text-blue-500" />
                          <span>Düzenle</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteZReports([reg.id])}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-600 text-rose-500 hover:text-white cursor-pointer"
                          title="Z-Raporunu Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ORDERS & DATE-RANGE DELETE ================= */}
      {subTab === 'orders' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={e => setOrderSearch(e.target.value)}
                  placeholder="Adisyon no, garson, kasiyer..."
                  className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                />
              </div>
              <input type="date" value={orderStartDate} onChange={e => setOrderStartDate(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold" />
              <span className="text-xs text-slate-400">–</span>
              <input type="date" value={orderEndDate} onChange={e => setOrderEndDate(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold" />
              <select value={orderStatus} onChange={e => setOrderStatus(e.target.value)} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold">
                <option value="all">Tüm Durumlar</option>
                <option value="paid">Ödendi / Kapalı</option>
                <option value="open">Açık</option>
                <option value="cancelled">İptal</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedOrderIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleDeleteOrders(selectedOrderIds, false)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Seçili Adisyonları Sil ({selectedOrderIds.length})</span>
                </button>
              )}

              {(orderStartDate || orderEndDate) && (
                <div className="flex flex-wrap items-center gap-2 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-1.5">
                  <label className="flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={dateDeleteIncludeZ} onChange={e => setDateDeleteIncludeZ(e.target.checked)} />
                    <span>Z-Raporları dahil</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={dateDeleteIncludeExp} onChange={e => setDateDeleteIncludeExp(e.target.checked)} />
                    <span>Masraflar dahil</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDeleteOrders([], true)}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black cursor-pointer"
                  >
                    Bu Tarih Aralığını Sil
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-400 font-black">
                  <th className="py-3 px-2 w-8">
                    <input
                      type="checkbox"
                      checked={orders.length > 0 && selectedOrderIds.length === orders.length}
                      onChange={(e) => setSelectedOrderIds(e.target.checked ? orders.map(o => o.id) : [])}
                    />
                  </th>
                  <th className="py-3 px-3">Adisyon No</th>
                  <th className="py-3 px-3">Masa / Kanal</th>
                  <th className="py-3 px-3">Tarih</th>
                  <th className="py-3 px-3">Personel</th>
                  <th className="py-3 px-3">Ödeme</th>
                  <th className="py-3 px-3 text-right">İndirim / İkram</th>
                  <th className="py-3 px-3 text-right">Toplam</th>
                  <th className="py-3 px-3 text-center">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-semibold">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">Kriterlere uyan adisyon bulunamadı.</td>
                  </tr>
                ) : orders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-2">
                      <input
                        type="checkbox"
                        checked={selectedOrderIds.includes(ord.id)}
                        onChange={(e) => setSelectedOrderIds(prev => e.target.checked ? [...prev, ord.id] : prev.filter(id => id !== ord.id))}
                      />
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-mono font-black text-slate-900 dark:text-white">#{ord.order_no}</div>
                      <span className={`inline-block px-2 py-0.2 rounded text-[10px] font-bold ${
                        ord.status === 'paid' ? 'bg-emerald-500/15 text-emerald-500' : ord.status === 'cancelled' ? 'bg-rose-500/15 text-rose-500' : 'bg-amber-500/15 text-amber-500'
                      }`}>{ord.status}</span>
                    </td>
                    <td className="py-3 px-3">{ord.table_name} ({ord.items_count} kalem)</td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <div>{ord.created_at_fmt}</div>
                      {ord.closed_at_fmt && <div className="text-[10px]">Kap: {ord.closed_at_fmt}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <div>{ord.waiter_name}</div>
                      {ord.cashier_name && <div className="text-[10px] text-slate-400">{ord.cashier_name}</div>}
                    </td>
                    <td className="py-3 px-3 text-[11px]">{ord.payment_method || '-'}</td>
                    <td className="py-3 px-3 text-right font-mono text-amber-500">
                      ₺{Number((ord.discount_amount || 0) + (ord.treat_amount || 0)).toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                      ₺{Number(ord.grand_total || 0).toFixed(2)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { sound.beep(); setEditingOrder({ ...ord }); }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Edit className="w-3 h-3 text-blue-500" />
                          <span>Düzenle</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOrders([ord.id], false)}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-600 text-rose-500 hover:text-white cursor-pointer"
                          title="Adisyonu Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: EXPENSES ================= */}
      {subTab === 'expenses' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">Kasa Giriş / Çıkış Masraf Kayıtları</h3>
            {selectedExpIds.length > 0 && (
              <button
                type="button"
                onClick={() => handleDeleteExpenses(selectedExpIds)}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Seçilenleri Sil ({selectedExpIds.length})</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-400 font-black">
                  <th className="py-3 px-2 w-8">
                    <input
                      type="checkbox"
                      checked={expenses.length > 0 && selectedExpIds.length === expenses.length}
                      onChange={(e) => setSelectedExpIds(e.target.checked ? expenses.map(x => x.id) : [])}
                    />
                  </th>
                  <th className="py-3 px-3">Kategori</th>
                  <th className="py-3 px-3">Tür</th>
                  <th className="py-3 px-3">Açıklama</th>
                  <th className="py-3 px-3">Tarih / Personel</th>
                  <th className="py-3 px-3 text-right">Tutar</th>
                  <th className="py-3 px-3 text-center">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-semibold">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">Kasa giriş/çıkış hareketi yok.</td>
                  </tr>
                ) : expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-2">
                      <input
                        type="checkbox"
                        checked={selectedExpIds.includes(exp.id)}
                        onChange={(e) => setSelectedExpIds(prev => e.target.checked ? [...prev, exp.id] : prev.filter(id => id !== exp.id))}
                      />
                    </td>
                    <td className="py-3 px-3 font-bold">{exp.category}</td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        exp.expense_type === 'in' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                      }`}>
                        {exp.expense_type === 'in' ? 'KASA GİRİŞ (+)' : 'MASRAF / ÇIKIŞ (-)'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-slate-300">{exp.description}</td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-400">{exp.created_at_fmt} • {exp.created_by}</td>
                    <td className="py-3 px-3 text-right font-mono font-black">
                      {exp.expense_type === 'in' ? '+' : '-'}₺{Number(exp.amount || 0).toFixed(2)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { sound.beep(); setEditingExpense({ ...exp }); }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Edit className="w-3 h-3 text-blue-500" />
                          <span>Düzenle</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpenses([exp.id])}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-600 text-rose-500 hover:text-white cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 4: MODULAR RESET & MENU CLEANUP ================= */}
      {subTab === 'reset_center' && (
        <div className="space-y-5">
          {/* Quick Presets */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => applyPresetSelection('live_readiness')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer space-y-1.5 ${
                resetOpts.preset === 'live_readiness'
                  ? 'bg-emerald-600/15 border-emerald-500 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-emerald-500 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Canlıya Hazırlık Paketi
                </span>
                <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500 text-white font-black">ÖNERİLEN</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Menü, masalar ve personel korunur; test adisyonları, Z-raporları, kasa, stok hareketleri, cari ve loglar temizlenir.
              </p>
            </button>

            <button
              type="button"
              onClick={() => applyPresetSelection('reports_only')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer space-y-1.5 ${
                resetOpts.preset === 'reports_only'
                  ? 'bg-amber-500/15 border-amber-500 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-500/50'
              }`}
            >
              <div className="text-xs font-black text-amber-500 flex items-center gap-1.5">
                <Receipt className="w-4 h-4" /> Tüm Raporları Sıfırla
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tüm Z-raporları, kapalı/açık adisyonlar, ödemeler ve kasa masrafları silinir; açık masalar boşa çekilir.
              </p>
            </button>

            <button
              type="button"
              onClick={() => applyPresetSelection('products_only')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer space-y-1.5 ${
                resetOpts.preset === 'products_only'
                  ? 'bg-blue-500/15 border-blue-500 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-500/50'
              }`}
            >
              <div className="text-xs font-black text-blue-500 flex items-center gap-1.5">
                <Package className="w-4 h-4" /> Sadece Ürünleri Sıfırla
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Kategoriler korunur; tüm ürünler, varyantlar, opsiyonlar ve reçeteler silinir.
              </p>
            </button>

            <button
              type="button"
              onClick={() => applyPresetSelection('menu_full')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer space-y-1.5 ${
                resetOpts.preset === 'menu_full'
                  ? 'bg-rose-500/15 border-rose-500 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-rose-500/50'
              }`}
            >
              <div className="text-xs font-black text-rose-500 flex items-center gap-1.5">
                <Layers className="w-4 h-4" /> Ürünler + Kategorileri Sıfırla
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tüm kategoriler, ürünler, varyantlar, opsiyonlar ve reçeteler komple temizlenir.
              </p>
            </button>
          </div>

          {/* Modular Reset Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500" />
                <span>Detaylı Sıfırlama Seçenekleri</span>
              </h3>

              <div className="space-y-2.5 text-xs">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_reports_and_orders} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_reports_and_orders: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Raporları & Satış Geçmişini Sıfırla</div>
                    <div className="text-[11px] text-slate-400">Adisyonlar ({counts.orders ?? 0}), Z-raporları ({counts.cash_registers ?? 0}), Ödemeler, Kasa Masrafları ({counts.cash_expenses ?? 0})</div>
                  </div>
                </label>

                {resetOpts.reset_reports_and_orders && (
                  <div className="pl-7 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-bold text-slate-500">Opsiyonel Tarih Sınırı:</span>
                    <input type="date" value={resetOpts.start_date} onChange={e => setResetOpts(p => ({ ...p, start_date: e.target.value }))} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
                    <span>–</span>
                    <input type="date" value={resetOpts.end_date} onChange={e => setResetOpts(p => ({ ...p, end_date: e.target.value }))} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
                  </div>
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_products_only} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_products_only: e.target.checked, reset_categories_and_menu: e.target.checked ? false : p.reset_categories_and_menu }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Sadece Ürünleri Sil (Kategoriler Kalsın)</div>
                    <div className="text-[11px] text-slate-400">Tüm ürünler ({counts.products ?? 0}), varyant, opsiyon ve reçeteler silinir.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_categories_and_menu} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_categories_and_menu: e.target.checked, reset_products_only: e.target.checked ? false : p.reset_products_only }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Tüm Ürünleri + Kategorileri Sil (Menüyü Sıfırla)</div>
                    <div className="text-[11px] text-slate-400">Tüm kategoriler ({counts.categories ?? 0}) ve altındaki tüm menü sıfırlanır.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_stock_movements} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_stock_movements: e.target.checked, reset_ingredients_full: e.target.checked ? false : p.reset_ingredients_full }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Stok Hareketlerini Temizle & Miktarları 0 Yap</div>
                    <div className="text-[11px] text-slate-400">Hammadde tanımları korunur, tüm stok hareketleri ({counts.stock_movements ?? 0}) silinir.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_ingredients_full} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_ingredients_full: e.target.checked, reset_stock_movements: e.target.checked ? false : p.reset_stock_movements }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Hammaddeleri & Reçeteleri Komple Sil</div>
                    <div className="text-[11px] text-slate-400">Tüm hammaddeler ({counts.ingredients ?? 0}), depo stokları ve reçeteler silinir.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.clear_open_tables_state} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', clear_open_tables_state: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Açık Masaları Boş / Müsait Duruma Çek</div>
                    <div className="text-[11px] text-slate-400">Masa planı korunur, açık hesap/garson ataması temizlenir.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_tables_and_areas} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_tables_and_areas: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Masaları & Salon Bölgelerini Komple Sil</div>
                    <div className="text-[11px] text-slate-400">Tüm salonlar ({counts.areas ?? 0}) ve masalar ({counts.tables ?? 0}) silinir.</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_customers_and_reservations} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_customers_and_reservations: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Cari Müşteriler, Kampanyalar & Rezervasyonları Sıfırla</div>
                    <div className="text-[11px] text-slate-400">{counts.customers ?? 0} müşteri, {counts.reservations ?? 0} rezervasyon, {counts.campaigns ?? 0} kampanya</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_audit_logs} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_audit_logs: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Denetim (Audit) Loglarını Temizle</div>
                    <div className="text-[11px] text-slate-400">{counts.audit_logs ?? 0} denetim kaydı</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <input type="checkbox" checked={resetOpts.reset_staff_non_admin} onChange={e => setResetOpts(p => ({ ...p, preset: 'custom', reset_staff_non_admin: e.target.checked }))} className="mt-0.5" />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">Yönetici Hariç Test Personellerini Sil</div>
                    <div className="text-[11px] text-slate-400">{counts.non_admin_staff ?? 0} garson/kasiyer/mutfak kullanıcısı</div>
                  </div>
                </label>
              </div>
            </div>

            {/* Right Column: Selective Categories + Dry Run + Execute */}
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-amber-500" />
                    <span>Seçili Kategorileri & Ürünlerini Sil</span>
                  </h3>
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => { sound.beep(); onNavigateTab('franchise'); }}
                      className="text-[11px] font-bold text-emerald-500 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>Şablondan Menü Kopyala</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  Tüm menüyü sıfırlamak yerine yalnızca işaretlediğiniz demo/test kategorilerini içindeki ürünlerle silebilirsiniz.
                </p>

                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {categoriesList.length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">Kayıtlı kategori yok.</div>
                  ) : categoriesList.map((cat) => {
                    const checked = resetOpts.category_ids.includes(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                          checked ? 'bg-rose-500/10 border-rose-500/40' : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold">
                          <input type="checkbox" checked={checked} onChange={() => toggleCategoryID(cat.id)} />
                          <span>{cat.name}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">{cat.product_count} ürün</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Action & Auto-Backup Panel */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
                <label className="flex items-center gap-2.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetOpts.auto_backup}
                    onChange={e => setResetOpts(p => ({ ...p, auto_backup: e.target.checked }))}
                  />
                  <span>İşlem öncesi otomatik SQLite güvenlik yedeği (pre_reset) al</span>
                </label>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={previewLoading}
                    onClick={handlePreviewReset}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-black text-xs cursor-pointer disabled:opacity-50"
                  >
                    {previewLoading ? 'Hesaplanıyor...' : 'Etkilenecek Kayıtları Önizle'}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenExecuteModal}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-lg shadow-rose-600/20 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Seçilenleri Sıfırla</span>
                  </button>
                </div>

                {previewResult && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
                    <div className="font-black text-amber-500">
                      Önizleme ({previewResult.total_affected} kayıt etkilenecek):
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      {Object.entries(previewResult.affected || {}).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between bg-white/60 dark:bg-slate-900/60 px-2 py-1 rounded-lg">
                          <span>{AFFECTED_LABELS[k] || k}</span>
                          <span className="font-mono font-black">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {lastResetResult && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1 text-xs">
                    <div className="font-black text-emerald-500">✅ Sıfırlama Tamamlandı</div>
                    {lastResetResult.backup?.backup_name && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-300 font-mono">
                        Alınan Yedek: {lastResetResult.backup.backup_name}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT Z-REPORT ================= */}
      {editingZ && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Z-Raporu Düzenle ({editingZ.z_report_no || `#${editingZ.id}`})
              </h3>
              <button onClick={() => setEditingZ(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSaveZReport} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold block mb-1">Z-Rapor No</label>
                  <input type="text" value={editingZ.z_report_no || ''} onChange={e => setEditingZ({ ...editingZ, z_report_no: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Durum</label>
                  <select value={editingZ.status || 'closed'} onChange={e => setEditingZ({ ...editingZ, status: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    <option value="closed">Kapalı (Z Alındı)</option>
                    <option value="open">Açık</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">Kapatan Yetkili</label>
                  <input type="text" value={editingZ.closed_by || ''} onChange={e => setEditingZ({ ...editingZ, closed_by: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Açılış Tarihi</label>
                  <input type="datetime-local" value={editingZ.opened_at || ''} onChange={e => setEditingZ({ ...editingZ, opened_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Kapanış Tarihi</label>
                  <input type="datetime-local" value={editingZ.closed_at || ''} onChange={e => setEditingZ({ ...editingZ, closed_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Açılış Avansı (₺)</label>
                  <input type="number" step="0.01" value={editingZ.opening_float ?? 0} onChange={e => setEditingZ({ ...editingZ, opening_float: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold" />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                {[
                  ['total_cash', 'Nakit (₺)'],
                  ['total_card', 'Kredi Kartı (₺)'],
                  ['total_sodexo', 'Sodexo (₺)'],
                  ['total_multinet', 'Multinet (₺)'],
                  ['total_ticket', 'Ticket (₺)'],
                  ['total_other', 'Diğer / Cari (₺)'],
                  ['total_expenses', 'Masraflar (₺)'],
                  ['total_discounts', 'İndirimler (₺)'],
                  ['total_treats', 'İkramlar (₺)'],
                  ['total_vat_1', 'KDV %1 (₺)'],
                  ['total_vat_10', 'KDV %10 (₺)'],
                  ['total_vat_20', 'KDV %20 (₺)']
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="font-bold block mb-1 text-[11px]">{label}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingZ[key] ?? 0}
                      onChange={e => setEditingZ({ ...editingZ, [key]: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold"
                    />
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={zAutoRecalc} onChange={e => setZAutoRecalc(e.target.checked)} />
                  <span>Toplam Ciroyu ödeme kanallarından otomatik hesapla</span>
                </label>
                {!zAutoRecalc && (
                  <div className="flex items-center gap-2">
                    <span className="font-bold">Manuel Toplam Ciro:</span>
                    <input type="number" step="0.01" value={editingZ.total_revenue ?? 0} onChange={e => setEditingZ({ ...editingZ, total_revenue: e.target.value })} className="w-32 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-black" />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingZ(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer">Vazgeç</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT ORDER ================= */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Adisyon Düzenle (#{editingOrder.order_no})
              </h3>
              <button onClick={() => setEditingOrder(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSaveOrder} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">Durum</label>
                  <select value={editingOrder.status || 'paid'} onChange={e => setEditingOrder({ ...editingOrder, status: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    <option value="paid">Ödendi / Kapalı</option>
                    <option value="open">Açık</option>
                    <option value="cancelled">İptal</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">Ödeme Yöntemi</label>
                  <select value={editingOrder.payment_method || ''} onChange={e => setEditingOrder({ ...editingOrder, payment_method: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    <option value="">Değiştirme / Yok</option>
                    {PAYMENT_OPTIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">Garson</label>
                  <input type="text" value={editingOrder.waiter_name || ''} onChange={e => setEditingOrder({ ...editingOrder, waiter_name: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Kasiyer</label>
                  <input type="text" value={editingOrder.cashier_name || ''} onChange={e => setEditingOrder({ ...editingOrder, cashier_name: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Ara Toplam (₺)</label>
                  <input type="number" step="0.01" value={editingOrder.subtotal ?? 0} onChange={e => setEditingOrder({ ...editingOrder, subtotal: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Genel Toplam (₺)</label>
                  <input type="number" step="0.01" value={editingOrder.grand_total ?? 0} onChange={e => setEditingOrder({ ...editingOrder, grand_total: e.target.value, paid_total: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-black" />
                </div>
                <div>
                  <label className="font-bold block mb-1">İndirim Tutarı (₺)</label>
                  <input type="number" step="0.01" value={editingOrder.discount_amount ?? 0} onChange={e => setEditingOrder({ ...editingOrder, discount_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">İkram Tutarı (₺)</label>
                  <input type="number" step="0.01" value={editingOrder.treat_amount ?? 0} onChange={e => setEditingOrder({ ...editingOrder, treat_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Oluşturma Tarihi</label>
                  <input type="datetime-local" value={editingOrder.created_at || ''} onChange={e => setEditingOrder({ ...editingOrder, created_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Kapanış Tarihi</label>
                  <input type="datetime-local" value={editingOrder.closed_at || ''} onChange={e => setEditingOrder({ ...editingOrder, closed_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingOrder(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer">Vazgeç</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT EXPENSE ================= */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">Kasa Hareketi Düzenle</h3>
              <button onClick={() => setEditingExpense(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
              <div>
                <label className="font-bold block mb-1">İşlem Türü</label>
                <select value={editingExpense.expense_type || 'out'} onChange={e => setEditingExpense({ ...editingExpense, expense_type: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                  <option value="out">Kasadan Çıkış / Masraf (-)</option>
                  <option value="in">Kasaya Giriş / Takviye (+)</option>
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Kategori</label>
                <input type="text" value={editingExpense.category || ''} onChange={e => setEditingExpense({ ...editingExpense, category: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold" />
              </div>
              <div>
                <label className="font-bold block mb-1">Tutar (₺)</label>
                <input type="number" step="0.01" value={editingExpense.amount ?? 0} onChange={e => setEditingExpense({ ...editingExpense, amount: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono font-black" />
              </div>
              <div>
                <label className="font-bold block mb-1">Açıklama</label>
                <input type="text" value={editingExpense.description || ''} onChange={e => setEditingExpense({ ...editingExpense, description: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold" />
              </div>
              <div>
                <label className="font-bold block mb-1">Tarih</label>
                <input type="datetime-local" value={editingExpense.created_at || ''} onChange={e => setEditingExpense({ ...editingExpense, created_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingExpense(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer">Vazgeç</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: DOUBLE CONFIRM EXECUTE RESET ================= */}
      {executeModalOpen && selectedTenant && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-500/40 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-rose-500 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" />
                <span>Kesin Sıfırlama Onayı</span>
              </h3>
              <button onClick={() => setExecuteModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {previewResult && (
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-1.5 text-xs">
                <div className="font-black text-rose-500">
                  {selectedTenant.name} (@{selectedTenant.code}) — {previewResult.total_affected} kayıt etkilenecek:
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  {Object.entries(previewResult.affected || {}).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span>{AFFECTED_LABELS[k] || k}:</span>
                      <span className="font-mono font-black">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleExecuteReset} className="space-y-3 text-xs">
              <p className="text-slate-500 dark:text-slate-300 leading-relaxed">
                Onaylamak için aşağıdaki alana restoran kodunu (<strong className="font-mono text-rose-500">{selectedTenant.code}</strong>) yazın:
              </p>
              <input
                type="text"
                required
                value={confirmCodeInput}
                onChange={e => setConfirmCodeInput(e.target.value)}
                placeholder={selectedTenant.code}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-rose-500/40 font-mono font-black text-center outline-none"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setExecuteModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer">Vazgeç</button>
                <button
                  type="submit"
                  disabled={executing || confirmCodeInput.trim().toLowerCase() !== String(selectedTenant.code || '').toLowerCase()}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-black cursor-pointer"
                >
                  {executing ? 'Sıfırlanıyor...' : 'Onayla ve Sıfırla'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel="Evet, Sil"
        cancelLabel="Vazgeç"
        variant="danger"
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
