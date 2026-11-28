import React, { useState, useEffect, useRef } from 'react';
import { 
  Save, Printer, X, History, ArrowLeft, Check, Percent, Tag, 
  Users, ChevronRight, AlertCircle, CheckCircle2, Trash2 
} from 'lucide-react';
import { Table, Order, PaymentItem, PaymentMethodConfig, StaffUser } from '../../types';
import { api } from '../../services/api';
import { sound } from '../../services/sound';
import { useRolePermissions } from '../../services/permissions';
import { localHardware } from '../../services/localHardware';
import { printThermalReceipt } from '../fiscal/FiscalModal';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId: number;
  table: Table | null;
  cashierName: string;
  onPaymentCompleted: () => void;
  onViewFiscal: (orderId: number) => void;
}

// 👆 Hand touch pointer icon matching reference image
const TouchHandIcon = ({ active }: { active?: boolean }) => (
  <svg 
    className={`w-5 h-5 transition-colors ${active ? 'text-brand-600' : 'text-gray-700'}`} 
    viewBox="0 0 24 24" 
    fill="currentColor"
  >
    {/* Touch wave / ripple */}
    <path 
      d="M13.8 2.2a4.5 4.5 0 0 0-4.5 4.5v3.8c-.3-.2-.7-.4-1.1-.5a2.5 2.5 0 0 0-2.9 2.5v4.5a8 8 0 0 0 8 8h3.2a7 7 0 0 0 7-7v-4.5a2.5 2.5 0 0 0-2.5-2.5c-.4 0-.8.1-1.1.3v-1.6a2.5 2.5 0 0 0-2.5-2.5c-.3 0-.6.1-.9.2V6.7a2.5 2.5 0 0 0-2.7-4.5z" 
      opacity="0.2"
    />
    <path d="M12.5 3.5a1.5 1.5 0 0 1 1.5 1.5v6.5h1V8a1.5 1.5 0 0 1 3 0v3.5h1V9.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-2.8a7 7 0 0 1-7-7v-3.5a1.5 1.5 0 0 1 2.8-.7l1.5 2.2V5a1.5 1.5 0 0 1 2-1.5z"/>
  </svg>
);

// 💵 Realistic green banknotes stack icon
const CashStackIcon = () => (
  <div className="w-16 h-12 flex items-center justify-center">
    <svg viewBox="0 0 64 48" className="w-full h-full drop-shadow-sm">
      {/* Bottom bill */}
      <path d="M6 34 L32 20 L58 34 L32 46 Z" fill="#2e7d32" stroke="#1b5e20" strokeWidth="1" />
      {/* Middle bill */}
      <path d="M6 28 L32 14 L58 28 L32 40 Z" fill="#388e3c" stroke="#1b5e20" strokeWidth="1" />
      {/* Top bill */}
      <path d="M6 22 L32 8 L58 22 L32 34 Z" fill="#4caf50" stroke="#2e7d32" strokeWidth="1" />
      <ellipse cx="32" cy="21" rx="7" ry="4" fill="#81c784" stroke="#2e7d32" strokeWidth="1" />
      {/* White band */}
      <path d="M26 12 L38 18 L38 32 L26 26 Z" fill="#f8f9fa" opacity="0.95" stroke="#cfd8dc" strokeWidth="0.8" />
    </svg>
  </div>
);

// 💳 Visa & Mastercard logos icon
const CreditCardLogosIcon = () => (
  <div className="w-16 h-12 flex flex-col items-center justify-center gap-1">
    <div className="flex items-center -space-x-2">
      <div className="w-5 h-5 rounded-full bg-[#eb001b]" />
      <div className="w-5 h-5 rounded-full bg-[#f79e1b] opacity-90" />
    </div>
    <span className="text-[11px] font-black tracking-widest text-[#1a1f71] italic leading-none font-sans">
      VISA
    </span>
  </div>
);

