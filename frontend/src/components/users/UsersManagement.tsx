import React, { useState, useEffect } from 'react';
import { 
  Users, UserPlus, Search, Edit3, Trash2, Key, 
  CheckCircle2, XCircle, AlertTriangle, Shield, Phone, Mail, MoreVertical, 
  Eye, EyeOff, ChevronDown, ChevronUp, X, Lock
} from 'lucide-react';
import { StaffUser } from '../../types';
import { sound } from '../../services/sound';
import { StaffShiftAndTipPanels } from './StaffShiftAndTipPanels';

interface UsersManagementProps {
  currentUser: StaffUser | null;
  onStaffUpdated?: () => void;
}

interface ExtendedStaffUser extends StaffUser {
  email?: string;
  phone?: string;
  last_login?: string;
  created_at?: string;
}

const initialStaff: ExtendedStaffUser[] = [];

import { api } from '../../services/api';

export const UsersManagement: React.FC<UsersManagementProps> = ({ currentUser, onStaffUpdated }) => {
  const [users, setUsers] = useState<ExtendedStaffUser[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [userSubTab, setUserSubTab] = useState<'staff' | 'shifts' | 'tips'>('staff');
  const [showPins, setShowPins] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Add / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<ExtendedStaffUser | null>(null);

  // Custom Role Dropdown State in Modal
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState<boolean>(false);

  // Form State
  const [formName, setFormName] = useState<string>('');
  const [formUsername, setFormUsername] = useState<string>('');
  const [formPassword, setFormPassword] = useState<string>('');
  const [formEmail, setFormEmail] = useState<string>('');
  const [formPhone, setFormPhone] = useState<string>('');
  const [formRole, setFormRole] = useState<'waiter' | 'kitchen' | 'chef' | 'courier' | 'cashier' | 'manager' | 'call_center' | 'technical'>('manager');
  const [formPin, setFormPin] = useState<string>('');
  const [formActive, setFormActive] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    loadStaffUsers();
  }, []);

  const loadStaffUsers = async () => {
    setLoading(true);
    try {
      const data = await api.getStaffList();
      if (data && data.length > 0) {
        setUsers(data);
      } else {
        setUsers(initialStaff);
      }
    } catch (err) {
      console.warn('Failed to load staff list from backend:', err);
      setUsers(initialStaff);
    } finally {
      setLoading(false);
    }
  };

  const roleOptions = [
    { id: 'waiter', label: 'Garson' },
    { id: 'kitchen', label: 'Mutfak / Şef' },
    { id: 'courier', label: 'Kurye' },
    { id: 'cashier', label: 'Kasa / Kasiyer' },
    { id: 'manager', label: 'Müdür / Yönetici' },
    { id: 'call_center', label: 'Çağrı Merkezi', isUpgrade: true },
    { id: 'technical', label: 'Teknik', subtext: '( Yazıcı kullanımı için gerekli olup, kullanıcı limitinize dahil değildir )' }
  ];

  const handleOpenAdd = () => {
    setEditingUser(null);
    setFormName('');
    setFormUsername('');
    setFormPassword('');
    setFormEmail('');
    setFormPhone('');
    setFormRole('waiter');
    setFormPin('');
    setFormActive(true);
    setIsRoleDropdownOpen(false);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (u: ExtendedStaffUser) => {
    setEditingUser(u);
    setFormName(u.name);
    setFormUsername(u.username || '');
    setFormPassword('');
    setFormEmail(u.email || '');
    setFormPhone(u.phone || '');
    setFormRole((u.role as any) || 'manager');
    setFormPin(u.pin_code || '');
    setFormActive(u.is_active);
    setIsRoleDropdownOpen(false);
    setIsModalOpen(true);
  };

  const isManagerRole = (role?: string) => {
    if (!role) return false;
    const r = role.toLowerCase().trim();
    return ['manager', 'admin', 'superadmin', 'müdür', 'mudur', 'yönetici', 'yonetici'].includes(r);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    sound.beep();
    setSaving(true);
    try {
      if (editingUser) {
        if (isManagerRole(editingUser.role)) {
          if (!isManagerRole(formRole)) {
            showToast('Yönetici hesabının yetki grubu değiştirilemez!', 'error');
            sound.warning();
            return;
          }
          if (!formActive) {
            showToast('Yönetici hesabı pasife alınamaz!', 'error');
            sound.warning();
            return;
          }
        }
        const trimmedPin = formPin.trim();
        const pinChanged = trimmedPin !== '' && trimmedPin !== (editingUser.pin_code || '').trim();
        await api.updateStaff(editingUser.id, {
          name: formName,
          username: formUsername.trim() || undefined,
          password: formPassword.trim() || undefined,
          role: formRole,
          pin_code: pinChanged ? trimmedPin : undefined,
          is_active: formActive
        });
        showToast('Kullanıcı bilgileri ve giriş yetkileri başarıyla güncellendi.', 'success');
      } else {
        if (!formPassword.trim() && !formPin.trim()) {
          showToast('Yeni kullanıcı için en az bir parola veya 4 haneli PIN kodu giriniz.', 'error');
          sound.warning();
          return;
        }
        await api.createStaff({
          name: formName,
          username: formUsername.trim() || undefined,
          password: formPassword.trim() || undefined,
          role: formRole,
          pin_code: formPin.trim() || undefined,
          is_active: formActive
        });
        showToast('Yeni kullanıcı başarıyla oluşturuldu.', 'success');
      }
      await loadStaffUsers();
      onStaffUpdated?.();
      setIsModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Kullanıcı kaydedilemedi.', 'error');
      sound.warning();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async (id: number) => {
    const target = users.find(u => u.id === id);
    if (target && isManagerRole(target.role)) {
      showToast('Yönetici (Müdür / Admin) hesabı sistem güvenliği gereği hiçbir şekilde silinemez!', 'error');
      sound.warning();
      return;
    }
    if (confirm('Bu kullanıcıyı silmek istediğinize emin misiniz?')) {
      sound.beep();
      try {
        await api.deleteStaff(id);
        showToast('Kullanıcı başarıyla silindi.', 'success');
        await loadStaffUsers();
        onStaffUpdated?.();
        setIsModalOpen(false);
      } catch (err: any) {
        showToast(err.message || 'Kullanıcı silinemedi.', 'error');
        sound.warning();
      }
    }
  };

  const togglePinVisibility = (id: number) => {
    setShowPins(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredUsers = users.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.email && u.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.phone && u.phone.includes(searchQuery));
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const getRoleLabel = (role: string) => {
    const match = roleOptions.find(r => r.id === role);
    return match ? match.label : role;
  };

  /**
   * Formats `last_login_at` safely whether backend returns TR `DD.MM.YYYY HH:mm`
   * or an ISO timestamp, preventing `"Invalid Date"` in the staff table.
   */
  const formatLastLogin = (u: ExtendedStaffUser): string => {
    const raw = u.last_login_at;
    if (!raw) return u.last_login || 'Henüz giriş yok';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (/^\d{2}\.\d{2}\.\d{4}(\s+\d{2}:\d{2})?/.test(trimmed)) {
        return trimmed;
      }
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      }
      return trimmed;
    }
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) {
      return parsed.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    }
    return u.last_login || 'Henüz giriş yok';
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'manager':
        return <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-brand-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-xs font-black">Müdür / Yönetici</span>;
      case 'cashier':
        return <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 text-xs font-black">Kasa / Kasiyer</span>;
      case 'waiter':
        return <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-xs font-black">Garson</span>;
      case 'kitchen':
      case 'chef':
        return <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-xs font-black">Mutfak / Şef</span>;
      case 'courier':
        return <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400 text-xs font-black">Kurye</span>;
      default:
        return <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 text-xs font-bold">{role}</span>;
    }
  };

  return (
    <div className="flex-1 min-h-full overflow-y-auto p-3 sm:p-6 pb-28 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none animate-fadeIn font-sans transition-colors duration-200 space-y-4 sm:space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-bold shadow-lg transition-all animate-slideDown ${
          toast.type === 'success' 
            ? 'bg-emerald-600/95 text-white border border-emerald-500' 
            : 'bg-rose-600/95 text-white border border-rose-500'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">Kullanıcılar & Personel Yönetimi</h1>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-xs font-bold">
              {users.length} Kullanıcı
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Sisteme giriş yapabilen personelleri, rollerini ve hızlı PIN kodlarını buradan yönetebilirsiniz.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2.5 rounded-xl bg-[#338d35] hover:bg-[#28702a] text-white font-black text-xs shadow-md transition flex items-center gap-2"
        >
          <UserPlus className="w-4 h-4" />
          <span>Yeni Kullanıcı Ekle</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-sm">
        <div className="relative flex-1 min-w-[180px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="İsim, e-posta veya telefon ile ara..."
            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-brand-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-500">Rol Filtresi:</span>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-bold focus:outline-none"
          >
            <option value="all">Tüm Roller</option>
            <option value="manager">Müdür / Yönetici</option>
            <option value="cashier">Kasa / Kasiyer</option>
            <option value="waiter">Garson</option>
            <option value="kitchen">Mutfak / Şef</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-12 bg-slate-50 dark:bg-slate-800/60 p-4 border-b border-slate-200 dark:border-slate-800 text-xs font-black text-slate-700 dark:text-slate-300 uppercase">
            <div className="col-span-4">Personel / Kullanıcı Adı</div>
            <div className="col-span-2">Rol</div>
            <div className="col-span-2">Hızlı PIN</div>
            <div className="col-span-2">Son Giriş</div>
            <div className="col-span-2 text-right">İşlemler</div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredUsers.map((u) => {
              const isPinVisible = showPins[u.id];
              const lastLoginDisplay = formatLastLogin(u);
              return (
                <div key={u.id} className="grid grid-cols-12 p-4 items-center text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                  {/* User Info */}
                  <div className="col-span-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-brand-500/15 to-orange-500/15 text-brand-600 dark:text-emerald-400 font-black text-sm flex items-center justify-center border border-brand-500/20 flex-shrink-0">
                      {u.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="font-black text-sm text-slate-900 dark:text-white truncate flex items-center gap-2">
                        <span>{u.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {u.username ? `@${u.username}` : ''}{u.username && (u.email || u.phone) ? ' • ' : ''}{u.email || u.phone || (u.username ? '' : 'Aktif Personel Hesabı')}
                      </div>
                    </div>
                  </div>

                  {/* Role Badge */}
                  <div className="col-span-2">
                    {getRoleBadge(u.role)}
                  </div>

                  {/* Quick PIN */}
                  <div className="col-span-2 flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg">
                      {isPinVisible ? (u.pin_code || 'Gizli') : '● ● ● ●'}
                    </span>
                    <button
                      onClick={() => togglePinVisibility(u.id)}
                      className="p-1.5 min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                      title={isPinVisible ? 'Gizle' : 'Göster'}
                    >
                      {isPinVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Last Login */}
                  <div className="col-span-2 text-slate-500 font-medium">
                    {lastLoginDisplay}
                  </div>

                  {/* Actions */}
                  <div className="col-span-2 flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => handleOpenEdit(u)}
                      className="p-2 text-slate-500 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                      title="Düzenle"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {isManagerRole(u.role) ? (
                      <span
                        className="p-2 text-slate-400 dark:text-slate-600 cursor-not-allowed rounded-lg flex items-center justify-center"
                        title="Yönetici hesabı sistem güvenliği gereği hiçbir şekilde silinemez"
                      >
                        <Lock className="w-4 h-4" />
                      </span>
                    ) : (
                      <button
                        onClick={() => handleDeleteUser(u.id)}
                        className="p-2 text-slate-400 hover:text-brand-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                        title="Sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredUsers.length === 0 && (
              <div className="p-8 text-center text-slate-400 text-xs font-semibold">
                Arama kriterlerine uygun kullanıcı bulunamadı.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BonCore POS "Kullanıcı Güncelle / Ekle" Modalı */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 select-none animate-fadeIn font-sans">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setIsModalOpen(false)}
          />

          {/* Modal Container */}
          <div className="relative w-full max-w-lg max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-10 overflow-hidden text-slate-900 dark:text-slate-100 transition-all">
            {/* Header */}
            <div className="shrink-0 p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between">
              <div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {editingUser ? 'Kullanıcı Güncelle' : 'Kullanıcı Ekle'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {editingUser 
                    ? 'Personelin giriş bilgilerini, parolasını ve görev yetkisini güncelleyin' 
                    : 'Sisteme giriş yapacak yeni personelin bilgilerini giriniz'}
                </p>
              </div>

              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-brand-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleSaveUser} className="flex-1 min-h-0 flex flex-col text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto p-5 pt-4 space-y-3.5">
              {/* Field 1: Görev Seçiniz* */}
              <div className="relative">
                <label className="text-[11px] font-bold text-brand-600 block mb-1">
                  Görev / Yetki Grubu Seçiniz*
                </label>

                <div
                  onClick={() => {
                    if (editingUser && isManagerRole(editingUser.role)) {
                      showToast('Yönetici hesabının yetki grubu güvenlik nedeniyle değiştirilemez.', 'error');
                      return;
                    }
                    setIsRoleDropdownOpen(!isRoleDropdownOpen);
                  }}
                  className={`w-full pb-2 border-b-2 border-brand-600 flex items-center justify-between font-bold text-sm text-slate-900 dark:text-white ${
                    editingUser && isManagerRole(editingUser.role) ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {getRoleLabel(formRole)}
                    {editingUser && isManagerRole(editingUser.role) && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full">
                        <Lock className="w-3 h-3" /> Sabit Rol
                      </span>
                    )}
                  </span>
                  {editingUser && isManagerRole(editingUser.role) ? (
                    <Lock className="w-4 h-4 text-slate-400" />
                  ) : isRoleDropdownOpen ? (
                    <ChevronUp className="w-4 h-4 text-brand-600" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>

                {isRoleDropdownOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl py-1 z-30 divide-y divide-slate-100 dark:divide-slate-700 animate-fadeIn">
                    {roleOptions.map((opt) => {
                      const isSelected = formRole === opt.id;
                      return (
                        <div
                          key={opt.id}
                          onClick={() => {
                            sound.beep();
                            setFormRole(opt.id as any);
                            setIsRoleDropdownOpen(false);
                          }}
                          className={`p-3 cursor-pointer transition flex items-center justify-between ${
                            isSelected
                              ? 'bg-slate-200 dark:bg-slate-700 text-slate-950 dark:text-white font-bold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold">{opt.label}</span>
                            {opt.subtext && (
                              <span className="text-[10px] text-slate-400 font-normal">
                                {opt.subtext}
                              </span>
                            )}
                          </div>

                          {opt.isUpgrade && (
                            <span className="bg-[#338d35] text-white text-[9px] font-black px-1.5 py-0.5 rounded">
                              Pro
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Field 2: Ad Soyad & Kullanıcı Adı */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    Ad Soyad*
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Örn: Ahmet Yılmaz"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    Kullanıcı Adı (Opsiyonel)
                  </label>
                  <input
                    type="text"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder="Boşsa addan otomatik üretilir"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              {/* Field 3: Hızlı PIN Kodu & Parola */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    4 Haneli Hızlı PIN Kodu*
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={formPin}
                    onChange={(e) => setFormPin(e.target.value)}
                    placeholder={editingUser ? 'Değiştirmek için...' : '4 haneli PIN'}
                    required={!editingUser && !formPassword.trim()}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 font-mono text-slate-900 dark:text-white font-black text-sm tracking-widest focus:outline-none focus:border-brand-500"
                  />
                  <p className="text-[9px] text-slate-400 mt-1">POS ve sipariş onayı için kullanılır.</p>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    {editingUser ? 'Yeni Parola (Opsiyonel)' : 'Giriş Parolası (Opsiyonel)'}
                  </label>
                  <input
                    type="password"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder={editingUser ? 'Değiştirmek için...' : 'İsteğe bağlı'}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                  />
                  <p className="text-[9px] text-slate-400 mt-1">Web paneli girişi için şifre.</p>
                </div>
              </div>

              {/* Optional Contact Fields */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    E-posta
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="personel@boncorepos.com"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    Telefon Numarası
                  </label>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+90 532 000 00 00"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              </div>
              {/* Bottom Actions */}
              <div className="shrink-0 flex items-center justify-end gap-4 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
                {editingUser && !isManagerRole(editingUser.role) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteUser(editingUser.id)}
                    className="text-brand-600 hover:text-brand-700 font-bold text-xs transition mr-auto cursor-pointer"
                  >
                    Sil
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-slate-500 hover:text-slate-800 dark:hover:text-white font-bold text-xs cursor-pointer"
                >
                  İptal
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#338d35] to-emerald-600 hover:from-brand-500 hover:to-orange-500 disabled:opacity-50 text-white font-black text-xs shadow-md transition active:scale-95 cursor-pointer"
                >
                  {saving ? 'Kaydediliyor...' : editingUser ? 'Güncelle' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
