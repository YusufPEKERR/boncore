import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Grid, FileText, ChefHat, Wallet, Menu, Shield, Loader2, AlertTriangle } from 'lucide-react';
import { Header } from './components/layout/Header';
import { AdisyoSidebar } from './components/layout/AdisyoSidebar';
import { TabErrorBoundary } from './components/common/TabErrorBoundary';

// Lazy-Loaded Heavy Views & Modals (Code-Splitting for Sub-Second Loading)
const FloorView = lazy(() => import('./components/tables/FloorView').then(m => ({ default: m.FloorView })));
const PosTerminal = lazy(() => import('./components/pos/PosTerminal').then(m => ({ default: m.PosTerminal })));
const AdisyoLogin = lazy(() => import('./components/auth/AdisyoLogin').then(m => ({ default: m.AdisyoLogin })));
const AdisyoDashboard = lazy(() => import('./components/dashboard/AdisyoDashboard').then(m => ({ default: m.AdisyoDashboard })));
const AdisyoSettings = lazy(() => import('./components/settings/AdisyoSettings').then(m => ({ default: m.AdisyoSettings })));
const AdisyoProfile = lazy(() => import('./components/profile/AdisyoProfile').then(m => ({ default: m.AdisyoProfile })));
const PinModal = lazy(() => import('./components/layout/PinModal').then(m => ({ default: m.PinModal })));
const KdsScreen = lazy(() => import('./components/kds/KdsScreen').then(m => ({ default: m.KdsScreen })));
const KitchenGroupsDefinitions = lazy(() => import('./components/kds/KitchenGroupsDefinitions').then(m => ({ default: m.KitchenGroupsDefinitions })));
const CashierManagement = lazy(() => import('./components/cashier/CashierManagement').then(m => ({ default: m.CashierManagement })));
const CheckoutModal = lazy(() => import('./components/cashier/CheckoutModal').then(m => ({ default: m.CheckoutModal })));
const DeliveryHub = lazy(() => import('./components/delivery/DeliveryHub').then(m => ({ default: m.DeliveryHub })));
const InventoryManagement = lazy(() => import('./components/inventory/InventoryManagement').then(m => ({ default: m.InventoryManagement })));
const QrMenuSimulator = lazy(() => import('./components/qr/QrMenuSimulator').then(m => ({ default: m.QrMenuSimulator })));
const FiscalModal = lazy(() => import('./components/fiscal/FiscalModal').then(m => ({ default: m.FiscalModal })));
const AuditLogViewer = lazy(() => import('./components/audit/AuditLogViewer').then(m => ({ default: m.AuditLogViewer })));
const BuzzerListModal = lazy(() => import('./components/tables/TableActionModals').then(m => ({ default: m.BuzzerListModal })));
const BroadcastAnnouncementModal = lazy(() => import('./components/notifications/BroadcastAnnouncementModal').then(m => ({ default: m.BroadcastAnnouncementModal })));
import type { ActiveAnnouncement } from './components/notifications/BroadcastAnnouncementModal';
const KitchenAlertsModal = lazy(() => import('./components/tables/KitchenAlertsModal').then(m => ({ default: m.KitchenAlertsModal })));
import type { KitchenReadyAlertItem } from './components/tables/KitchenAlertsModal';

// New Video 3 Screen Components (Lazy Loaded)
const ProductDefinitions = lazy(() => import('./components/products/ProductDefinitions').then(m => ({ default: m.ProductDefinitions })));
const TableAreaDefinitions = lazy(() => import('./components/tables/TableAreaDefinitions').then(m => ({ default: m.TableAreaDefinitions })));
const RightsManagement = lazy(() => import('./components/permissions/RightsManagement').then(m => ({ default: m.RightsManagement })));
const UsersManagement = lazy(() => import('./components/users/UsersManagement').then(m => ({ default: m.UsersManagement })));
const RestaurantStatistics = lazy(() => import('./components/reports/RestaurantStatistics').then(m => ({ default: m.RestaurantStatistics })));
const ClosedBillsReport = lazy(() => import('./components/reports/ClosedBillsReport').then(m => ({ default: m.ClosedBillsReport })));
const ProductSalesReport = lazy(() => import('./components/reports/ProductSalesReport').then(m => ({ default: m.ProductSalesReport })));
const DayEndReport = lazy(() => import('./components/reports/DayEndReport').then(m => ({ default: m.DayEndReport })));
const MenuIntegrationOperations = lazy(() => import('./components/integrations/MenuIntegrationOperations').then(m => ({ default: m.MenuIntegrationOperations })));
const CustomersLoyaltyView = lazy(() => import('./components/modules/CustomersLoyaltyView').then(m => ({ default: m.CustomersLoyaltyView })));
const ReservationsView = lazy(() => import('./components/modules/ReservationsView').then(m => ({ default: m.ReservationsView })));
const CostProfitWizardView = lazy(() => import('./components/modules/CostProfitWizardView').then(m => ({ default: m.CostProfitWizardView })));
const LandingPage = lazy(() => import('./components/landing/LandingPage').then(m => ({ default: m.LandingPage })));
const MasterAdminLayout = lazy(() => import('./components/master_admin/MasterAdminLayout').then(m => ({ default: m.MasterAdminLayout })));
const MasterLoginView = lazy(() => import('./components/master_admin/MasterLoginView').then(m => ({ default: m.MasterLoginView })));

// Ultra-Lightweight Suspense Fallback
const TabLoadingFallback: React.FC = () => (
  <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center p-8 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 select-none">
    <div className="flex items-center gap-3 bg-white dark:bg-slate-900 px-5 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md">
      <Loader2 className="w-5 h-5 text-emerald-600 animate-spin" />
      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Yükleniyor...</span>
    </div>
  </div>
);

import { Area, Category, Table, StaffUser } from './types';
import { api } from './services/api';
import { sound } from './services/sound';
import { useWebSocket } from './services/websocket';
import { useTheme } from './context/ThemeContext';
import { syncOfflineQueue } from './services/offlineDb';
import { useRolePermissions, broadcastPermissionsUpdate, mergeWithInitialPermissions } from './services/permissions';
import { fetchLiveTenantFeatures, saveLocalFeatures, normalizeFeaturesPayload, isTabLicensed } from './services/licensedFeatures';
import { hydrateAllFeatureStores } from './services/competitorFeatures';
import { sendNativeNotification, requestNotificationPermission } from './services/nativeNotifications';
import { parseQrRouteFromUrl, QrRouteMatch } from './utils/qrCodeGenerator';

export function getQrCustomerRoute(): QrRouteMatch | null {
  if (typeof window === 'undefined') return null;
  return parseQrRouteFromUrl(window.location.search, window.location.pathname, window.location.hash);
}