// 🤝 Blue circle with handshake icon
const OpenAccountHandshakeIcon = () => (
  <div className="w-12 h-12 rounded-full bg-[#2072c4] flex items-center justify-center shadow-sm">
    <svg className="w-7 h-7 text-white" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.5 7.5l-4-4a2.12 2.12 0 0 0-3 0L10 6 7.5 3.5a2.12 2.12 0 0 0-3 0l-1 1a2.12 2.12 0 0 0 0 3L6 10l-2.5 2.5a2.12 2.12 0 0 0 0 3l5 5a2.12 2.12 0 0 0 3 0l6-6a2.12 2.12 0 0 0 0-3L15 9l2.5-2.5a2.12 2.12 0 0 0 2-2zM9 18.5l-4-4L6.5 13l2 2a1 1 0 0 0 1.41 0l4-4 1.5 1.5-6.41 6z"/>
    </svg>
  </div>
);

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  orderId,
  table,
  cashierName,
  onPaymentCompleted,
  onViewFiscal
}) => {
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const activeUser: StaffUser | null = React.useMemo(() => {
    try {
      const saved = localStorage.getItem('boncore_user');
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  }, [isOpen, cashierName]);

  const { hasPerm } = useRolePermissions(activeUser);
  const canDiscount = hasPerm('order_discount', false);
  const canOpenAccount = hasPerm('order_open_account_transfer', false);
  const canAddTip = hasPerm('order_add_tip', true);

  // Active Tab on Right Panel ('methods' | 'tip')
  const [activeRightTab, setActiveRightTab] = useState<'methods' | 'tip'>('methods');

  // Selected payment method (Nakit, Kredi Kartı, Yemek Kartı, Açık Hesap vb.)
  const [selectedMethod, setSelectedMethod] = useState<string>('cash');
  const [availablePaymentMethods, setAvailablePaymentMethods] = useState<PaymentMethodConfig[]>([
    { id: 'cash', name: 'Nakit', icon: '💵', desc: 'Nakit Tahsilat', color: '#10b981', is_active: true },
    { id: 'credit_card', name: 'Kredi Kartı', icon: '💳', desc: 'POS / Kredi Kartı', color: '#3b82f6', is_active: true },
    { id: 'multinet', name: 'Multinet', icon: '🍱', desc: 'Yemek Kartı', color: '#8b5cf6', is_active: true },
    { id: 'sodexo', name: 'Sodexo', icon: '🎫', desc: 'Yemek Kartı', color: '#a855f7', is_active: true },
    { id: 'ticket', name: 'Ticket', icon: '🎟️', desc: 'Yemek Kartı', color: '#ec4899', is_active: true },
    { id: 'open_account', name: 'Açık Hesap', icon: '🤝', desc: 'Cari Hesap Aktarımı', color: '#f59e0b', is_active: true },
  ]);

  const getMethodLabel = (code: string): string => {
    const found = availablePaymentMethods.find((m) => m.id === code);
    if (found?.name) return found.name;
    switch (code) {
      case 'cash': return 'Nakit';
      case 'credit_card': return 'Kredi Kartı';
      case 'multinet': return 'Multinet';
      case 'sodexo': return 'Sodexo';
      case 'ticket': return 'Ticket';
      case 'meal_card': return 'Yemek Kartı';
      case 'open_account': return 'Açık Hesap';
      case 'online': return 'Online Ödeme';
      default: return code;
    }
  };

  // Entered amount on numeric keypad
  const [payAmount, setPayAmount] = useState<string>('0.00');

  // Selected item IDs for partial payment (Parçalı Öde)
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);

  // Item paid amounts tracking (simulated for UI display per item)
  const [itemPaidMap, setItemPaidMap] = useState<Record<number, number>>({});

  // Modals for 1/n, İndirim and Printer Picker
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState<boolean>(false);
  const [isSplitNModalOpen, setIsSplitNModalOpen] = useState<boolean>(false);
  const [isCheckoutPrinterModalOpen, setIsCheckoutPrinterModalOpen] = useState<boolean>(false);
  const [availablePhysicalPrinters, setAvailablePhysicalPrinters] = useState<string[]>([]);
  const [pendingPrintPayment, setPendingPrintPayment] = useState<{ method: string; shouldCloseTable: boolean } | null>(null);
  const [savePrinterAsDefault, setSavePrinterAsDefault] = useState<boolean>(true);
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState<string>('10');
  const [splitCount, setSplitCount] = useState<number>(2);

  // Tip state
  const [tipAmount, setTipAmount] = useState<number>(0);

  // Status message / toast
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isNoticeError, setIsNoticeError] = useState(false);

  const showNotice = (msg: string, isError: boolean = false) => {
    setStatusNotice(msg);
    setIsNoticeError(isError);
    setTimeout(() => setStatusNotice(null), 3500);
  };

  useEffect(() => {
    if (isOpen && orderId) {
      setTipAmount(0);
      loadOrderData();
      api.getSettings()
        .then((s) => {
          if (s?.payment_methods && Array.isArray(s.payment_methods) && s.payment_methods.length > 0) {
            const active: PaymentMethodConfig[] = s.payment_methods
              .filter((m: any) => m && m.is_active !== false && (m.id || m.code))
              .map((m: any) => ({
                id: String(m.id || m.code),
                name: String(m.name || m.id || m.code),
                icon: String(m.icon || '💳'),
                desc: String(m.desc || ''),
                is_active: m.is_active !== false,
                color: m.color,
              }));
            if (active.length > 0) {
              setAvailablePaymentMethods(active);
              if (!active.some((m) => m.id === selectedMethod)) {
                setSelectedMethod(active[0].id);
              }
            }
          }
        })
        .catch(() => {});
    }
  }, [isOpen, orderId]);

  const loadOrderData = async () => {
    setLoading(true);
    try {
      const data = await api.getOrder(orderId);
      if (data.status === 'paid' || (data.remaining_total <= 0.01 && data.paid_total > 0)) {
        if (data.status !== 'paid') {
          try {
            await api.settlePayment({
              order_id: orderId,
              payments: [],
              cashier_name: cashierName || 'Kasiyer',
              close_table: true,
            });
          } catch (closeErr) {
            console.warn('Prepaid order table close error:', closeErr);
          }
        }
        showNotice('Bu masanın ödemesi zaten tamamlanmıştır.', false);
        setTimeout(() => {
          onPaymentCompleted();
          onClose();
        }, 1200);
        return;
      }
      setOrder(data);
      setPayAmount(Number(data.remaining_total || 0) > 0 ? Number(data.remaining_total || 0).toFixed(2) : '0.00');
            setSelectedItemIds([]);
    } catch (e) {
      console.warn('Failed to fetch order', e);
    } finally {
      setLoading(false);
    }
  };

  // Append Digit: nakit dışı ödemelerde kalan borcu aşarsa kalan tutara sabitler (nakitte para üstü hesaplanır)
  const handleAppendDigit = (digit: string) => {
    const rem = order?.remaining_total || 0;
    setPayAmount(prev => {
      // Eğer ekranda tam kalan borç yazıyorsa veya 0/0.00 ise yeni rakamla başla
      let nextVal = digit;
      if (prev !== '0.00' && prev !== '0' && prev !== rem.toFixed(2)) {
        nextVal = prev + digit;
      }

      const nextNum = parseFloat(nextVal);
      if (selectedMethod !== 'cash' && !isNaN(nextNum) && nextNum > rem + 0.001) {
        sound.warning();
        setTimeout(() => {
          showNotice('Nakit dışındaki ödemelerde tutar kalan borçtan fazla olamaz, kalan tutara ayarlandı.', false);
        }, 0);
        return rem.toFixed(2);
      }
      return nextVal;
    });
  };

  // Append Dot (.)
  const handleAppendDot = () => {
    setPayAmount(prev => {
      const rem = order?.remaining_total || 0;
      if (prev === rem.toFixed(2) || prev === '0.00' || prev === '0') {
        return '0.';
      }
      if (!prev.includes('.')) {
        return prev + '.';
      }
      return prev;
    });
  };

  // Backspace (←)
  const handleBackspace = () => {
    setPayAmount(prev => {
      if (prev.length <= 1 || prev === '0.00' || prev === '0') return '0.00';
      return prev.slice(0, -1);
    });
  };

  const keyboardHandlersRef = useRef({
    appendDigit: handleAppendDigit,
    appendDot: handleAppendDot,
    backspace: handleBackspace,
    submitPayment: () => handleProcessPayment(selectedMethod, false, true),
    hasSubModalOpen: isDiscountModalOpen || isSplitNModalOpen,
  });

  useEffect(() => {
    keyboardHandlersRef.current = {
      appendDigit: handleAppendDigit,
      appendDot: handleAppendDot,
      backspace: handleBackspace,
      submitPayment: () => handleProcessPayment(selectedMethod, false, true),
      hasSubModalOpen: isDiscountModalOpen || isSplitNModalOpen,
    };
  });

  // Physical Keyboard Listener (Klavyeden tutar girme ve Enter/Escape desteği)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (keyboardHandlersRef.current.hasSubModalOpen) {
        if (e.key === 'Escape') {
          setIsDiscountModalOpen(false);
          setIsSplitNModalOpen(false);
        }
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && activeEl.tagName === 'INPUT' && activeEl.id !== 'checkout-pay-input') {
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        sound.beep();
        keyboardHandlersRef.current.appendDigit(e.key);
      } else if (e.key === '.' || e.key === ',') {
        sound.beep();
        keyboardHandlersRef.current.appendDot();
      } else if (e.key === 'Backspace') {
        sound.beep();
        keyboardHandlersRef.current.backspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        keyboardHandlersRef.current.submitPayment();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !order) return null;

  // Selected items total sum
  const selectedItemsSum = order.items
    .filter(it => it.id && selectedItemIds.includes(it.id))
    .reduce((sum, it) => sum + it.total_price, 0);

  // Toggle item selection for Parçalı Ödeme
  const handleToggleItem = (itemId?: number) => {
    if (!itemId) return;
    sound.beep();
    setSelectedItemIds(prev => {
      const isAlreadySelected = prev.includes(itemId);
      const next = isAlreadySelected ? prev.filter(id => id !== itemId) : [...prev, itemId];
      
      // Update payAmount based on selection
      if (next.length > 0) {
        const sum = order.items
          .filter(it => it.id && next.includes(it.id))
          .reduce((s, it) => s + it.total_price, 0);
        setPayAmount(sum.toFixed(2));
              } else {
        setPayAmount(Number(order.remaining_total || 0).toFixed(2));
              }
      return next;
    });
  };

  // Numpad key press handler
  const handleNumpad = (key: string) => {
    sound.beep();
    if (key === 'Tüm') {
      setSelectedItemIds([]);
      setPayAmount(Number(order.remaining_total || 0).toFixed(2));
      return;
    }
    if (key === '1/n') {
      setIsSplitNModalOpen(true);
      return;
    }
    if (key === 'İndirim') {
      if (!canDiscount) {
        sound.warning();
        showNotice('İndirim uygulama yetkiniz bulunmamaktadır.', true);
        return;
      }
      setIsDiscountModalOpen(true);
      return;
    }
    if (key === '←') {
      handleBackspace();
      return;
    }
    if (key === '.') {
      handleAppendDot();
      return;
    }

    // Digit 0-9
    handleAppendDigit(key);
  };

  // Apply Split 1/n
  const handleApplySplitN = (n: number) => {
    sound.beep();
    const base = selectedItemIds.length > 0 ? selectedItemsSum : order.remaining_total;
    const divided = (base / n).toFixed(2);
    setPayAmount(divided);
    setIsSplitNModalOpen(false);
    setStatusNotice(`Tutar ${n} kişiye bölündü: ₺${divided}`);
    setTimeout(() => setStatusNotice(null), 3000);
  };

  // Remove Item Discount
  const handleRemoveItemDiscount = async (itemId: number) => {
    setLoading(true);
    sound.beep();
    try {
      await api.removeItemDiscount(itemId);
      await loadOrderData();
      showNotice('Ürün indirimi başarıyla iptal edildi.', false);
    } catch (err: any) {
      showNotice(err.message || 'İndirim iptal edilemedi.', true);
    } finally {
      setLoading(false);
    }
  };

  // Remove All Discounts
  const handleRemoveAllDiscounts = async () => {
    setLoading(true);
    sound.beep();
    try {
      await api.removeAllDiscounts(order.id);
      await loadOrderData();
      showNotice('Tüm indirimler sıfırlandı.', false);
    } catch (err: any) {
      showNotice(err.message || 'İndirimler sıfırlanamadı.', true);
    } finally {
      setLoading(false);
    }
  };

  // Apply Discount (Product-based if items selected, else whole order)
  const handleApplyDiscount = async () => {
    const val = parseFloat(discountValue);
    if (isNaN(val) || val <= 0) return;
    setLoading(true);
    sound.beep();
    try {
      if (selectedItemIds.length > 0) {
        // Apply discount directly to selected items!
        await api.applyBatchItemDiscount(
          order.id,
          selectedItemIds,
          discountType,
          val,
          'Kasa Ürün İndirimi',
          cashierName
        );
        showNotice(`${selectedItemIds.length} ürüne indirim başarıyla uygulandı.`, false);
      } else {
        // Whole order discount
        await api.applyDiscount(
          order.id,
          discountType,
          val,
          'Kasa Genel İndirimi',
          cashierName
        );
        showNotice('Masa genel indirimi başarıyla uygulandı.', false);
      }
      await loadOrderData();
      setIsDiscountModalOpen(false);
    } catch (err: any) {
      showNotice(err.message || 'İndirim uygulanamadı.', true);
    } finally {
      setLoading(false);
    }
  };

  // Perform Settlement with chosen payment method
  const handleProcessPayment = async (
    method: string = selectedMethod,
    shouldPrint: boolean = false,
    shouldCloseTable: boolean = true,
    explicitPrinters?: string[]
  ) => {
    const parsedAmount = parseFloat(payAmount);
    const amountToPay = isNaN(parsedAmount) ? 0 : parsedAmount;

    // EKSİK TUTAR KORUMASI: Masayı kapatmak istiyor ama girilen tutar kalan borçtan küçük ise KESİNLİKLE HATA VER VE MASAYI KAPATMA!
    if (shouldCloseTable) {
      const remaining = Number((order.remaining_total || 0).toFixed(2));
      const paying = Number(amountToPay.toFixed(2));
      if (paying < remaining - 0.05) {
        sound.warning();
        const diff = (remaining - paying).toFixed(2);
        showNotice(`⚠️ Eksik tutar girildi! Kalan borç: ₺${diff}. Hesap tamamen ödenmeden masa kapatılamaz. Kısmi ödeme kaydetmek için lütfen 'Kaydet' butonunu kullanınız.`, true);
        return;
      }
    }

    if (amountToPay <= 0 && !shouldCloseTable && order.remaining_total > 0.05) {
      showNotice('Lütfen geçerli bir ödeme tutarı giriniz.', true);
      return;
    }

    let resolvedPrinters: string[] = explicitPrinters ? [...explicitPrinters] : [];
    if (shouldPrint && resolvedPrinters.length === 0) {
      const resolved = await localHardware.resolveReceiptPrinters();
      if (resolved.printers.length > 0) {
        resolvedPrinters = resolved.printers;
      } else if (resolved.usableOnlinePool.length > 0) {
        setAvailablePhysicalPrinters(resolved.usableOnlinePool);
        setPendingPrintPayment({ method, shouldCloseTable });
        setIsCheckoutPrinterModalOpen(true);
        return;
      }
    }

    setLoading(true);
    sound.beep();

    try {
      const effectiveAmount = amountToPay > 0 ? amountToPay : (order.remaining_total > 0 ? order.remaining_total : 0);
      const res = await api.settlePayment({
        order_id: order.id,
        payments: effectiveAmount > 0 ? [{
          method,
          amount: effectiveAmount,
          tip: tipAmount
        }] : [],
        rounding: 0,
        cashier_name: cashierName,
        close_table: shouldCloseTable
      });

      sound.cashDrawer();
      setTipAmount(0);
      const changeGiven = Number(res?.change_amount || 0);

      // If items were selected, mark them as paid in state
      if (selectedItemIds.length > 0) {
        setItemPaidMap(prev => {
          const next = { ...prev };
          selectedItemIds.forEach(id => {
            const it = order.items.find(item => item.id === id);
            if (it) next[id] = it.total_price;
          });
          return next;
        });
        setSelectedItemIds([]);
      }

      if (shouldPrint) {
        try {
          try {
            await api.printTableBill(order.id, cashierName);
          } catch (billErr) {
            console.warn('printTableBill uyarısı:', billErr);
          }

          let fiscalDoc: any = null;
          try {
            fiscalDoc = await api.getEAdisyon(order.id);
          } catch (docErr) {
            console.warn('getEAdisyon uyarısı:', docErr);
          }

          const activeItems = (order.items || []).filter(it => !it.is_voided);
          const calcSubtotal = activeItems.reduce((sum, it) => sum + Number(it.total_price || 0), 0);
          const finalGrandTotal = Number(order.grand_total || calcSubtotal || effectiveAmount || 0);
          const vat10Tax = Number(((finalGrandTotal / 1.1) * 0.1).toFixed(2));
          const methodLabel = method === 'cash' ? 'NAKİT' : method === 'credit_card' ? 'KREDİ KARTI' : 'AÇIK HESAP';

          if (!fiscalDoc || fiscalDoc.error || fiscalDoc.detail || !Array.isArray(fiscalDoc.items) || fiscalDoc.items.length === 0) {
            const now = new Date();
            fiscalDoc = {
              ettn: fiscalDoc?.ettn || `EAD-${now.getTime()}`,
              doc_no: fiscalDoc?.doc_no || `ADS-${order.id}`,
              date: fiscalDoc?.date || now.toLocaleDateString('tr-TR'),
              time: fiscalDoc?.time || now.toLocaleTimeString('tr-TR'),
              company_title: localStorage.getItem('boncore_active_restaurant_name') || 'BONCORE RESTORAN',
              table_name: table?.name || order.table_name || 'Masa',
              waiter_name: order.waiter_name || cashierName || 'Garson',
              cashier_name: cashierName || 'Kasiyer',
              items: activeItems.map(it => ({
                product_name: it.product_name,
                variant: (it as any).variant_name || (it as any).variant || '',
                quantity: it.quantity,
                unit_price: it.unit_price,
                total_price: it.total_price || Number((it.quantity * it.unit_price).toFixed(2))
              })),
              subtotal: Number(order.subtotal || calcSubtotal || 0),
              discount: Number(order.discount_amount || 0),
              treat: Number(order.treat_amount || 0),
              kuver: Number(order.kuver_total || 0),
              service_charge: Number(order.service_charge || 0),
              grand_total: finalGrandTotal,
              payments: [
                ...(order.payments || []).map(p => ({
                  method: p.method,
                  label: p.method === 'cash' ? 'NAKİT' : p.method === 'credit_card' ? 'KREDİ KARTI' : 'AÇIK HESAP',
                  amount: p.amount
                })),
                ...(effectiveAmount > 0 ? [{
                  method,
                  label: methodLabel,
                  amount: effectiveAmount
                }] : [])
              ],
              vat_summary: {
                vat_10: { rate: 10, tax: vat10Tax }
              }
            };
          } else {
            // Gelen dokümanda ödeme bilgisi eksikse yapılan ödemeyi ekle
            if (!Array.isArray(fiscalDoc.payments) || fiscalDoc.payments.length === 0) {
              fiscalDoc.payments = effectiveAmount > 0 ? [{
                method,
                label: methodLabel,
                amount: effectiveAmount
              }] : [];
            }
          }

          let printSucceeded = false;
          let printFailureReason = '';

          if (resolvedPrinters.length > 0) {
            const allConfigs = localHardware.getPrinterConfigs();
            for (const prKey of resolvedPrinters) {
              const cfg = allConfigs.find(c => c.target_printer === prKey || c.id === prKey);
              const copies = Math.max(
                1,
                shouldCloseTable
                  ? (cfg?.settings?.copies?.post_payment || cfg?.settings?.copies?.table_order || 1)
                  : (cfg?.settings?.copies?.table_order || 1)
              );
              for (let copyIdx = 0; copyIdx < copies; copyIdx++) {
                const pRes = await printThermalReceipt(fiscalDoc, [prKey], { allowBrowserFallback: false });
                if (pRes.success) {
                  printSucceeded = true;
                } else if (pRes.error) {
                  printFailureReason = pRes.error;
                }
              }
            }
          } else {
            printFailureReason = 'Çevrimiçi erişilebilir yazıcı bulunamadı.';
          }

          if (!printSucceeded && !shouldCloseTable) {
            showNotice(`Ödeme kaydedildi ancak yazıcıya gönderilemedi: ${printFailureReason || 'Yazıcı hatası'}`, true);
          }
        } catch (printErr) {
          console.warn('Ödeme sonrası Adisyo fiş yazdırma uyarısı:', printErr);
        }
      }

      // Sadece 'Öde ve Kapat' veya 'Öde, Yazdır ve Kapat' dendiğinde masayı kapat ve çık
      if (shouldCloseTable) {
        onPaymentCompleted();
        onClose();
      } else {
        // Masayı kapatmadan ara tahsilat yapıldı: siparişi güncelle ve ekranda kal
        await loadOrderData();
        const methodName = getMethodLabel(method);
        const changeSuffix = changeGiven > 0 ? ` · Para Üstü: ₺${changeGiven.toFixed(2)}` : '';
        showNotice(`₺${amountToPay.toFixed(2)} ${methodName} olarak kaydedildi (Masa açık).${changeSuffix}`, false);
      }
    } catch (err: any) {
      showNotice(err.message || 'Ödeme işlemi tamamlanamadı.', true);
      sound.warning();
    } finally {
      setLoading(false);
    }
  };

  // Delete an individual payment record (Ara tahsilat iptali)
  const handleDeletePayment = async (paymentId: number, amount: number) => {
    if (!window.confirm(`₺${amount.toFixed(2)} tutarındaki bu tahsilatı silmek istediğinize emin misiniz? Masa kalan borcu yeniden hesaplanacaktır.`)) {
      return;
    }
    setLoading(true);
    sound.beep();
    try {
      await api.deletePayment(paymentId);
      showNotice(`₺${amount.toFixed(2)} tutarındaki tahsilat kaydı başarıyla silindi.`, false);
      await loadOrderData();
    } catch (err: any) {
      showNotice(err.message || 'Tahsilat silinemedi.', true);
      sound.warning();
    } finally {
      setLoading(false);
    }
  };

  // Save changes without closing
  const handleSaveOnly = () => {
    sound.beep();
    onPaymentCompleted();
    onClose();
  };

  const waiterName = order.waiter_name || cashierName || 'YUSUF PEKER';
  const tableName = table ? table.name : (order.table_name || 'MASA 100');

  return (
    <div className="fixed inset-0 z-50 bg-[#f4f5f7] dark:bg-slate-950 text-[#212529] dark:text-slate-100 flex flex-col select-none font-sans overflow-hidden animate-fadeIn transition-colors">
      {/* ================= TOP HEADER BAR ================= */}
      <header className="bg-white dark:bg-slate-900 border-b border-gray-200 dark:border-slate-800/90 dark:border-slate-800 px-3 sm:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs shrink-0">
        {/* Left: Table & Waiter info + Mobile Close button */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-sm sm:text-[15px] font-bold text-[#212529] dark:text-slate-100 tracking-tight leading-tight">
              Masa Adı: <span className="font-extrabold">{tableName}</span>
            </h1>
            <div className="text-xs sm:text-[13px] text-gray-500 dark:text-slate-400 font-medium leading-tight">
              Garson: {waiterName}
            </div>
          </div>
          <button
            onClick={onClose}
            className="sm:hidden px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-[#338d35] text-xs font-bold flex items-center gap-1"
          >
            <X className="w-4 h-4" />
            <span>Kapat</span>
          </button>
        </div>

        {/* Right Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-5 text-[#338d35] text-xs sm:text-[13px] font-semibold">
          {/* Kaydet */}
          <button 
            onClick={() => handleProcessPayment(selectedMethod, false, false)}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:p-0 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 sm:bg-transparent hover:text-[#28702a] transition cursor-pointer active:scale-95"
            title="Masayı kapatmadan tahsilatı kaydeder"
          >
            <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#338d35]" />
            <span>Kaydet</span>
          </button>

          {/* Öde ve Kapat */}
          <button 
            onClick={() => handleProcessPayment(selectedMethod, false, true)}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:p-0 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 sm:bg-transparent hover:text-[#28702a] transition cursor-pointer active:scale-95"
            title="Ödemeyi alır ve masayı kapatır"
          >
            <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#338d35]" />
            <span>Öde ve Kapat</span>
          </button>

          {/* Öde ve Yazdır */}
          <button 
            onClick={() => handleProcessPayment(selectedMethod, true, false)}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:p-0 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 sm:bg-transparent hover:text-[#28702a] transition cursor-pointer active:scale-95"
            title="Ödemeyi alır, fiş yazdırır, masayı kapatmaz"
          >
            <Printer className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#338d35]" />
            <span>Öde ve Yazdır</span>
          </button>

          {/* Öde, Yazdır ve Kapat */}
          <button 
            onClick={() => handleProcessPayment(selectedMethod, true, true)}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:p-0 rounded-lg bg-[#338d35] text-white sm:bg-transparent sm:text-[#338d35] hover:text-[#28702a] transition cursor-pointer active:scale-95"
            title="Ödemeyi alır, fiş yazdırır ve masayı kapatır"
          >
            <Printer className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white sm:text-[#338d35]" />
            <span>Öde, Yazdır ve Kapat</span>
          </button>

          {/* Ödeme Ekranını Kapat */}
          <button 
            onClick={onClose}
            className="hidden sm:flex items-center gap-1.5 hover:text-[#28702a] transition cursor-pointer active:scale-95 ml-2"
          >
            <X className="w-4 h-4 text-[#338d35]" />
            <span>Ödeme Ekranını Kapat</span>
          </button>
        </div>
      </header>

      {/* ================= STATUS NOTIFICATION TOAST ================= */}
      {statusNotice && (
        <div className={`${isNoticeError ? 'bg-brand-600' : 'bg-emerald-600'} text-white text-xs font-bold py-1.5 px-4 text-center shadow-sm animate-slideDown shrink-0`}>
          {statusNotice}
        </div>
      )}

      {/* ================= MAIN THREE-COLUMN CONTAINER ================= */}
      <main className="flex-1 p-3 sm:p-4 md:p-6 overflow-y-auto md:overflow-hidden grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
        
        {/* ================= COLUMN 1: PARÇALI ÖDE (Left: 4 cols) ================= */}
        <section className="md:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xs p-4 flex flex-col justify-between max-h-80 md:max-h-none overflow-hidden transition-colors">
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* Header: PARÇALI ÖDE and Selected Total */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <h2 className="text-[15px] font-bold text-[#212529] dark:text-slate-100 tracking-tight">
                PARÇALI ÖDE
              </h2>
              <span className="text-[15px] font-bold text-[#212529] font-mono">
                ₺{Number(selectedItemsSum || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {/* Filter Pill: Ödenmemiş Olanlar */}
            <div className="flex justify-center my-2.5">
              <span className="bg-[#e9ecef] dark:bg-slate-800 text-[#495057] dark:text-slate-300 px-5 py-1 rounded-full text-xs font-semibold shadow-2xs">
                Ödenmemiş Olanlar
              </span>
            </div>

            {/* Scrollable Products List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1.5 custom-scrollbar">
              {(order.items || []).map((it) => {
                const isSelected = it.id ? selectedItemIds.includes(it.id) : false;
                const paidAmt = (it.id && itemPaidMap[it.id]) || 0;
                const itPrice = Number(it.total_price || 0);
                const remainingAmt = Math.max(0, itPrice - paidAmt);

                return (
                  <div
                    key={it.id || Math.random()}
                    onClick={() => handleToggleItem(it.id)}
                    className={`py-2 px-3 rounded-xl border transition cursor-pointer select-none ${
                      isSelected 
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 shadow-2xs' 
                        : 'border-transparent hover:border-gray-200 dark:hover:border-slate-700 hover:bg-gray-50/80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {/* Top Row: Qty - Name and Price + Hand icon */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 truncate pr-2">
                        <span className="text-[13px] font-bold text-[#212529] dark:text-slate-200 truncate">
                          {Number.isInteger(Number(it.quantity)) ? `${it.quantity} Adet` : `${Number(Number(it.quantity || 0).toFixed(3))} Kg (${Math.round(Number(it.quantity || 0) * 1000)} gr)`} - {(it.product_name || '').toUpperCase()}
                          {it.variant_name && <span className="text-gray-500 text-xs ml-1 font-normal">({it.variant_name})</span>}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 shrink-0" title="Siparişi Giren Personel">
                          👤 {it.added_by || order.waiter_name || 'Garson'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[13px] font-bold text-[#212529] dark:text-slate-200 font-mono">
                          ₺{Number(itPrice || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                        </span>
                        <TouchHandIcon active={isSelected} />
                      </div>
                    </div>

                    {/* Bottom Row: Ödenen & Kalan */}
                    <div className="text-[11px] text-gray-500 font-medium mt-0.5">
                      Ödenen: ₺{Number(paidAmt || 0).toFixed(2)}  ·  Kalan: ₺{Number(remainingAmt || 0).toFixed(2)}
                    </div>

                    {/* Ürün İndirimi Göstergesi ve İptal Butonu */}
                    {Boolean(it.discount_amount && it.discount_amount > 0) && (
                      <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-dashed border-amber-200 dark:border-amber-800/60">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[11px]">
                          🏷️ İndirim: -₺{(it.discount_amount || 0).toFixed(2)} {it.discount_rate ? `(%${it.discount_rate})` : ''}
                        </span>
                        {it.id && canDiscount && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveItemDiscount(it.id!);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-300 hover:text-white bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-600 px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-700 transition shadow-2xs"
                            title="Bu ürünün indirimini kaldır"
                          >
                            ✕ İndirimi İptal Et
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Action Buttons */}
          <div className={`grid ${canDiscount ? 'grid-cols-2' : 'grid-cols-1'} gap-3 pt-3 mt-2 border-t border-gray-100 dark:border-slate-800`}>
            <button
              onClick={() => {
                sound.beep();
                setIsSplitNModalOpen(true);
              }}
              className="bg-[#f4f5f7] dark:bg-slate-800 hover:bg-[#eaecef] dark:hover:bg-slate-700 text-[#338d35] dark:text-emerald-400 font-bold text-xs py-2.5 px-2 rounded-xl border border-gray-200/80 dark:border-slate-700 shadow-2xs transition cursor-pointer text-center"
            >
              Ürün Bazlı 1/n
            </button>
            {canDiscount && (
              <button
                onClick={() => {
                  sound.beep();
                  setIsDiscountModalOpen(true);
                }}
                className="bg-[#f4f5f7] dark:bg-slate-800 hover:bg-[#eaecef] dark:hover:bg-slate-700 text-amber-700 dark:text-amber-400 font-bold text-xs py-2.5 px-2 rounded-xl border border-gray-200/80 dark:border-slate-700 shadow-2xs transition cursor-pointer text-center"
              >
                Ürün Bazlı İndirim
              </button>
            )}
          </div>
        </section>

        {/* ================= COLUMN 2: TOPLAM & NUMPAD (Center: 5 cols) ================= */}
        <section className="md:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xs p-4 flex flex-col gap-2.5 transition-colors">
          {/* Top Header: TOPLAM & Tahsilat Geçmişi & Total Amount */}
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2">
                <span>HESAP & ÖDEME</span>
              </h2>
              {order.payments && order.payments.length > 0 && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/80">
                  {order.payments.length} Tahsilat
                </span>
              )}
            </div>

            {/* Üçlü Finansal Özet Kartı: Toplam Tutar, Ödenen, Kalan Bakiye */}
            <div className="grid grid-cols-3 gap-2 text-center select-none">
              <div className="bg-gray-50 dark:bg-slate-800/80 p-2 rounded-xl border border-gray-200/70 dark:border-slate-700">
                <div className="text-[10px] text-gray-500 dark:text-slate-400 font-bold uppercase tracking-wider">Toplam</div>
                <div className="text-xs sm:text-sm font-black text-gray-900 dark:text-slate-100 font-mono">
                  ₺{Number(order.grand_total || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className="bg-emerald-50/70 dark:bg-emerald-950/40 p-2 rounded-xl border border-emerald-200/60 dark:border-emerald-800/50">
                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider">Ödenen</div>
                <div className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono">
                  ₺{Number(order.paid_total || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className={`p-2 rounded-xl border ${
                Number(order.remaining_total || 0) > 0.01
                  ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200/70 dark:border-rose-800/60'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/60 dark:border-emerald-800/50'
              }`}>
                <div className={`text-[10px] font-bold uppercase tracking-wider ${
                  Number(order.remaining_total || 0) > 0.01
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}>
                  Kalan Borç
                </div>
                <div className={`text-xs sm:text-sm font-black font-mono ${
                  Number(order.remaining_total || 0) > 0.01
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}>
                  ₺{Number(order.remaining_total || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {/* Tahsilat Geçmişi: Hesap & Ödeme'nin hemen altında sıralanır */}
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 transition-colors">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <div className="flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Tahsilat Geçmişi</span>
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold font-mono">
                  {order.payments && order.payments.length > 0 ? `${order.payments.length} İşlem (₺${(order.paid_total || 0).toFixed(2)})` : 'Kayıt Yok'}
                </span>
              </div>

              {order.payments && order.payments.length > 0 ? (
                <div className="mt-1.5 space-y-1 max-h-24 overflow-y-auto custom-scrollbar pr-0.5">
                  {order.payments.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between py-1 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-200 text-[11px]">
                          {getMethodLabel(p.method)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {p.created_at ? new Date(p.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : 'Az önce'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-xs">
                          ₺{Number(p.amount || 0).toFixed(2)}
                        </span>
                        {p.id && (
                          <button
                            type="button"
                            onClick={() => handleDeletePayment(p.id!, p.amount)}
                            disabled={loading}
                            className="p-1 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer active:scale-95 disabled:opacity-50"
                            title="Bu tahsilatı sil"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 dark:text-slate-500 py-0.5 text-center font-medium">
                  Bu masaya ait henüz bir tahsilat kaydı bulunmamaktadır.
                </div>
              )}
            </div>

            {/* Ödenecek Tutar Giriş ve Gösterge Alanı + Bitişik Hızlı Banknot Butonları */}
            <div className="bg-slate-50 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 rounded-2xl p-3 shadow-xs border border-slate-200/90 dark:border-slate-800 space-y-2 transition-colors">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 font-semibold">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="font-bold text-slate-800 dark:text-slate-200">Ödenecek Tutar (Klavyeden Yazılabilir):</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      sound.beep();
                      setPayAmount('0.00');
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-medium transition cursor-pointer shadow-2xs"
                    title="Tutarı sıfırla"
                  >
                    Temizle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sound.beep();
                      setSelectedItemIds([]);
                      setPayAmount(Number(order.remaining_total || 0).toFixed(2));
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold transition cursor-pointer shadow-xs"
                    title="Kalan borcun tamamını yaz"
                  >
                    Tümü (₺{Number(order.remaining_total || 0).toFixed(2)})
                  </button>
                </div>
              </div>

              {/* Klavyeden doğrudan yazılabilen İnteraktif Giriş Kutusu */}
              <div className="relative flex items-center bg-white dark:bg-slate-950 rounded-xl px-3.5 py-1.5 border-2 border-slate-200 dark:border-slate-700/80 focus-within:border-emerald-500 dark:focus-within:border-emerald-500 focus-within:ring-3 focus-within:ring-emerald-500/20 shadow-inner transition">
                <span className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 mr-2 select-none">₺</span>
                <input
                  id="checkout-pay-input"
                  type="text"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9.]/g, '');
                    const rem = order?.remaining_total || 0;
                    const num = parseFloat(val);
                    if (selectedMethod !== 'cash' && !isNaN(num) && num > rem + 0.001) {
                      sound.warning();
                      setPayAmount(rem.toFixed(2));
                      return;
                    }
                    setPayAmount(val || '0.00');
                  }}
                  onFocus={(e) => {
                    if (payAmount === '0.00' || payAmount === '0') {
                      setPayAmount('');
                    } else {
                      e.target.select();
                    }
                  }}
                  onBlur={() => {
                    if (!payAmount || payAmount === '.') {
                      setPayAmount(Number(order.remaining_total || 0) > 0 ? Number(order.remaining_total || 0).toFixed(2) : '0.00');
                    }
                  }}
                  className="w-full bg-transparent text-right text-2xl sm:text-3xl font-black font-mono text-slate-900 dark:text-white focus:outline-none tracking-tight"
                  placeholder="0.00"
                />
              </div>

              {/* Akıllı Durum Rozeti */}
              {(() => {
                const numPay = parseFloat(payAmount) || 0;
                const rem = order.remaining_total || 0;
                const diff = roundTo2(numPay - rem);

                function roundTo2(n: number) {
                  return Math.round(n * 100) / 100;
                }

                if (rem <= 0.05) {
                  return (
                    <div className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700/80 rounded-lg px-2.5 py-1 text-center font-bold flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Hesap tamamen ödendi — "Öde ve Kapat" ile masayı kapatabilirsiniz.</span>
                    </div>
                  );
                }

                if (numPay <= 0) {
                  return (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 rounded-lg px-2.5 py-1 text-center font-bold flex items-center justify-center gap-1.5">
                      <span>⚠️ Lütfen ödenecek bir tutar giriniz.</span>
                    </div>
                  );
                }

                if (diff < -0.05) {
                  return (
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800/80 rounded-lg px-2.5 py-1 text-center font-bold flex items-center justify-between">
                      <span className="font-bold">⚠️ Kısmi Ödeme (Masa Açık Kalır)</span>
                      <span className="font-mono font-black">Kalan Borç: ₺{Math.abs(diff).toFixed(2)}</span>
                    </div>
                  );
                }

                if (Math.abs(diff) <= 0.05) {
                  return (
                    <div className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700/80 rounded-lg px-2.5 py-1 text-center font-bold flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Tam Ödeme: Bu işlemle masa hesabı tamamen kapanacaktır.</span>
                    </div>
                  );
                }

                return (
                  <div className="text-[11px] text-cyan-800 dark:text-cyan-200 bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-300 dark:border-cyan-700/80 rounded-lg px-2.5 py-1 text-center font-bold flex items-center justify-between">
                    <span className="font-bold">💵 Para Üstü Verilecek:</span>
                    <span className="font-mono text-sm text-cyan-700 dark:text-cyan-300 font-black">₺{diff.toFixed(2)}</span>
                  </div>
                );
              })()}

              {/* Hızlı Tutar ve Banknot Butonları: Boşluksuz alta yapışık */}
              <div className="grid grid-cols-5 gap-1.5 pt-1.5 border-t border-slate-200/80 dark:border-slate-800/80 text-xs font-bold">
                {[
                  { label: '₺50', val: 50 },
                  { label: '₺100', val: 100 },
                  { label: '₺200', val: 200 },
                  { label: '1/2', fn: () => (Number(order.remaining_total || 0) / 2).toFixed(2) },
                  { label: 'Kalan', fn: () => Number(order.remaining_total || 0).toFixed(2) }
                ].map((btn, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      sound.beep();
                      if (btn.fn) {
                        setPayAmount(btn.fn());
                      } else if (btn.val) {
                        setPayAmount(Number(btn.val || 0).toFixed(2));
                      }
                    }}
                    className="py-1.5 px-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-100 border border-gray-200 dark:border-slate-700 transition active:scale-95 text-center cursor-pointer font-mono text-[11px] font-extrabold shadow-2xs"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Numeric Keypad Table Grid (Kompakt ve Dengeli Boyut) */}
          <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-2xs mt-0.5">
            {/* Row 1: 7 | 8 | 9 | Tüm */}
            <div className="grid grid-cols-4 border-b border-gray-200 dark:border-slate-800">
              {['7', '8', '9', 'Tüm'].map((k) => (
                <button
                  key={k}
                  onClick={() => handleNumpad(k)}
                  className="h-10 sm:h-11 flex items-center justify-center bg-white dark:bg-slate-800/90 hover:bg-gray-50 dark:hover:bg-slate-700/80 active:bg-gray-100 dark:active:bg-slate-700 border-r border-gray-200 dark:border-slate-800 last:border-r-0 text-center font-bold text-base sm:text-lg text-gray-800 dark:text-slate-100 transition cursor-pointer"
                >
                  {k === 'Tüm' ? <span className="text-xs sm:text-sm font-bold text-gray-700 dark:text-slate-300">Tüm</span> : k}
                </button>
              ))}
            </div>

            {/* Row 2: 4 | 5 | 6 | 1/n */}
            <div className="grid grid-cols-4 border-b border-gray-200 dark:border-slate-800">
              {['4', '5', '6', '1/n'].map((k) => (
                <button
                  key={k}
                  onClick={() => handleNumpad(k)}
                  className="h-10 sm:h-11 flex items-center justify-center bg-white dark:bg-slate-800/90 hover:bg-gray-50 dark:hover:bg-slate-700/80 active:bg-gray-100 dark:active:bg-slate-700 border-r border-gray-200 dark:border-slate-800 last:border-r-0 text-center font-bold text-base sm:text-lg text-gray-800 dark:text-slate-100 transition cursor-pointer"
                >
                  {k === '1/n' ? <span className="text-xs sm:text-sm font-bold text-gray-700 dark:text-slate-300">1/n</span> : k}
                </button>
              ))}
            </div>

            {/* Row 3: 1 | 2 | 3 | İndirim */}
            <div className="grid grid-cols-4 border-b border-gray-200 dark:border-slate-800">
              {['1', '2', '3', canDiscount ? 'İndirim' : ''].map((k, idx) => (
                <button
                  key={idx}
                  onClick={() => k && handleNumpad(k)}
                  disabled={!k}
                  className="h-10 sm:h-11 flex items-center justify-center bg-white dark:bg-slate-800/90 hover:bg-gray-50 dark:hover:bg-slate-700/80 active:bg-gray-100 dark:active:bg-slate-700 border-r border-gray-200 dark:border-slate-800 last:border-r-0 text-center font-bold text-base sm:text-lg text-gray-800 dark:text-slate-100 transition cursor-pointer disabled:cursor-default"
                >
                  {k === 'İndirim' ? <span className="text-xs sm:text-sm font-bold text-gray-700 dark:text-slate-300">İndirim</span> : k}
                </button>
              ))}
            </div>

            {/* Row 4: . | 0 | ← | Empty */}
            <div className="grid grid-cols-4">
              {['.', '0', '←', ''].map((k, idx) => (
                <button
                  key={idx}
                  onClick={() => k && handleNumpad(k)}
                  disabled={!k}
                  className={`h-10 sm:h-11 flex items-center justify-center bg-white dark:bg-slate-800/90 hover:bg-gray-50 dark:hover:bg-slate-700/80 active:bg-gray-100 dark:active:bg-slate-700 border-r border-gray-200 dark:border-slate-800 last:border-r-0 text-center font-bold text-base sm:text-lg text-gray-800 dark:text-slate-100 transition ${
                    k ? 'cursor-pointer' : 'cursor-default bg-gray-50/50 dark:bg-slate-900/40'
                  }`}
                >
                  {k === '←' ? <span className="text-lg font-bold">←</span> : k}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ================= COLUMN 3: ÖDEME TİPLERİ (Right: 3 cols) ================= */}
        <section className="md:col-span-3 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xs p-5 flex flex-col justify-between transition-colors">
          <div>
            {/* Tab Bar: Ödeme Tipleri & Bahşiş ekle */}
            <div className="flex border-b border-gray-200 dark:border-slate-800">
              <button
                onClick={() => { sound.beep(); setActiveRightTab('methods'); }}
                className={`pb-2.5 px-3 text-sm font-bold transition cursor-pointer relative ${
                  activeRightTab === 'methods'
                    ? 'text-[#338d35] dark:text-emerald-400'
                    : 'text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-slate-200'
                }`}
              >
                <span>Ödeme Tipleri</span>
                {activeRightTab === 'methods' && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#338d35] dark:bg-emerald-400" />
                )}
              </button>

              {canAddTip && (
                <button
                  onClick={() => { sound.beep(); setActiveRightTab('tip'); }}
                  className={`pb-2.5 px-3 text-sm font-semibold transition cursor-pointer relative ${
                    activeRightTab === 'tip'
                      ? 'text-[#338d35] dark:text-emerald-400 font-bold'
                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span>Bahşiş ekle</span>
                  {activeRightTab === 'tip' && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#338d35] dark:bg-emerald-400" />
                  )}
                </button>
              )}
            </div>

            {/* TAB CONTENT 1: Ödeme Tipleri Tiles (Dinamik Ayarlardan) */}
            {activeRightTab === 'methods' && (
              <div className="pt-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {availablePaymentMethods
                    .filter((m) => m.id !== 'open_account' || canOpenAccount)
                    .map((pm) => {
                      const isActive = selectedMethod === pm.id;
                      return (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => {
                            sound.beep();
                            setSelectedMethod(pm.id);
                          }}
                          className={`relative border rounded-xl p-4 bg-white dark:bg-slate-800/80 transition active:scale-95 cursor-pointer flex flex-col items-center justify-center gap-2 group ${
                            isActive
                              ? 'border-2 border-[#338d35] shadow-sm bg-emerald-50 dark:bg-emerald-950/40 ring-2 ring-emerald-500/20'
                              : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600'
                          }`}
                        >
                          {isActive && (
                            <span className="absolute top-2 right-2 w-5 h-5 bg-[#338d35] text-white rounded-full flex items-center justify-center text-[10px] font-bold shadow-2xs">
                              ✓
                            </span>
                          )}
                          {pm.id === 'cash' ? (
                            <CashStackIcon />
                          ) : pm.id === 'credit_card' ? (
                            <CreditCardLogosIcon />
                          ) : pm.id === 'open_account' ? (
                            <OpenAccountHandshakeIcon />
                          ) : (
                            <div
                              className="w-11 h-11 rounded-full flex items-center justify-center text-2xl shadow-xs bg-slate-100 dark:bg-slate-700"
                              style={pm.color ? { backgroundColor: `${pm.color}20`, color: pm.color } : undefined}
                            >
                              {pm.icon || '💳'}
                            </div>
                          )}
                          <span className={`font-bold text-xs sm:text-sm text-center transition ${
                            isActive ? 'text-[#338d35] dark:text-emerald-400' : 'text-[#212529] dark:text-slate-200'
                          }`}>
                            {pm.name}
                          </span>
                        </button>
                      );
                    })}
                </div>

                {/* Info pill about selected method + Direct Action Buttons */}
                <div className="bg-gray-50 dark:bg-slate-800/50 border border-gray-200/80 dark:border-slate-700 rounded-xl p-3 text-center text-xs text-gray-600 dark:text-slate-300 font-medium space-y-2.5">
                  <div>
                    Seçili Yöntem: <span className="font-bold text-[#338d35] dark:text-emerald-400">
                      {getMethodLabel(selectedMethod)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      onClick={() => handleProcessPayment(selectedMethod, false, true)}
                      disabled={loading}
                      className="w-full py-3 px-3 rounded-xl bg-[#27ae60] hover:bg-[#219653] text-white font-extrabold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                    >
                      <Save className="w-4 h-4" />
                      <span>ÖDE VE KAPAT (₺{payAmount})</span>
                    </button>
                    <button
                      onClick={() => handleProcessPayment(selectedMethod, true, true)}
                      disabled={loading}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#338d35] hover:bg-[#28702a] text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>ÖDE, YAZDIR VE KAPAT</span>
                    </button>

                    {/* Eksik Tutar Durumunda Kısmi Tahsilat Butonu */}
                    {parseFloat(payAmount) > 0 && parseFloat(payAmount) < order.remaining_total - 0.05 && (
                      <button
                        onClick={() => handleProcessPayment(selectedMethod, false, false)}
                        disabled={loading}
                        className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 animate-fadeIn"
                      >
                        <span>ARA TAHSİLAT AL (MASA AÇIK KALIR)</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB CONTENT 2: Bahşiş Ekle */}
            {activeRightTab === 'tip' && (
              <div className="pt-5 space-y-4">
                <span className="text-xs text-gray-500 dark:text-slate-400 font-semibold block">Hızlı Bahşiş Oranı:</span>
                <div className="grid grid-cols-2 gap-2">
                  {[5, 10, 15, 20].map((pct) => {
                    const tipVal = (order.remaining_total * pct) / 100;
                    return (
                      <button
                        key={pct}
                        onClick={() => {
                          sound.beep();
                          setTipAmount(tipVal);
                          setActiveRightTab('methods');
                          setStatusNotice(`%${pct} Bahşiş (₺${tipVal.toFixed(2)}) eklendi.`);
                          setTimeout(() => setStatusNotice(null), 3000);
                        }}
                        className="py-2.5 px-3 rounded-xl bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-800 dark:text-slate-100 transition cursor-pointer"
                      >
                        %{pct} (₺{tipVal.toFixed(2)})
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-gray-100 dark:border-slate-800">
                  <label className="text-xs text-gray-500 dark:text-slate-400 font-semibold mb-1 block">Özel Bahşiş Tutarı (₺):</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      placeholder="0.00"
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setTipAmount(val);
                      }}
                      className="flex-1 bg-white dark:bg-slate-950 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-slate-100 rounded-xl px-3 py-2 text-sm font-bold font-mono focus:outline-none focus:border-brand-500"
                    />
                    <button
                      onClick={() => {
                        sound.beep();
                        setActiveRightTab('methods');
                        setStatusNotice(`₺${tipAmount.toFixed(2)} bahşiş ödeme kaydına eklendi.`);
                        setTimeout(() => setStatusNotice(null), 3000);
                      }}
                      className="px-4 py-2 bg-brand-600 hover:bg-[#28702a] text-white rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      Ekle
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* ================= MODAL 2: 1/n HESAP BÖLME ================= */}
      {isSplitNModalOpen && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
              <span className="font-bold text-base text-gray-800 dark:text-slate-100">Hesabı Böl (1/n)</span>
              <button 
                onClick={() => setIsSplitNModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 p-1 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-gray-600 dark:text-slate-400 text-center">
              Kaç kişi arasında eşit bölünsün?
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[2, 3, 4, 5, 6, 8].map((n) => (
                <button
                  key={n}
                  onClick={() => handleApplySplitN(n)}
                  className="p-3 bg-gray-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-400 dark:hover:border-emerald-600 hover:text-[#338d35] dark:hover:text-emerald-400 rounded-xl border border-gray-200 dark:border-slate-700 text-center font-bold text-sm text-gray-800 dark:text-slate-100 transition cursor-pointer"
                >
                  {n} Kişi
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 3: İNDİRİM UYGULAMA ================= */}
      {isDiscountModalOpen && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
              <div>
                <span className="font-bold text-base text-gray-800 dark:text-slate-100 block">
                  {selectedItemIds.length > 0 ? `Ürün İndirimi (${selectedItemIds.length} Ürün Seçili)` : 'Masa İndirimi'}
                </span>
                <span className="text-xs text-gray-500 dark:text-slate-400">
                  {selectedItemIds.length > 0 ? 'İndirim sadece seçtiğiniz ürün(ler)e uygulanacaktır.' : 'Sol listeden ürün seçerek ürün bazlı indirim yapabilirsiniz.'}
                </span>
              </div>
              <button 
                onClick={() => setIsDiscountModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 p-1 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex bg-gray-100 dark:bg-slate-800 p-1 rounded-xl">
              <button
                onClick={() => setDiscountType('percentage')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  discountType === 'percentage' ? 'bg-white dark:bg-slate-700 text-brand-600 dark:text-emerald-400 shadow-2xs' : 'text-gray-600 dark:text-slate-300'
                }`}
              >
                Yüzde (%)
              </button>
              <button
                onClick={() => setDiscountType('fixed')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  discountType === 'fixed' ? 'bg-white dark:bg-slate-700 text-brand-600 dark:text-emerald-400 shadow-2xs' : 'text-gray-600 dark:text-slate-300'
                }`}
              >
                Tutar (₺)
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1 block">
                {discountType === 'percentage' ? 'İndirim Oranı (%):' : 'İndirim Tutarı (₺):'}
              </label>
              <input
                type="number"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-slate-100 rounded-xl p-2.5 text-lg font-bold font-mono text-center focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setIsDiscountModalOpen(false)}
                className="py-2.5 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                onClick={handleApplyDiscount}
                className="py-2.5 bg-[#338d35] hover:bg-[#28702a] text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                İndirimi Uygula
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 4: FİZİKSEL ADİSYON YAZICISI SEÇİMİ ================= */}
      {isCheckoutPrinterModalOpen && pendingPrintPayment && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <Printer className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-800 dark:text-slate-100">Adisyon Yazıcısı Seç</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Seçili Adisyon yazıcısına erişilemediği için kullanılabilen tüm yazıcılar listelenmiştir:</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsCheckoutPrinterModalOpen(false);
                  setPendingPrintPayment(null);
                }}
                className="text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 p-1 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl px-3 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={savePrinterAsDefault}
                onChange={(e) => setSavePrinterAsDefault(e.target.checked)}
                className="rounded border-gray-300 dark:border-slate-600 text-[#338d35] focus:ring-[#338d35]"
              />
              <span>Seçilen yazıcıyı varsayılan Adisyon yazıcısı olarak kaydet</span>
            </label>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {availablePhysicalPrinters.map((prKey) => {
                const [ipPart, namePart] = prKey.includes('::') ? prKey.split('::', 2) : ['', prKey];
                return (
                  <button
                    key={prKey}
                    type="button"
                    onClick={async () => {
                      const pending = pendingPrintPayment;
                      setIsCheckoutPrinterModalOpen(false);
                      setPendingPrintPayment(null);
                      if (savePrinterAsDefault) {
                        await localHardware.setPrinterAsDefaultAdisyon(prKey);
                      }
                      await handleProcessPayment(pending.method, true, pending.shouldCloseTable, [prKey]);
                    }}
                    className="w-full p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:border-[#338d35] dark:hover:border-emerald-500 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 transition flex items-center justify-between text-left cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-bold text-gray-800 dark:text-slate-100">{namePart}</div>
                      {ipPart && <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">IP: {ipPart} • Çevrimiçi</div>}
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-[#338d35] text-white text-xs font-bold">
                      Seç & Yazdır
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