export const App: React.FC = () => {
  // Global Theme Hook (Dark / Light)
  const { theme, toggleTheme } = useTheme();
  const [qrCustomerRoute, setQrCustomerRoute] = useState<QrRouteMatch | null>(() => getQrCustomerRoute());
  const qrCustomerTableId = qrCustomerRoute?.tableId ?? null;

  const VALID_TABS = [
    'dashboard', 'tables', 'pos', 'kds', 'kitchen_groups', 'product_definition', 'table_definition',
    'integration_menu', 'users', 'rights', 'restaurant_statistics', 'closed_bills_report', 'product_sales_report', 'day_end_report',
    'settings', 'profile', 'cashier', 'delivery', 'inventory', 'qr', 'audit',
    'customers', 'reservations', 'cost_profit'
  ];

  // Helper to get initial tab from URL hash or localStorage
  const getInitialTab = (): string => {
    const hash = window.location.hash.replace('#', '').trim();
    if (hash && VALID_TABS.includes(hash)) {
      return hash;
    }
    const saved = localStorage.getItem('boncore_active_tab');
    if (saved && VALID_TABS.includes(saved)) {
      return saved;
    }
    return 'tables';
  };

  // Authentication State (Require valid token or explicit login)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    const token = localStorage.getItem('boncore_token');
    const cached = localStorage.getItem('boncore_auth');
    return Boolean(token && cached === 'true');
  });

  // View Mode: 'landing', 'login', 'app', 'master_login', 'master_admin'
  type ViewMode = 'landing' | 'login' | 'app' | 'master_login' | 'master_admin';

  const [isMasterAuth, setIsMasterAuth] = useState<boolean>(() => {
    return Boolean(localStorage.getItem('boncore_master_token'));
  });

  const getInitialViewMode = (): ViewMode => {
    if (getQrCustomerRoute() !== null) {
      return 'landing';
    }
    const hash = window.location.hash.replace('#', '').trim();
    if (hash === 'master_admin' || hash === 'master' || hash === 'admin' || hash === 'masteradmin' || hash === 'superadmin') {
      const masterToken = localStorage.getItem('boncore_master_token');
      return masterToken ? 'master_admin' : 'master_login';
    }
    if (hash === 'master_login') return 'master_login';
    if (hash === 'login') return 'login';
    if (hash === 'landing') return 'landing';

    const token = localStorage.getItem('boncore_token');
    const cached = localStorage.getItem('boncore_auth');
    const rememberDevice = localStorage.getItem('boncore_remember_device') === 'true';
    const isStandalone = typeof window !== 'undefined' && (
      (window.navigator as any).standalone === true || 
      window.matchMedia('(display-mode: standalone)').matches
    );

    if (VALID_TABS.includes(hash)) {
      if (token && cached === 'true') {
        return 'app';
      }
      return 'login';
    }

    // Kullanıcı giriş yaptıysa ve cihazı hatırla seçildiyse VEYA ana ekrandan PWA olarak açıldıysa:
    // Standart olarak doğrudan Masalar / POS sipariş ekranı ('app', 'tables') açılsın!
    if (token && cached === 'true' && (rememberDevice || isStandalone)) {
      if (!hash) {
        window.location.hash = 'tables';
      }
      return 'app';
    }

    // Ana ekrana eklenmiş (PWA) ama henüz giriş yapılmamışsa doğrudan Login ekranı açılsın
    if (isStandalone) {
      return 'login';
    }

    // Web sitesine normal tarayıcıdan ilk girildiğinde pazarlama anasayfası karşılar
    return 'landing';
  };

  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(() => {
    const token = localStorage.getItem('boncore_token');
    const authFlag = localStorage.getItem('boncore_auth');
    if (!token || authFlag !== 'true') {
      return null;
    }
    const cached = localStorage.getItem('boncore_user');
    if (cached) {
      try { return JSON.parse(cached); } catch {}
    }
    return null;
  });
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [restaurantTitle, setRestaurantTitle] = useState<string>(() => {
    return localStorage.getItem('boncore_active_restaurant_name') || 'BONCORE RESTORAN';
  });

  const { canTab, hasPerm } = useRolePermissions(currentUser);

  // Verify token on startup if authenticated
  useEffect(() => {
    const token = localStorage.getItem('boncore_token');
    if (!token) {
      setIsAuthenticated(false);
      setCurrentUser(null);
      try {
        localStorage.removeItem('boncore_user');
        localStorage.removeItem('boncore_auth');
      } catch {}
      return;
    }
    api.getMe()
      .then((user) => {
        if (user) {
          setCurrentUser(user);
          setIsAuthenticated(true);
          localStorage.setItem('boncore_user', JSON.stringify(user));
        }
      })
      .catch(() => {
        // Token expired or invalid
        localStorage.removeItem('boncore_token');
        localStorage.removeItem('boncore_auth');
        localStorage.removeItem('boncore_user');
        setIsAuthenticated(false);
        setCurrentUser(null);
      });
  }, []);

  // Navigation (persistent across F5 reload via hash and localStorage)
  const [activeTab, setActiveTab] = useState<string>(getInitialTab);
  const [floorSection, setFloorSection] = useState<'tables' | 'orders'>(() => {
    return (localStorage.getItem('boncore_floor_section') as 'tables' | 'orders') || 'tables';
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  // Sync activeTab to localStorage and URL hash (only when in POS app mode)
  useEffect(() => {
    localStorage.setItem('boncore_active_tab', activeTab);
    if (viewMode === 'app') {
      const currentHash = window.location.hash.replace('#', '');
      if (currentHash !== activeTab) {
        window.history.replaceState(null, '', '#' + activeTab);
      }
    }
  }, [activeTab, viewMode]);

  // Listen to browser back/forward or hash changes
  useEffect(() => {
    const handleHashChange = () => {
      setQrCustomerRoute(getQrCustomerRoute());
      const hash = window.location.hash.replace('#', '').trim();
      if (hash === 'master_admin' || hash === 'master' || hash === 'admin' || hash === 'masteradmin' || hash === 'superadmin') {
        const masterToken = localStorage.getItem('boncore_master_token');
        if (masterToken) {
          setIsMasterAuth(true);
          setViewMode('master_admin');
        } else {
          setIsMasterAuth(false);
          setViewMode('master_login');
        }
      } else if (hash === 'master_login') {
        setViewMode('master_login');
      } else if (hash === 'landing') {
        setViewMode('landing');
      } else if (hash === '') {
        const token = localStorage.getItem('boncore_token');
        const authFlag = localStorage.getItem('boncore_auth');
        const rememberDevice = localStorage.getItem('boncore_remember_device') === 'true';
        const isStandalone = typeof window !== 'undefined' && (
          (window.navigator as any).standalone === true || 
          window.matchMedia('(display-mode: standalone)').matches
        );
        const isAuthed = (token && authFlag === 'true') || isAuthenticated;
        if (isAuthed && (rememberDevice || isStandalone)) {
          setIsAuthenticated(true);
          setViewMode('app');
          setActiveTab('tables');
          window.location.hash = 'tables';
        } else if (isStandalone) {
          setViewMode('login');
        } else {
          setViewMode('landing');
        }
      } else if (hash === 'login') {
        setViewMode('login');
      } else if (VALID_TABS.includes(hash)) {
        const token = localStorage.getItem('boncore_token');
        const authFlag = localStorage.getItem('boncore_auth');
        const isAuthed = (token && authFlag === 'true') || isAuthenticated;
        if (isAuthed) {
          setIsAuthenticated(true);
          setViewMode('app');
          if (hash !== activeTab) {
            setActiveTab(hash);
          }
        } else {
          setViewMode('login');
        }
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, [activeTab, isAuthenticated]);

  // App Master Data
  const [areas, setAreas] = useState<Area[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [loadingAreas, setLoadingAreas] = useState<boolean>(true);
  const [selectedTable, setSelectedTable] = useState<Table | null>(() => {
    try {
      const cached = localStorage.getItem('boncore_selected_table');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [activeCheckoutOrderId, setActiveCheckoutOrderId] = useState<number | null>(null);
  const [activeFiscalOrderId, setActiveFiscalOrderId] = useState<number | null>(null);

  // Buzzer Modal
  const [isBuzzerListOpen, setIsBuzzerListOpen] = useState<boolean>(false);

  // Kitchen Ready Alerts
  const [kitchenAlerts, setKitchenAlerts] = useState<KitchenReadyAlertItem[]>([]);
  const [isKitchenAlertsOpen, setIsKitchenAlertsOpen] = useState<boolean>(false);

  // Out-of-stock Negative Stock Approval Alerts (for Waiter & Cashier)
  const [stockApprovalAlerts, setStockApprovalAlerts] = useState<any[]>([]);
  const [approvingStockItemId, setApprovingStockItemId] = useState<number | null>(null);
  const [rejectingStockItemId, setRejectingStockItemId] = useState<number | null>(null);
  const wsAreasDebounceRef = useRef<number | null>(null);
  const wsCategoriesDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (wsAreasDebounceRef.current !== null) {
        window.clearTimeout(wsAreasDebounceRef.current);
      }
      if (wsCategoriesDebounceRef.current !== null) {
        window.clearTimeout(wsCategoriesDebounceRef.current);
      }
    };
  }, []);

  // Live Toast Notifications
  const [toasts, setToasts] = useState<{ id: number; message: string; type?: string }[]>([]);

  // Master Broadcast Announcements
  const [activeAnnouncement, setActiveAnnouncement] = useState<ActiveAnnouncement | null>(null);

  const addToast = (message: string, type = 'info', durationMs = 3500) => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, durationMs);
  };

  // Listen to system-wide custom toast events from API interceptor and services
  useEffect(() => {
    const handleCustomToast = (e: Event) => {
      const ce = e as CustomEvent<{ message: string; type?: string }>;
      if (ce.detail?.message) {
        addToast(ce.detail.message, ce.detail.type || 'info');
      }
    };
    window.addEventListener('boncore_toast', handleCustomToast);
    return () => window.removeEventListener('boncore_toast', handleCustomToast);
  }, []);

  // Redirect cleanly to login if JWT expires / backend returns 401
  useEffect(() => {
    const handleAuthExpired = () => {
      try {
        localStorage.removeItem('boncore_token');
        localStorage.removeItem('boncore_auth');
        localStorage.removeItem('boncore_user');
      } catch {}
      setIsAuthenticated(false);
      setCurrentUser(null);
      setViewMode((prev) => (prev === 'landing' || prev === 'master_login' || prev === 'master_admin' ? prev : 'login'));
      if (typeof window !== 'undefined' && window.location.hash !== '#landing') {
        window.location.hash = 'login';
      }
      addToast('Oturum süreniz doldu. Lütfen tekrar giriş yapın.', 'warning');
    };
    window.addEventListener('boncore_auth_expired', handleAuthExpired);
    return () => window.removeEventListener('boncore_auth_expired', handleAuthExpired);
  }, []);

  // Auto-sync offline transactions when network is online or on application start
  useEffect(() => {
    const runOfflineSync = async () => {
      try {
        const { syncedOrders, syncedPayments } = await syncOfflineQueue();
        if (syncedOrders > 0 || syncedPayments > 0) {
          addToast(`🔄 Çevrimdışı kuyruktan ${syncedOrders} sipariş ve ${syncedPayments} tahsilat sunucuya aktarıldı.`, 'success');
          sound.cashDrawer();
          loadAreas();
        }
      } catch (e) {
        console.warn('Sync failed', e);
      }
    };

    runOfflineSync();
    window.addEventListener('online', runOfflineSync);
    return () => window.removeEventListener('online', runOfflineSync);
  }, []);

  const loadCategories = async () => {
    try {
      const catsData = await api.getCategories();
      if (catsData && Array.isArray(catsData)) {
        setCategories(catsData);
      }
    } catch (e) {
      console.warn('Failed to refresh categories', e);
    }
  };

  const scheduleLoadAreas = () => {
    if (wsAreasDebounceRef.current !== null) {
      window.clearTimeout(wsAreasDebounceRef.current);
    }
    wsAreasDebounceRef.current = window.setTimeout(() => {
      wsAreasDebounceRef.current = null;
      loadAreas();
    }, 350);
  };

  const scheduleLoadCategories = () => {
    if (wsCategoriesDebounceRef.current !== null) {
      window.clearTimeout(wsCategoriesDebounceRef.current);
    }
    wsCategoriesDebounceRef.current = window.setTimeout(() => {
      wsCategoriesDebounceRef.current = null;
      loadCategories();
    }, 350);
  };

  // Auto-request native web notification permissions when authenticated
  useEffect(() => {
    if (isAuthenticated) {
      requestNotificationPermission().catch(() => {});
    }
  }, [isAuthenticated]);

  // Real-time WebSocket connection
  const { isConnected } = useWebSocket('all', (type, data) => {
    if (type === 'WAITER_CALL_ALERT') {
      addToast(`🔔 ${data.table_name}: ${data.reason}!`, 'warning');
      sendNativeNotification({
        title: `🔔 Garson Çağrısı: ${data.table_name || 'Masa'}`,
        body: `${data.reason || 'Masadan servis veya hesap çağrısı geldi!'}`,
        tag: `waiter-call-${data.table_id || Date.now()}`,
        requireInteraction: true
      });
      scheduleLoadAreas();
    } else if (type === 'KITCHEN_ORDER_READY_ALERT') {
      sound.kitchenBell();
      try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate([100, 50, 100]);
        }
      } catch {}

      const newAlert: KitchenReadyAlertItem = {
        id: `${data.order_id || Date.now()}-${Date.now()}-${Math.random()}`,
        order_id: data.order_id || 0,
        order_no: data.order_no,
        table_id: data.table_id,
        table_name: data.table_name || 'Masa',
        waiter_name: data.waiter_name,
        items_summary: data.items_summary || data.product_name || 'Sipariş hazır',
        message: data.message || `Masa ${data.table_name}: Sipariş servise hazır!`,
        ready_at: data.ready_at || new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };

      setKitchenAlerts(prev => [newAlert, ...prev.filter(a => a.id !== newAlert.id).slice(0, 19)]);
      
      // Native Cihaz / Web Push Bildirimi (Uygulama içi yeşil toast yerine doğrudan sistem bildirimi)
      sendNativeNotification({
        title: `🍽️ Mutfak Siparişi Hazır! (${data.table_name || 'Masa'})`,
        body: data.message || `${data.table_name || 'Masa'} siparişi servise hazır! ${data.items_summary ? `(${data.items_summary})` : ''}`,
        tag: `kitchen-ready-${data.order_id || Date.now()}`
      });
      scheduleLoadAreas();
    } else if (type === 'ONLINE_ORDER_INCOMING') {
      addToast(`🛵 ${(data.platform || 'ONLINE').toUpperCase()}: Yeni Sipariş (₺${data.total})`, 'info');
      sendNativeNotification({
        title: `🛵 ${(data.platform || 'ONLINE').toUpperCase()} - Yeni Paket Sipariş!`,
        body: `Tutar: ₺${data.total || 0} - Hazırlanmak üzere mutfağa iletildi.`,
        tag: `online-order-${data.order_id || Date.now()}`
      });
      scheduleLoadAreas();
    } else if (type === 'OUT_OF_STOCK_ORDER_ALERT') {
      sound.warning();
      const itemsSummary = Array.isArray(data?.items)
        ? data.items.map((it: any) => `${it.product_name} (${it.quantity}x)`).join(', ')
        : data?.product_name || 'Ürün';
      const alertText =
        data?.message ||
        `⚠️ ${data?.table_name || 'Masa'} ${itemsSummary} istedi ama stok yok! Devam edilsin mi?`;
      addToast(alertText, 'warning');
      sendNativeNotification({
        title: `⚠️ Stok Yok Onayı: ${data?.table_name || 'Masa'}`,
        body: alertText,
        tag: `stock-alert-${data?.order_id || Date.now()}`,
        requireInteraction: true,
      });
      loadStockApprovals();
      scheduleLoadAreas();
    } else if (type === 'STOCK_APPROVAL_RESOLVED') {
      loadStockApprovals();
      scheduleLoadAreas();
      scheduleLoadCategories();
    } else if (type === 'MENU_UPDATED') {
      scheduleLoadCategories();
    } else if (type === 'SETTINGS_UPDATED') {
      if (data && data.restaurant_name) {
        setRestaurantTitle(String(data.restaurant_name));
      }
      if (data && Array.isArray(data.role_permissions)) {
        broadcastPermissionsUpdate(mergeWithInitialPermissions(data.role_permissions));
      }
    } else if (type === 'PERMISSIONS_UPDATED') {
      if (data && Array.isArray(data.role_permissions)) {
        broadcastPermissionsUpdate(mergeWithInitialPermissions(data.role_permissions));
      }
    } else if (type === 'ORDER_PAID') {
      if (data && data.order_id) {
        setKitchenAlerts(prev => prev.filter(a => a.order_id !== data.order_id));
      }
      const isTableBillClosed = Boolean(
        data &&
        data.table_id &&
        data.is_fully_paid &&
        data.close_table !== false &&
        data.status === 'paid'
      );
      if (isTableBillClosed && hasPerm('notify_table_bill_closed', false)) {
        const matchedArea = areas.find(a => (a.tables || []).some(t => t.id === data.table_id));
        const matchedTable = matchedArea?.tables?.find(t => t.id === data.table_id);
        const rawTableName = String(data.table_name || matchedTable?.name || `Masa #${data.table_id}`).trim();
        const rawAreaName = String(data.area_name || matchedArea?.name || '').trim();
        const tableLabel =
          rawAreaName && !rawTableName.toLowerCase().includes(rawAreaName.toLowerCase())
            ? `${rawAreaName} - ${rawTableName}`
            : rawTableName;
        const totalAmt = Number(data.grand_total ?? data.paid_total ?? 0);
        const amountText = totalAmt > 0 ? ` (₺${totalAmt.toFixed(2)})` : '';
        const cashierText = data.cashier_name ? ` • ${data.cashier_name}` : '';

        sound.cashDrawer();
        addToast(`✅ ${tableLabel} hesabı kapatıldı${amountText}${cashierText}`, 'success', 5000);
        sendNativeNotification({
          title: `✅ Hesap Kapatıldı: ${tableLabel}`,
          body: `${tableLabel} masasının hesabı kapatıldı.${totalAmt > 0 ? ` Tutar: ₺${totalAmt.toFixed(2)}` : ''}${data.cashier_name ? ` • Kasiyer: ${data.cashier_name}` : ''}`,
          tag: `table-bill-closed-${data.order_id || data.table_id}-${Date.now()}`
        });
      }
      scheduleLoadAreas();
      scheduleLoadCategories();
    } else if (type === 'ORDER_CREATED' || type === 'ORDER_UPDATED' || type === 'AREAS_UPDATED' || type === 'TABLE_MOVED' || type === 'TABLE_MERGED' || type === 'TABLE_STATUS_CHANGED') {
      if (data && data.table_id) {
        setKitchenAlerts(prev => prev.filter(a => a.table_id !== data.table_id));
      }
      scheduleLoadAreas();
      scheduleLoadCategories();
    } else if (type === 'ANNOUNCEMENT_BROADCAST') {
      if (data) {
        sound.kitchenBell();
        setActiveAnnouncement({
          id: data.id,
          title: data.title,
          content: data.content,
          banner_type: data.banner_type || 'info',
          show_as_popup: data.show_as_popup !== false,
          dismissible: data.dismissible !== false,
          created_at: data.created_at
        });
        addToast(`📢 ${data.title}`, data.banner_type === 'urgent' ? 'error' : data.banner_type === 'warning' ? 'warning' : 'info');
        
        // Native Cihaz / Web Bildirimi
        sendNativeNotification({
          title: `📢 ${data.title}`,
          body: data.content || 'SaaS Yönetiminden yeni duyuru yayınlandı.',
          tag: `announcement-${data.id}`,
          requireInteraction: data.banner_type === 'urgent'
        });
      }
    } else if (type === 'SUPPORT_TICKET_REPLIED') {
      sound.kitchenBell();
      const replyBody = `${data.sender_name || 'Destek Ekibi'}: "${data.message}"`;
      addToast(`🎫 Destek Talebiniz Yanıtlandı (#${data.ticket_number}): ${replyBody}`, 'info');
      sendNativeNotification({
        title: `🎫 Destek Talebi Yanıtlandı (#${data.ticket_number})`,
        body: replyBody,
        tag: `ticket-reply-${data.ticket_number || Date.now()}`
      });
    } else if (type === 'SUPPORT_TICKET_STATUS_CHANGED') {
      sound.kitchenBell();
      const statusText = data.status === 'resolved' ? 'Çözüldü' : data.status === 'in_review' ? 'İnceleniyor' : data.status === 'closed' ? 'Kapatıldı' : data.status;
      addToast(`🎫 Destek Talebi Güncellendi (#${data.ticket_number}): Durum: ${statusText}`, 'success');
      sendNativeNotification({
        title: `🎫 Destek Talebi Güncellendi (#${data.ticket_number})`,
        body: `Talep durumu "${statusText}" olarak güncellendi.`,
        tag: `ticket-status-${data.ticket_number || Date.now()}`
      });
    } else if (type === 'FEATURES_UPDATED') {
      if (data) {
        const updated = normalizeFeaturesPayload(data);
        saveLocalFeatures(updated);
        addToast('🔔 Restoran modül lisanslarınız güncellendi.', 'info');
        sendNativeNotification({
          title: '🔔 Modül Lisansları Güncellendi',
          body: 'Restoranınızın aktif modülleri ve lisansları güncellendi.',
          tag: 'features-updated'
        });
      }
    } else if (type === 'ANNOUNCEMENT_DEACTIVATED') {
      if (data && data.id) {
        setActiveAnnouncement(prev => (prev && prev.id === data.id ? null : prev));
      }
    }
  }, isAuthenticated && viewMode === 'app');

  const loadActiveAnnouncements = async () => {
    try {
      const res = await fetch(`/api/announcements/active?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setActiveAnnouncement(data[0]);
        }
      }
    } catch (e) {
      console.warn('Failed to load active announcements', e);
    }
  };

  const handleDismissAnnouncement = async (id: number) => {
    try {
      await fetch(`/api/announcements/${id}/dismiss`, { method: 'POST' }).catch(() => null);
    } catch {}
    setActiveAnnouncement(null);
  };

  const loadStaffUsers = async () => {
    try {
      const data = await api.getStaffList();
      if (data && data.length > 0) {
        setStaffUsers(data);
      }
    } catch (e) {
      console.warn('Failed to load staff list in App', e);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    loadInitialData();
    loadStaffUsers();
    loadActiveAnnouncements();
    fetchLiveTenantFeatures();
    hydrateAllFeatureStores().catch(() => {});
  }, [isAuthenticated]);

  const loadInitialData = async () => {
    setLoadingAreas(true);
    try {
      const areasData = await api.getAreas();
      if (Array.isArray(areasData)) {
        setAreas(areasData);
      }
    } catch (e) {
      console.warn('Initial areas load error, retrying in 1.5s...', e);
      setTimeout(async () => {
        try {
          const retryAreas = await api.getAreas();
          if (retryAreas && Array.isArray(retryAreas)) {
            setAreas(retryAreas);
          }
        } catch (err) {
          console.warn('Retry areas failed:', err);
        } finally {
          setLoadingAreas(false);
        }
      }, 1500);
    } finally {
      setLoadingAreas(false);
    }

    await loadCategories();
    await loadStockApprovals();

    try {
      const settingsData = await api.getSettings();
      if (settingsData && settingsData.restaurant_name) {
        setRestaurantTitle(String(settingsData.restaurant_name));
      }
    } catch (e) {
      // Ignore settings load error on startup
    }
  };

  const loadStockApprovals = async () => {
    try {
      const approvals = await api.getStockApprovals();
      setStockApprovalAlerts(Array.isArray(approvals) ? approvals : []);
    } catch {
      // Ignore polling error
    }
  };

  const handleApproveStockFromAlert = async (alertItem: any) => {
    if (!alertItem?.item_id) return;
    sound.beep();
    setApprovingStockItemId(alertItem.item_id);
    try {
      await api.approveOutOfStockItem(alertItem.item_id, currentUser?.name || 'Garson');
      sound.kitchenBell();
      setStockApprovalAlerts(prev => prev.filter(a => a.item_id !== alertItem.item_id));
      addToast(`✅ ${alertItem.product_name} için eksi stok onaylandı, sipariş mutfağa iletildi!`, 'success');
      await Promise.all([loadStockApprovals(), loadAreas(), loadCategories()]);
    } catch (err: any) {
      sound.warning();
      addToast(err?.message || 'Stok onaylanamadı.', 'error');
    } finally {
      setApprovingStockItemId(null);
    }
  };

  const handleRejectStockFromAlert = async (alertItem: any) => {
    if (!alertItem?.item_id) return;
    sound.beep();
    setRejectingStockItemId(alertItem.item_id);
    try {
      await api.voidItem(
        alertItem.item_id,
        'OUT_OF_STOCK',
        'Stok yetersizliği nedeniyle iptal edildi',
        currentUser?.name || 'Garson'
      );
      setStockApprovalAlerts(prev => prev.filter(a => a.item_id !== alertItem.item_id));
      addToast(`❌ ${alertItem.product_name} stok yetersizliği nedeniyle iptal edildi.`, 'info');
      await Promise.all([loadStockApprovals(), loadAreas(), loadCategories()]);
    } catch (err: any) {
      sound.warning();
      addToast(err?.message || 'Sipariş kalemi iptal edilemedi.', 'error');
    } finally {
      setRejectingStockItemId(null);
    }
  };

  const loadAreas = async () => {
    setLoadingAreas(true);
    try {
      const areasData = await api.getAreas();
      if (areasData && Array.isArray(areasData)) {
        setAreas(areasData);
      }
      await loadStockApprovals();
    } catch (e) {
      console.warn('Failed to refresh areas', e);
    } finally {
      setLoadingAreas(false);
    }
  };

  const handleSelectTable = (table: Table) => {
    setSelectedTable(table);
    try {
      localStorage.setItem('boncore_selected_table', JSON.stringify(table));
    } catch {}
    setActiveTab('pos');
  };

  // Table Move (Direct Floor Selection Workflow)
  const [tableToMove, setTableToMove] = useState<Table | null>(null);

  const handleStartMoveTable = (table: Table) => {
    setTableToMove(table);
    setActiveTab('tables');
    setFloorSection('tables');
    sound.beep();
    addToast(`"${table.name}" masası seçildi. Taşımak istediğiniz hedef boş masaya dokununuz.`, 'info');
  };

  const handleCancelMoveTable = () => {
    setTableToMove(null);
    sound.beep();
    addToast('Masa taşıma işlemi iptal edildi.', 'info');
  };

  const handleConfirmMoveTable = async (targetTable: Table) => {
    if (!tableToMove) return;
    if (targetTable.id === tableToMove.id) {
      sound.warning();
      addToast('Kaynak masa ile hedef masa aynı olamaz!', 'warning');
      return;
    }

    const isOccupied = targetTable.status === 'occupied' || targetTable.status === 'bill_printed' || !!targetTable.active_order;
    if (isOccupied) {
      sound.warning();
      addToast(`"${targetTable.name}" masası dolu! Lütfen boş bir masa seçiniz.`, 'error');
      return;
    }

    const confirmed = window.confirm(
      `"${tableToMove.name}" masasındaki adisyon "${targetTable.name}" masasına taşınacak. Onaylıyor musunuz?`
    );
    if (!confirmed) return;

    try {
      sound.beep();
      await api.moveTable(tableToMove.id, targetTable.id, currentUser?.name || 'Garson');
      addToast(`"${tableToMove.name}" masası "${targetTable.name}" masasına başarıyla taşındı!`, 'success');
      setTableToMove(null);
      await loadAreas();
      setSelectedTable(targetTable);
      try {
        localStorage.setItem('boncore_selected_table', JSON.stringify(targetTable));
      } catch {}
      setActiveTab('pos');
    } catch (err: any) {
      sound.warning();
      addToast(err.message || 'Masa taşınamadı.', 'error');
    }
  };

  const handleBackToTables = () => {
    sound.beep();
    setSelectedTable(null);
    localStorage.removeItem('boncore_selected_table');
    setActiveTab('tables');
  };

  const handleOpenCheckout = (orderId: number, table: Table | null) => {
    setActiveCheckoutOrderId(orderId);
  };

  const handleClearBuzzer = async (tableId: number) => {
    try {
      await api.clearWaiterCall(tableId);
      await loadAreas();
    } catch (e) {
      console.warn(e);
    }
  };

  const handleOpenKitchenReadyTable = (tableId?: number | null, tableName?: string) => {
    sound.beep();
    const tablesList = (areas || []).flatMap(a => (a && a.tables) || []).filter(Boolean);
    if (tableId) {
      const found = tablesList.find(t => t.id === tableId);
      if (found) {
        setSelectedTable(found);
        setActiveTab('pos');
        return;
      }
    }
    if (tableName) {
      const found = tablesList.find(t => t.name.toLowerCase() === tableName.toLowerCase());
      if (found) {
        setSelectedTable(found);
        setActiveTab('pos');
        return;
      }
    }
    setActiveTab('tables');
  };

  const handleLoginSuccess = (user: StaffUser, token?: string, restaurant?: any) => {
    localStorage.setItem('boncore_auth', 'true');
    localStorage.setItem('boncore_user', JSON.stringify(user));
    if (token) {
      localStorage.setItem('boncore_token', token);
    }
    if (restaurant && restaurant.code) {
      localStorage.setItem('boncore_restaurant_code', restaurant.code);
      try {
        document.cookie = `boncore_restaurant_code=${restaurant.code}; path=/; max-age=604800; SameSite=Lax`;
      } catch {}
    }
    if (restaurant && restaurant.name) {
      setRestaurantTitle(restaurant.name);
      try {
        localStorage.setItem('boncore_active_restaurant_name', restaurant.name);
      } catch {}
    } else {
      const saved = localStorage.getItem('boncore_active_restaurant_name');
      if (saved) setRestaurantTitle(saved);
    }

    setCurrentUser(user);
    setIsAuthenticated(true);
    setViewMode('app');
    setActiveTab('tables');
    window.location.hash = 'tables';

    loadInitialData();
    loadStaffUsers();
    hydrateAllFeatureStores().catch(() => {});
    const restSuffix = restaurant?.name ? ` (${restaurant.name})` : '';
    addToast(`Hoş geldiniz, ${user.name}!${restSuffix}`, 'success');
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setCurrentUser(null);
    api.logout();
    localStorage.removeItem('boncore_token');
    localStorage.removeItem('boncore_auth');
    localStorage.removeItem('boncore_user');
    localStorage.removeItem('boncore_selected_table');
    localStorage.removeItem('boncore_active_restaurant_name');
    const isStandalone = typeof window !== 'undefined' && (
      (window.navigator as any).standalone === true || 
      window.matchMedia('(display-mode: standalone)').matches
    );
    if (isStandalone) {
      setViewMode('login');
      window.location.hash = 'login';
    } else {
      setViewMode('landing');
      window.location.hash = 'landing';
    }
    addToast('Oturum güvenli bir şekilde kapatıldı.', 'info');
  };

  const handleOpenLogin = () => {
    sound.beep();
    if (isAuthenticated) {
      setViewMode('app');
      window.location.hash = activeTab || 'tables';
    } else {
      setViewMode('login');
      window.location.hash = 'login';
    }
  };

  const handleGoToLanding = () => {
    sound.beep();
    setViewMode('landing');
    window.location.hash = 'landing';
  };

  const handleOpenMasterAdmin = () => {
    sound.beep();
    const masterToken = localStorage.getItem('boncore_master_token');
    if (masterToken) {
      setIsMasterAuth(true);
      setViewMode('master_admin');
      window.location.hash = 'master_admin';
    } else {
      setIsMasterAuth(false);
      setViewMode('master_login');
      window.location.hash = 'master_login';
    }
  };

  const handleMasterLoginSuccess = (token: string, user: any) => {
    try {
      localStorage.setItem('boncore_master_token', token);
      localStorage.setItem('boncore_master_user', JSON.stringify(user));
    } catch {}
    setIsMasterAuth(true);
    setViewMode('master_admin');
    window.location.hash = 'master_admin';
    addToast('SaaS Master Admin paneline hoş geldiniz!', 'success');
  };

  const handleMasterLogout = () => {
    sound.beep();
    localStorage.removeItem('boncore_master_token');
    setIsMasterAuth(false);
    setViewMode('landing');
    window.location.hash = 'landing';
    addToast('Master Admin oturumu sonlandırıldı.', 'info');
  };

  const handleQuickDemoLogin = () => {
    sound.beep();
    if (isAuthenticated) {
      setViewMode('app');
      window.location.hash = activeTab || 'tables';
    } else {
      setViewMode('login');
      window.location.hash = 'login';
      addToast('Canlı demo için lütfen giriş yapın veya ücretsiz demo talep edin.', 'info');
    }
  };

  // 0. Public Customer Table QR Ordering Mode (Direct access on ?restoran=...&bolge=...&masa=... or ?qr_table=<id>)
  if (qrCustomerRoute !== null) {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <QrMenuSimulator
          areas={areas}
          onBuzzerSent={() => {
            if (isAuthenticated) {
              loadAreas();
            }
          }}
          customerOnlyMode={true}
          initialTableId={qrCustomerTableId ?? undefined}
          initialAreaSlug={qrCustomerRoute.bolge}
          initialTableSlug={qrCustomerRoute.masa}
          initialRestaurantSlug={qrCustomerRoute.restoran}
          restaurantName={
            (typeof localStorage !== 'undefined' ? localStorage.getItem('boncore_active_restaurant_name') : null) ||
            undefined
          }
        />
      </Suspense>
    );
  }

  // 1. SaaS Master Admin Views (Platform Süper Yönetici Paneli)
  if (viewMode === 'master_admin') {
    if (!isMasterAuth) {
      return (
        <Suspense fallback={<TabLoadingFallback />}>
          <MasterLoginView
            onLoginSuccess={handleMasterLoginSuccess}
            onBackToLanding={handleGoToLanding}
          />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <MasterAdminLayout
          onLogout={handleMasterLogout}
          onGoToLanding={handleGoToLanding}
          onGoToPos={() => {
            sound.beep();
            setViewMode('app');
            window.location.hash = activeTab || 'tables';
          }}
        />
      </Suspense>
    );
  }

  if (viewMode === 'master_login') {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <MasterLoginView
          onLoginSuccess={handleMasterLoginSuccess}
          onBackToLanding={handleGoToLanding}
        />
      </Suspense>
    );
  }

  // 2. Landing Page (Adisyo.com Tarzı Satış & Pazarlama Anasayfası)
  if (viewMode === 'landing') {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <LandingPage
          onOpenLogin={handleOpenLogin}
          onOpenMasterAdmin={handleOpenMasterAdmin}
          onGoToApp={() => {
            sound.beep();
            if (isAuthenticated) {
              setViewMode('app');
              window.location.hash = activeTab || 'tables';
            } else {
              setViewMode('login');
              window.location.hash = 'login';
            }
          }}
          currentUser={isAuthenticated ? currentUser : null}
          theme={theme}
          onToggleTheme={toggleTheme}
          onQuickDemoLogin={handleQuickDemoLogin}
          initialKvkkOpen={typeof window !== 'undefined' && (window.location.pathname === '/kvkk' || window.location.hash === '#kvkk')}
        />
      </Suspense>
    );
  }

  // 3. Login Screen (Giriş Yap Sayfası)
  const hasAuthToken = localStorage.getItem('boncore_auth') === 'true' && Boolean(localStorage.getItem('boncore_token'));
  if (viewMode === 'login' || (!isAuthenticated && !hasAuthToken)) {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <AdisyoLogin
          onLoginSuccess={handleLoginSuccess}
          onMasterLoginSuccess={handleMasterLoginSuccess}
          onBackToLanding={handleGoToLanding}
        />
      </Suspense>
    );
  }

  // Count active buzzer calls and open tables
  const allTables = (areas || []).flatMap(a => (a && a.tables) || []).filter(Boolean);
  const callingTables = allTables.filter(t => t && (t.waiter_call_reason || t.status === 'waiter_call' || t.status === 'bill_requested'));
  const openTablesCount = allTables.filter(t => t && (t.status === 'occupied' || t.status === 'bill_printed' || t.status === 'bill_requested' || t.status === 'waiter_call' || (t.active_order && (t.active_order.grand_total || 0) > 0))).length;

  return (
    <div className="h-screen h-[100dvh] w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans transition-colors duration-200 safari9-app-shell">
      {/* Top Header (BonCore POS v2.0 Bar) */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSidebar={() => setIsSidebarOpen(true)}
        currentUser={currentUser}
        onOpenPinModal={() => setIsPinModalOpen(true)}
        onLogout={handleLogout}
        isConnected={isConnected}
        buzzerCount={callingTables.length}
        onOpenBuzzerList={() => setIsBuzzerListOpen(true)}
        kitchenReadyCount={kitchenAlerts.length}
        onOpenKitchenAlerts={() => setIsKitchenAlertsOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        restaurantTitle={restaurantTitle}
        onRefreshData={loadAreas}
        onOpenLanding={handleGoToLanding}
      />

      {/* Slide-out Left Navigation Drawer */}
      <AdisyoSidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        currentUser={currentUser}
        restaurantTitle={restaurantTitle}
        onLogout={handleLogout}
        onOpenLanding={handleGoToLanding}
      />

      {/* Main View Area */}
      <main className="flex-1 flex flex-col overflow-y-auto overflow-x-hidden relative min-h-0 w-full overscroll-contain safari9-main-fill">
        {stockApprovalAlerts.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/80 border-b border-amber-300 dark:border-amber-700 px-3 sm:px-5 py-2.5 flex flex-col gap-2 z-30 shrink-0 shadow-sm print:hidden">
            {stockApprovalAlerts.map((sa) => (
              <div
                key={sa.item_id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-xl px-3 py-2 shadow-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 animate-pulse" />
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                    <span className="text-rose-700 dark:text-rose-300">
                      {sa.table_name} • {sa.product_name} ({Number(sa.quantity || 1)}x) istedi ama stok yok! Devam edilsin mi?
                    </span>
                    <span className="ml-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      (Onaylanırsa stok eksiye düşer)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={approvingStockItemId === sa.item_id || rejectingStockItemId === sa.item_id}
                    onClick={() => handleApproveStockFromAlert(sa)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-black text-xs shadow-sm transition cursor-pointer shrink-0"
                  >
                    {approvingStockItemId === sa.item_id ? 'Onaylanıyor...' : 'Onayla'}
                  </button>
                  <button
                    type="button"
                    disabled={approvingStockItemId === sa.item_id || rejectingStockItemId === sa.item_id}
                    onClick={() => handleRejectStockFromAlert(sa)}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black text-xs shadow-sm transition cursor-pointer shrink-0"
                  >
                    {rejectingStockItemId === sa.item_id ? 'İptal Ediliyor...' : 'Reddet / İptal Et'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <TabErrorBoundary activeTab={activeTab} onResetTab={() => setActiveTab('tables')}>
        {!canTab(activeTab) ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-slate-50 dark:bg-slate-950 select-none">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
                <Shield className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {!isTabLicensed(activeTab) 
                    ? 'Bu Modül Restoran Lisans Kapsamında Değildir' 
                    : 'Bu Ekrana Erişim Yetkiniz Bulunmamaktadır'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {!isTabLicensed(activeTab)
                    ? 'Bu modül restoranınızın mevcut SaaS abonelik lisansında devre dışı bırakılmıştır. Kullanmak için SaaS Master panelinden ilgili restoranın modül lisansını açınız.'
                    : <><strong>{currentUser?.name || 'Kullanıcı'}</strong> ({currentUser?.role || 'Garson'}) rolü için bu ekranın yetkisi <strong>Yetki / İzin Ekranı</strong> üzerinden kapatılmıştır.</>}
                </p>
              </div>
              <button
                onClick={() => {
                  sound.beep();
                  setActiveTab('tables');
                }}
                className="w-full py-3 rounded-2xl bg-[#338d35] hover:bg-[#28702a] text-white font-black text-xs shadow-md transition cursor-pointer"
              >
                Masalar (Sipariş) Ekranına Dön
              </button>
            </div>
          </div>
        ) : (
        <Suspense fallback={<TabLoadingFallback />}>
        {activeTab === 'dashboard' && (
          <AdisyoDashboard
            areas={areas}
            currentUser={currentUser}
            onNavigateToTables={() => setActiveTab('tables')}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'tables' && (
          <FloorView
            areas={areas}
            onSelectTable={handleSelectTable}
            currentUser={currentUser}
            onRefreshAreas={loadAreas}
            onClearBuzzer={handleClearBuzzer}
            loading={loadingAreas}
            floorSection={floorSection}
            onFloorSectionChange={setFloorSection}
            tableToMove={tableToMove}
            onStartMoveTable={handleStartMoveTable}
            onCancelMoveTable={handleCancelMoveTable}
            onConfirmMoveTable={handleConfirmMoveTable}
          />
        )}

        {activeTab === 'pos' && (
          <PosTerminal
            categories={categories}
            areas={areas}
            activeTable={selectedTable}
            onSelectTable={handleSelectTable}
            onBackToTables={handleBackToTables}
            currentUser={currentUser}
            onOpenCheckout={handleOpenCheckout}
            onOpenFiscalModal={(id) => setActiveFiscalOrderId(id)}
            onRefreshData={() => {
              loadAreas();
              loadCategories();
            }}
            onStartMoveTable={handleStartMoveTable}
          />
        )}

        {activeTab === 'kds' && <KdsScreen onNavigateTab={setActiveTab} />}

        {activeTab === 'kitchen_groups' && (
          <KitchenGroupsDefinitions
            categories={categories}
            onRefreshData={loadCategories}
            onNavigateTab={setActiveTab}
          />
        )}

        {/* New Video 3 Screens */}
        {activeTab === 'product_definition' && (
          <ProductDefinitions
            categories={categories}
            onRefreshData={loadInitialData}
          />
        )}

        {activeTab === 'table_definition' && (
          <TableAreaDefinitions
            areas={areas}
            onRefreshAreas={loadAreas}
          />
        )}

        {activeTab === 'integration_menu' && (
          <MenuIntegrationOperations
            categories={categories}
            onRefreshData={loadCategories}
          />
        )}

        {activeTab === 'users' && (
          <UsersManagement
            currentUser={currentUser}
            onStaffUpdated={loadStaffUsers}
          />
        )}

        {activeTab === 'rights' && <RightsManagement currentUser={currentUser} />}

        {activeTab === 'restaurant_statistics' && <RestaurantStatistics onNavigateTab={(tab) => setActiveTab(tab)} />}

        {activeTab === 'closed_bills_report' && (
          <ClosedBillsReport
            currentUser={currentUser}
            onOpenFiscalModal={(id) => setActiveFiscalOrderId(id)}
            onRefreshGlobalData={loadInitialData}
            onNavigateToTable={async (tableId) => {
              await loadAreas();
              const freshAreas = await api.getAreas();
              setAreas(freshAreas);
              if (tableId) {
                for (const area of freshAreas) {
                  const found = (area.tables || []).find((t: Table) => t.id === tableId);
                  if (found) {
                    handleSelectTable(found);
                    return;
                  }
                }
              }
              setActiveTab('tables');
            }}
          />
        )}

        {activeTab === 'product_sales_report' && <ProductSalesReport />}

        {activeTab === 'day_end_report' && <DayEndReport currentUser={currentUser} />}

        {activeTab === 'settings' && (
          <AdisyoSettings
            onSettingsUpdated={(name) => setRestaurantTitle(name)}
          />
        )}

        {activeTab === 'profile' && (
          <AdisyoProfile
            currentUser={currentUser}
            onUserUpdated={(u) => setCurrentUser(u)}
          />
        )}

        {activeTab === 'cashier' && <CashierManagement currentUser={currentUser} onNavigateTab={(tab) => setActiveTab(tab)} />}

        {activeTab === 'delivery' && <DeliveryHub categories={categories} />}

        {activeTab === 'inventory' && <InventoryManagement />}

        {activeTab === 'qr' && (
          <QrMenuSimulator
            areas={areas}
            onBuzzerSent={() => loadAreas()}
            restaurantName={restaurantTitle}
          />
        )}

        {activeTab === 'audit' && <AuditLogViewer />}

        {activeTab === 'customers' && <CustomersLoyaltyView />}

        {activeTab === 'reservations' && <ReservationsView />}

        {activeTab === 'cost_profit' && <CostProfitWizardView />}
        </Suspense>
        )}
        </TabErrorBoundary>
      </main>

      {/* Mobile Bottom Navigation Bar (Visible on phones < md) */}
      <nav className="md:hidden h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-1 shrink-0 z-30 select-none print:hidden">
        {canTab('tables') && (
          <>
            <button
              onClick={() => { sound.beep(); setActiveTab('tables'); setFloorSection('tables'); }}
              className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition cursor-pointer ${
                activeTab === 'tables' && floorSection === 'tables'
                  ? 'text-[#338d35] dark:text-emerald-400 font-black'
                  : 'text-slate-500 dark:text-slate-400 font-semibold'
              }`}
            >
              <Grid className="w-4 h-4 mb-0.5" />
              <span className="text-[10px]">Masalar</span>
            </button>
            <button
              onClick={() => { sound.beep(); setActiveTab('tables'); setFloorSection('orders'); }}
              className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition cursor-pointer relative ${
                activeTab === 'tables' && floorSection === 'orders'
                  ? 'text-[#338d35] dark:text-emerald-400 font-black'
                  : 'text-slate-500 dark:text-slate-400 font-semibold'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <FileText className="w-4 h-4 mb-0.5" />
                {openTablesCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 bg-emerald-600 text-white text-[9px] font-black px-1 rounded-full leading-tight min-w-[14px] text-center shadow-xs">
                    {openTablesCount}
                  </span>
                )}
              </div>
              <span className="text-[10px]">Siparişler</span>
            </button>
          </>
        )}
        {canTab('kds') && (
          <button
            onClick={() => { sound.beep(); setActiveTab('kds'); }}
            className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition cursor-pointer ${
              activeTab === 'kds'
                ? 'text-[#338d35] dark:text-emerald-400 font-black'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <ChefHat className="w-4 h-4 mb-0.5" />
            <span className="text-[10px]">Mutfak</span>
          </button>
        )}
        {canTab('cashier') && (
          <button
            onClick={() => { sound.beep(); setActiveTab('cashier'); }}
            className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition cursor-pointer ${
              activeTab === 'cashier'
                ? 'text-[#338d35] dark:text-emerald-400 font-black'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <Wallet className="w-4 h-4 mb-0.5" />
            <span className="text-[10px]">Kasa</span>
          </button>
        )}
        <button
          onClick={() => { sound.beep(); setIsSidebarOpen(true); }}
          className="flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-slate-500 dark:text-slate-400 font-semibold transition cursor-pointer"
        >
          <Menu className="w-4 h-4 mb-0.5" />
          <span className="text-[10px]">Menü</span>
        </button>
      </nav>

      {/* Toast Notifications (Top-right on mobile, bottom-right on desktop, tap to dismiss) */}
      <div className="fixed top-16 md:top-auto md:bottom-4 right-3 md:right-4 z-50 flex flex-col gap-2 pointer-events-none print:hidden">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => setToasts(prev => prev.filter(item => item.id !== t.id))}
            className={`px-3.5 py-2 rounded-2xl shadow-xl border text-xs font-black flex items-center gap-2 pointer-events-auto cursor-pointer transition-all animate-fadeIn ${
              t.type === 'warning'
                ? 'bg-purple-900 border-purple-400 text-purple-100'
                : t.type === 'success'
                ? 'bg-[#107c41] border-emerald-500 text-white'
                : t.type === 'error'
                ? 'bg-rose-900 border-rose-500 text-rose-100'
                : 'bg-slate-900 border-slate-700 text-white'
            }`}
          >
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* Modals with Lazy Suspense */}
      <Suspense fallback={null}>
      <PinModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        staffList={staffUsers}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          try {
            localStorage.setItem('boncore_user', JSON.stringify(user));
          } catch {}
          addToast(`Giriş yapıldı: ${user.name}`, 'success');
        }}
        onLogout={handleLogout}
      />

      {activeCheckoutOrderId && (
        <CheckoutModal
          isOpen={!!activeCheckoutOrderId}
          onClose={() => setActiveCheckoutOrderId(null)}
          orderId={activeCheckoutOrderId}
          table={selectedTable}
          cashierName={currentUser?.name || 'Kasiyer'}
          onPaymentCompleted={() => {
            // Tahsilat tamamlandı: Masayı kapat, seçimi sıfırla ve masalar ekranına dön
            setSelectedTable(null);
            try {
              localStorage.removeItem('boncore_selected_table');
            } catch {}
            setActiveTab('tables');
            loadAreas();
            addToast('Tahsilat başarıyla tamamlandı, masa kapatıldı.', 'success');
          }}
          onViewFiscal={(id) => setActiveFiscalOrderId(id)}
        />
      )}

      {activeFiscalOrderId && (
        <FiscalModal
          isOpen={!!activeFiscalOrderId}
          onClose={() => setActiveFiscalOrderId(null)}
          orderId={activeFiscalOrderId}
        />
      )}

      <BuzzerListModal
        isOpen={isBuzzerListOpen}
        onClose={() => setIsBuzzerListOpen(false)}
        areas={areas}
        onClearCall={handleClearBuzzer}
        onOpenTablePos={(t) => {
          setSelectedTable(t);
          setActiveTab('pos');
        }}
      />

      {/* Kitchen Ready Orders List Modal */}
      <KitchenAlertsModal
        isOpen={isKitchenAlertsOpen}
        onClose={() => setIsKitchenAlertsOpen(false)}
        alerts={kitchenAlerts}
        onDismiss={(id) => setKitchenAlerts(prev => prev.filter(a => a.id !== id))}
        onDismissAll={() => setKitchenAlerts([])}
        onOpenTablePos={handleOpenKitchenReadyTable}
      />

      {/* Central Broadcast Announcement Modal */}
      <BroadcastAnnouncementModal
        announcement={activeAnnouncement}
        onDismiss={handleDismissAnnouncement}
      />
      </Suspense>
    </div>
  );
};
