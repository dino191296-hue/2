import React, { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import {
  Wallet, PieChart, ListFilter, MessageSquarePlus, BarChart3, Settings,
  ChevronLeft, ChevronRight, Moon, Sun, Send, Trash2, Plus, LogOut, Copy,
  Pencil, Search, X
} from 'lucide-react';
import { isSupabaseConfigured, supabase, subscribeFamilyTransactions } from './lib/supabase';
import { computePeriodSummary } from './lib/finance';
import { formatVND, parseChatMessage, type ParsedItem } from './lib/parser';
import type { Category, MemberRole, Transaction, TransactionType } from './types/database';

type NavTab = 'home' | 'transactions' | 'chat' | 'reports' | 'settings';
type Scope = 'family' | 'husband' | 'wife';

interface MemberProfile {
  user_id: string;
  member_role: MemberRole;
  full_name: string;
  email: string;
}

interface FamilyInfo {
  id: string;
  name: string;
  invite_code: string;
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'OM-';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function formatShortVND(amount: number) {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1).replace('.', ',')} tr`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${n} ₫`;
}

function DonutCard({
  title,
  subtitle,
  color,
  income,
  expense,
  savings,
  savingsRate,
  isDark,
  onClick,
}: {
  title: string;
  subtitle: string;
  color: string;
  income: number;
  expense: number;
  savings: number;
  savingsRate: number;
  isDark: boolean;
  onClick: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const hasData = income > 0 || expense > 0;
    chartRef.current = new Chart(canvasRef.current, {
      type: 'doughnut',
      data: {
        labels: hasData ? ['Còn lại', 'Đã chi'] : ['Chưa có dữ liệu'],
        datasets: [
          {
            data: hasData ? [Math.max(0, savings), expense] : [1],
            backgroundColor: hasData ? [color, isDark ? '#334155' : '#e2e8f0'] : ['#cbd5e1'],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: { display: false },
          tooltip: { enabled: hasData },
        },
      },
    });
    return () => chartRef.current?.destroy();
  }, [income, expense, savings, color, isDark]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left w-full bg-white dark:bg-slate-900 rounded-2xl p-4 border-2 border-slate-200/80 dark:border-slate-800 hover:border-emerald-400 shadow-sm transition cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <h3 className="font-bold text-base">{title}</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800" style={{ color }}>
          {savingsRate}%
        </span>
      </div>
      <div className="relative h-44 w-full my-1">
        <canvas ref={canvasRef} />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] text-slate-500">Còn lại</span>
          <span className="text-sm font-extrabold" style={{ color: savings >= 0 ? color : '#e11d48' }}>
            {formatShortVND(savings)}
          </span>
        </div>
      </div>
      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1 text-xs">
        <div className="flex justify-between">
          <span className="text-slate-500">Tổng thu</span>
          <span className="font-semibold text-emerald-600">{formatVND(income)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Tổng chi</span>
          <span className="font-semibold text-rose-600">{formatVND(expense)}</span>
        </div>
        <div className="flex justify-between pt-1 border-t border-dashed border-slate-200 dark:border-slate-700 font-bold">
          <span>Số tiền còn lại</span>
          <span style={{ color: savings >= 0 ? color : '#e11d48' }}>{formatVND(savings)}</span>
        </div>
      </div>
    </button>
  );
}

export default function App() {
  const now = new Date();
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<NavTab>('home');
  const [scope, setScope] = useState<Scope>('family');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [toast, setToast] = useState<string>('');

  // Auth & Family state
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleChoice, setRoleChoice] = useState<MemberRole>('husband');
  const [authError, setAuthError] = useState('');

  const [family, setFamily] = useState<FamilyInfo | null>(null);
  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [myRole, setMyRole] = useState<MemberRole>('husband');
  const [famNameInput, setFamNameInput] = useState('Gia đình nhỏ');
  const [inviteInput, setInviteInput] = useState('');

  // Data state
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterCat, setFilterCat] = useState('all');

  // Chat state
  const [chatText, setChatText] = useState('');
  const [chatLog, setChatLog] = useState<{ role: 'user' | 'assistant'; text: string }[]>([
    {
      role: 'assistant',
      text: 'Chào bạn! Nhắn tự nhiên như: "Ăn sáng 40 nghìn, uống cà phê 30 nghìn, mừng cưới 500 nghìn, mua thuốc 120 nghìn." để tự động tách và phân loại nhé.',
    },
  ]);
  const [pending, setPending] = useState<ParsedItem[]>([]);

  // Modal state
  const [editingTx, setEditingTx] = useState<Partial<Transaction> | null>(null);
  const [newCatName, setNewCatName] = useState('');

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Listen to Supabase auth
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSessionUser(data.session?.user ?? null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUser(session?.user ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadFamilyData = async (famId: string) => {
    const [catRes, txRes, memRes] = await Promise.all([
      supabase.from('categories').select('*').eq('family_id', famId).order('name'),
      supabase.from('transactions').select('*').eq('family_id', famId).neq('status', 'deleted').order('occurred_at', { ascending: false }),
      supabase.from('family_members').select('user_id, member_role, users(full_name, email)').eq('family_id', famId),
    ]);
    if (catRes.data) setCategories(catRes.data as Category[]);
    if (txRes.data) setTransactions(txRes.data as Transaction[]);
    if (memRes.data) {
      const mapped = memRes.data.map((m: any) => ({
        user_id: m.user_id,
        member_role: m.member_role,
        full_name: m.users?.full_name || (m.member_role === 'husband' ? 'Chồng' : 'Vợ'),
        email: m.users?.email || '',
      }));
      setMembers(mapped);
      const mine = mapped.find((m) => m.user_id === sessionUser?.id);
      if (mine) setMyRole(mine.member_role);
    }
  };

  useEffect(() => {
    if (!sessionUser || !isSupabaseConfigured) {
      setFamily(null);
      return;
    }
    (async () => {
      const { data: fm } = await supabase
        .from('family_members')
        .select('family_id, member_role, families(id, name, invite_code)')
        .eq('user_id', sessionUser.id)
        .limit(1)
        .maybeSingle();

      if (fm && (fm as any).families) {
        const fam = (fm as any).families as FamilyInfo;
        setFamily(fam);
        setMyRole((fm as any).member_role);
        await loadFamilyData(fam.id);
      } else {
        setFamily(null);
      }
    })();
  }, [sessionUser]);

  // Real-time sync between husband & wife phones
  useEffect(() => {
    if (!family?.id) return;
    return subscribeFamilyTransactions(family.id, () => {
      loadFamilyData(family.id);
    });
  }, [family?.id]);

  const husbandId = members.find((m) => m.member_role === 'husband')?.user_id || '';
  const wifeId = members.find((m) => m.member_role === 'wife')?.user_id || '';

  const monthTxs = useMemo(() => {
    return transactions.filter((t) => {
      const d = new Date(t.occurred_at);
      return d.getMonth() + 1 === month && d.getFullYear() === year;
    });
  }, [transactions, month, year]);

  const famSum = useMemo(() => computePeriodSummary(monthTxs, 'family'), [monthTxs]);
  const husSum = useMemo(() => computePeriodSummary(monthTxs, husbandId || '__none__'), [monthTxs, husbandId]);
  const wifeSum = useMemo(() => computePeriodSummary(monthTxs, wifeId || '__none__'), [monthTxs, wifeId]);

  // Report charts
  const barRef = useRef<HTMLCanvasElement | null>(null);
  const lineRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (nav !== 'reports' || !barRef.current || !lineRef.current) return;
    const labels: string[] = [];
    const incData: number[] = [];
    const expData: number[] = [];
    const savData: number[] = [];
    for (let i = 5; i >= 0; i--) {
      let m = month - i;
      let y = year;
      while (m <= 0) {
        m += 12;
        y -= 1;
      }
      labels.push(`T${m}/${String(y).slice(2)}`);
      const list = transactions.filter((t) => {
        const d = new Date(t.occurred_at);
        return d.getMonth() + 1 === m && d.getFullYear() === y;
      });
      const s = computePeriodSummary(list, 'family');
      incData.push(s.income);
      expData.push(s.expense);
      savData.push(s.savings);
    }

    const bChart = new Chart(barRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Tổng thu', data: incData, backgroundColor: '#10b981', borderRadius: 6 },
          { label: 'Tổng chi', data: expData, backgroundColor: '#f43f5e', borderRadius: 6 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    const lChart = new Chart(lineRef.current, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Tiết kiệm', data: savData, borderColor: '#059669', backgroundColor: 'rgba(16,185,129,0.15)', fill: true, tension: 0.35 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return () => {
      bChart.destroy();
      lChart.destroy();
    };
  }, [nav, month, year, transactions]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.user) {
          await supabase.from('users').upsert({
            id: data.user.id,
            email,
            full_name: fullName || email.split('@')[0],
            role_label: roleChoice,
          });
          notify('Đăng ký thành công! Nếu Supabase bật xác nhận email, hãy kiểm tra hộp thư.');
        }
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Đăng nhập thất bại');
    }
  };

  const handleCreateFamily = async () => {
    if (!sessionUser) return;
    const code = generateInviteCode();
    const { data: fam, error } = await supabase
      .from('families')
      .insert({ name: famNameInput.trim() || 'Gia đình nhỏ', invite_code: code, created_by: sessionUser.id })
      .select()
      .single();
    if (error || !fam) return notify(error?.message || 'Không tạo được gia đình');

    await supabase.from('family_members').insert({
      family_id: fam.id,
      user_id: sessionUser.id,
      member_role: roleChoice,
    });
    await supabase.rpc('seed_default_categories', { p_family_id: fam.id });
    setFamily(fam as FamilyInfo);
    await loadFamilyData(fam.id);
    notify(`Đã tạo gia đình! Mã mời: ${code}`);
  };

  const handleJoinFamily = async () => {
    if (!sessionUser || !inviteInput.trim()) return;
    const code = inviteInput.trim().toUpperCase();
    const { data: fam } = await supabase.from('families').select('*').eq('invite_code', code).maybeSingle();
    if (!fam) return notify('Không tìm thấy mã gia đình này.');
    const { error } = await supabase.from('family_members').insert({
      family_id: fam.id,
      user_id: sessionUser.id,
      member_role: roleChoice,
    });
    if (error) return notify(error.message);
    setFamily(fam as FamilyInfo);
    await loadFamilyData(fam.id);
    notify('Đã tham gia gia đình thành công!');
  };

  const handleSavePending = async () => {
    if (!family || !sessionUser) return;
    const invalid = pending.find((p) => !p.amount || p.amount <= 0);
    if (invalid) return notify('Có khoản chưa có số tiền hợp lệ (> 0 ₫).');

    const rows = pending.map((p, idx) => ({
      family_id: family.id,
      user_id: sessionUser.id,
      recipient_user_id: p.type === 'transfer' ? (myRole === 'husband' ? wifeId : husbandId) || null : null,
      category_id: p.categoryId,
      type: p.type,
      description: p.description.trim() || 'Giao dịch',
      amount: Math.round(Number(p.amount)),
      occurred_at: new Date(year, month - 1, Math.min(28, now.getDate()), now.getHours(), now.getMinutes()).toISOString(),
      status: 'confirmed',
      source_text: p.sourceText,
      client_request_id: `${Date.now()}_${idx}_${sessionUser.id.slice(0, 6)}`,
    }));

    const { error } = await supabase.from('transactions').insert(rows);
    if (error) return notify('Lỗi lưu dữ liệu: ' + error.message);

    setChatLog((prev) => [...prev, { role: 'assistant', text: `Đã lưu thành công ${rows.length} giao dịch và đồng bộ tới gia đình!` }]);
    setPending([]);
    await loadFamilyData(family.id);
    notify(`Đã lưu ${rows.length} giao dịch!`);
  };

  const handleSaveModalTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx || !family || !sessionUser) return;
    const payload = {
      family_id: family.id,
      user_id: editingTx.user_id || sessionUser.id,
      category_id: editingTx.category_id || categories[0]?.id,
      type: editingTx.type || 'expense',
      description: (editingTx.description || '').trim(),
      amount: Math.round(Number(editingTx.amount) || 0),
      occurred_at: editingTx.occurred_at || new Date(year, month - 1, 15).toISOString(),
      status: 'confirmed',
    };
    if (payload.amount <= 0) return notify('Số tiền phải lớn hơn 0.');

    const res = editingTx.id
      ? await supabase.from('transactions').update(payload).eq('id', editingTx.id)
      : await supabase.from('transactions').insert(payload);

    if (res.error) return notify(res.error.message);
    setEditingTx(null);
    await loadFamilyData(family.id);
    notify('Đã lưu giao dịch!');
  };

  const handleDeleteTx = async (id: string) => {
    await supabase.from('transactions').delete().eq('id', id);
    setEditingTx(null);
    if (family) await loadFamilyData(family.id);
    notify('Đã xóa giao dịch.');
  };

  const handleAddCategory = async () => {
    if (!family || !newCatName.trim()) return;
    const { error } = await supabase.from('categories').insert({
      family_id: family.id,
      name: newCatName.trim(),
      type: 'expense',
      icon: 'tag',
      color: '#0ea5e9',
    });
    if (error) return notify(error.message);
    setNewCatName('');
    await loadFamilyData(family.id);
    notify('Đã thêm nhóm chi tiêu!');
  };

  const getCat = (id: string) => categories.find((c) => c.id === id);

  // Missing env warning
  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-md w-full bg-white rounded-2xl p-6 shadow-sm border border-slate-200 space-y-3">
          <h1 className="text-xl font-bold text-emerald-600">OurMoney</h1>
          <p className="text-sm text-slate-600">
            Chưa phát hiện biến môi trường <code>VITE_SUPABASE_URL</code> và <code>VITE_SUPABASE_ANON_KEY</code>. Hãy thêm 2 biến này trên Vercel rồi bấm <b>Redeploy</b>.
          </p>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Đang tải OurMoney...</div>;
  }

  // Login / Signup View
  if (!sessionUser) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-emerald-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-xl border border-slate-200/80 dark:border-slate-800 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">OurMoney</h1>
              <p className="text-xs text-slate-500">Quản lý tài chính dành riêng cho hai vợ chồng</p>
            </div>
          </div>

          <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-sm font-semibold">
            <button onClick={() => setAuthMode('login')} className={`py-2 rounded-lg ${authMode === 'login' ? 'bg-white dark:bg-slate-900 shadow-sm text-emerald-600' : 'text-slate-500'}`}>Đăng nhập</button>
            <button onClick={() => setAuthMode('signup')} className={`py-2 rounded-lg ${authMode === 'signup' ? 'bg-white dark:bg-slate-900 shadow-sm text-emerald-600' : 'text-slate-500'}`}>Đăng ký</button>
          </div>

          <form onSubmit={handleAuth} className="space-y-3">
            {authMode === 'signup' && (
              <>
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Tên của bạn (VD: Minh / Lan)" className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <button type="button" onClick={() => setRoleChoice('husband')} className={`h-10 rounded-xl border font-semibold ${roleChoice === 'husband' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200'}`}>Chồng</button>
                  <button type="button" onClick={() => setRoleChoice('wife')} className={`h-10 rounded-xl border font-semibold ${roleChoice === 'wife' ? 'border-pink-500 bg-pink-50 text-pink-700' : 'border-slate-200'}`}>Vợ</button>
                </div>
              </>
            )}
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
            <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mật khẩu (tối thiểu 6 ký tự)" className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
            {authError && <p className="text-xs text-rose-600">{authError}</p>}
            <button type="submit" className="w-full h-11 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition">
              {authMode === 'login' ? 'Đăng nhập vào OurMoney' : 'Tạo tài khoản'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Family Onboarding
  if (!family) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-lg border border-slate-200 dark:border-slate-800 space-y-5">
          <div>
            <h2 className="text-xl font-bold">Liên kết gia đình</h2>
            <p className="text-xs text-slate-500 mt-1">Chọn tạo gia đình mới hoặc nhập mã mời từ vợ/chồng.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <button onClick={() => setRoleChoice('husband')} className={`h-10 rounded-xl border font-semibold ${roleChoice === 'husband' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200'}`}>Tôi là Chồng</button>
            <button onClick={() => setRoleChoice('wife')} className={`h-10 rounded-xl border font-semibold ${roleChoice === 'wife' ? 'border-pink-500 bg-pink-50 text-pink-700' : 'border-slate-200'}`}>Tôi là Vợ</button>
          </div>
          <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60">
            <p className="text-xs font-bold">Cách 1: Tạo gia đình mới</p>
            <input value={famNameInput} onChange={(e) => setFamNameInput(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm" />
            <button onClick={handleCreateFamily} className="w-full h-10 rounded-xl bg-emerald-600 text-white font-semibold text-sm">Tạo gia đình &amp; lấy mã mời</button>
          </div>
          <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60">
            <p className="text-xs font-bold">Cách 2: Nhập mã gia đình có sẵn</p>
            <input value={inviteInput} onChange={(e) => setInviteInput(e.target.value)} placeholder="VD: OM-8X4K" className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm uppercase" />
            <button onClick={handleJoinFamily} className="w-full h-10 rounded-xl bg-slate-900 dark:bg-white dark:text-slate-900 text-white font-semibold text-sm">Tham gia gia đình</button>
          </div>
        </div>
      </div>
    );
  }

  const filteredTxs = monthTxs.filter((t) => {
    if (scope === 'husband' && t.user_id !== husbandId && t.recipient_user_id !== husbandId) return false;
    if (scope === 'wife' && t.user_id !== wifeId && t.recipient_user_id !== wifeId) return false;
    if (filterType !== 'all' && t.type !== filterType) return false;
    if (filterCat !== 'all' && t.category_id !== filterCat) return false;
    if (search.trim() && !t.description.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24">
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium shadow-lg">
          {toast}
        </div>
      )}

      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold truncate">OurMoney</h1>
              <p className="text-[11px] text-slate-500 truncate">{family.name} • Mã: {family.invite_code}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${myRole === 'husband' ? 'bg-blue-50 text-blue-700' : 'bg-pink-50 text-pink-700'}`}>
              {myRole === 'husband' ? 'Chồng' : 'Vợ'}
            </span>
            <button onClick={() => setDark(!dark)} className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center">
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {nav === 'home' && (
          <>
            <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500">Kỳ tài chính</p>
                <h2 className="text-lg font-bold">Tháng {month}, {year}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => { if (month === 1) { setMonth(12); setYear(year - 1); } else setMonth(month - 1); }} className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"><ChevronLeft className="w-4 h-4" /></button>
                <button onClick={() => { if (month === 12) { setMonth(1); setYear(year + 1); } else setMonth(month + 1); }} className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"><ChevronRight className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <DonutCard title="Tài chính chung" subtitle="Tổng hợp cả hai vợ chồng" color="#10b981" {...famSum} isDark={dark} onClick={() => { setScope('family'); setNav('transactions'); }} />
              <DonutCard title="Tài chính Chồng" subtitle="Chuyển nội bộ tách riêng" color="#3b82f6" {...husSum} isDark={dark} onClick={() => { setScope('husband'); setNav('transactions'); }} />
              <DonutCard title="Tài chính Vợ" subtitle="Chuyển nội bộ tách riêng" color="#ec4899" {...wifeSum} isDark={dark} onClick={() => { setScope('wife'); setNav('transactions'); }} />
            </div>
          </>
        )}

        {nav === 'transactions' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex p-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold">
                {(['family', 'husband', 'wife'] as Scope[]).map((s) => (
                  <button key={s} onClick={() => setScope(s)} className={`px-3 py-1.5 rounded-lg ${scope === s ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}>
                    {s === 'family' ? 'Chung' : s === 'husband' ? 'Chồng' : 'Vợ'}
                  </button>
                ))}
              </div>
              <button onClick={() => setEditingTx({ type: 'expense', description: '', amount: 0, category_id: categories.find((c) => c.type === 'expense')?.id })} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1">
                <Plus className="w-4 h-4" /> Thêm tay
              </button>
            </div>

            <div className="flex flex-wrap gap-2 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex-1 min-w-[160px] relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm giao dịch..." className="w-full h-9 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
              </div>
              <select value={filterType} onChange={(e) => setFilterType(e.target.value as any)} className="h-9 px-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                <option value="all">Tất cả loại</option>
                <option value="income">Thu nhập</option>
                <option value="expense">Chi tiêu</option>
                <option value="transfer">Nội bộ</option>
              </select>
              <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} className="h-9 px-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                <option value="all">Tất cả nhóm</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {filteredTxs.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Chưa có giao dịch nào.</p>}
              {filteredTxs.map((tx) => {
                const cat = getCat(tx.category_id);
                return (
                  <button key={tx.id} onClick={() => setEditingTx(tx)} className="w-full text-left flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{tx.description}</p>
                      <p className="text-[11px] text-slate-500">{cat?.name || 'Khác'} • {tx.occurred_at.slice(0, 10)}</p>
                    </div>
                    <p className={`text-sm font-bold shrink-0 ${tx.type === 'income' ? 'text-emerald-600' : tx.type === 'transfer' ? 'text-slate-500' : 'text-rose-600'}`}>
                      {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '⇄ ' : '-'}{formatVND(tx.amount)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {nav === 'chat' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 max-h-72 overflow-y-auto">
              {chatLog.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm ${m.role === 'user' ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>{m.text}</div>
                </div>
              ))}
            </div>

            {pending.length > 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-emerald-500 p-3 space-y-2">
                <h3 className="text-sm font-bold text-emerald-700">Xác nhận trước khi lưu ({pending.length})</h3>
                {pending.map((p, idx) => (
                  <div key={p.tempId} className="grid grid-cols-12 gap-2 items-center">
                    <input value={p.description} onChange={(e) => { const next = [...pending]; next[idx].description = e.target.value; setPending(next); }} className="col-span-5 h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs" />
                    <input type="number" value={p.amount} onChange={(e) => { const next = [...pending]; next[idx].amount = Math.max(0, Math.round(Number(e.target.value) || 0)); setPending(next); }} className="col-span-3 h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold" />
                    <select value={p.categoryId} onChange={(e) => { const next = [...pending]; next[idx].categoryId = e.target.value; const c = getCat(e.target.value); if (c) next[idx].type = c.type; setPending(next); }} className="col-span-3 h-9 px-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs">
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button onClick={() => setPending(pending.filter((_, i) => i !== idx))} className="col-span-1 text-rose-500 flex justify-center"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))}
                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => setPending([])} className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500">Hủy</button>
                  <button onClick={handleSavePending} className="px-4 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 text-white">Xác nhận lưu</button>
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                setChatLog((prev) => [...prev, { role: 'user', text: chatText }]);
                setPending(parseChatMessage(chatText, categories));
                setChatText('');
              }}
              className="bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-end gap-2"
            >
              <textarea value={chatText} onChange={(e) => setChatText(e.target.value)} rows={2} placeholder="Ví dụ: Ăn sáng 40k, cà phê 30k, mua thuốc 120 nghìn" className="flex-1 bg-transparent px-2 py-1 text-sm outline-none resize-none" />
              <button type="submit" className="h-10 px-4 rounded-xl bg-emerald-600 text-white font-semibold text-sm flex items-center gap-1"><Send className="w-4 h-4" /> Phân tích</button>
            </form>
          </div>
        )}

        {nav === 'reports' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="p-3 text-left">Chỉ tiêu</th>
                    <th className="p-3 text-right text-blue-600">Chồng</th>
                    <th className="p-3 text-right text-pink-600">Vợ</th>
                    <th className="p-3 text-right text-emerald-600">Chung</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr><td className="p-3">Tổng thu</td><td className="p-3 text-right">{formatVND(husSum.income)}</td><td className="p-3 text-right">{formatVND(wifeSum.income)}</td><td className="p-3 text-right font-bold text-emerald-600">{formatVND(famSum.income)}</td></tr>
                  <tr><td className="p-3">Tổng chi</td><td className="p-3 text-right">{formatVND(husSum.expense)}</td><td className="p-3 text-right">{formatVND(wifeSum.expense)}</td><td className="p-3 text-right font-bold text-rose-600">{formatVND(famSum.expense)}</td></tr>
                  <tr><td className="p-3">Tiết kiệm</td><td className="p-3 text-right">{formatVND(husSum.savings)}</td><td className="p-3 text-right">{formatVND(wifeSum.savings)}</td><td className="p-3 text-right font-bold">{formatVND(famSum.savings)}</td></tr>
                  <tr><td className="p-3">Tỷ lệ tiết kiệm</td><td className="p-3 text-right">{husSum.savingsRate}%</td><td className="p-3 text-right">{wifeSum.savingsRate}%</td><td className="p-3 text-right font-bold text-emerald-600">{famSum.savingsRate}%</td></tr>
                </tbody>
              </table>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold mb-2">Thu nhập &amp; Chi tiêu 6 tháng</h3>
              <div className="relative h-64"><canvas ref={barRef} /></div>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold mb-2">Xu hướng tiết kiệm ròng</h3>
              <div className="relative h-56"><canvas ref={lineRef} /></div>
            </div>
          </div>
        )}

        {nav === 'settings' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Mã mời gia đình</p>
                <p className="text-lg font-mono font-extrabold text-emerald-600">{family.invite_code}</p>
              </div>
              <button onClick={() => { navigator.clipboard?.writeText(family.invite_code); notify('Đã sao chép mã!'); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold flex items-center gap-1">
                <Copy className="w-3.5 h-3.5" /> Sao chép
              </button>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-bold">Thêm nhóm chi tiêu</h3>
              <div className="flex gap-2">
                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="Tên nhóm mới..." className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
                <button onClick={handleAddCategory} className="px-4 h-10 rounded-xl bg-emerald-600 text-white text-sm font-semibold">Thêm</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.filter((c) => c.type === 'expense').map((c) => (
                  <span key={c.id} className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-medium">{c.name}</span>
                ))}
              </div>
            </div>

            <button onClick={() => supabase.auth.signOut()} className="w-full h-11 rounded-2xl border border-rose-200 text-rose-600 font-semibold text-sm flex items-center justify-center gap-2 bg-white dark:bg-slate-900">
              <LogOut className="w-4 h-4" /> Đăng xuất ({sessionUser.email})
            </button>
          </div>
        )}
      </main>

      {/* Edit/Create Transaction Modal */}
      {editingTx && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form onSubmit={handleSaveModalTx} className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base flex items-center gap-1.5"><Pencil className="w-4 h-4" /> {editingTx.id ? 'Sửa giao dịch' : 'Thêm giao dịch'}</h3>
              <button type="button" onClick={() => setEditingTx(null)}><X className="w-5 h-5" /></button>
            </div>
            <input required value={editingTx.description || ''} onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })} placeholder="Nội dung" className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
            <input required type="number" min="1" value={editingTx.amount || ''} onChange={(e) => setEditingTx({ ...editingTx, amount: Math.round(Number(e.target.value) || 0) })} placeholder="Số tiền VNĐ" className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold" />
            <select value={editingTx.type || 'expense'} onChange={(e) => setEditingTx({ ...editingTx, type: e.target.value as TransactionType })} className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm">
              <option value="expense">Chi tiêu</option>
              <option value="income">Thu nhập</option>
              <option value="transfer">Chuyển nội bộ</option>
            </select>
            <select value={editingTx.category_id || ''} onChange={(e) => setEditingTx({ ...editingTx, category_id: e.target.value })} className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <div className="flex justify-between pt-2">
              {editingTx.id ? <button type="button" onClick={() => handleDeleteTx(editingTx.id!)} className="text-xs font-semibold text-rose-600">Xóa</button> : <span />}
              <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold">Lưu</button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 pb-safe">
        <div className="max-w-5xl mx-auto grid grid-cols-5 h-16 text-[11px] font-medium">
          {[
            { id: 'home', label: 'Tổng quan', Icon: PieChart },
            { id: 'transactions', label: 'Giao dịch', Icon: ListFilter },
            { id: 'chat', label: 'Nhập thu chi', Icon: MessageSquarePlus },
            { id: 'reports', label: 'Báo cáo', Icon: BarChart3 },
            { id: 'settings', label: 'Cài đặt', Icon: Settings },
          ].map(({ id, label, Icon }) => (
            <button key={id} onClick={() => setNav(id as NavTab)} className={`flex flex-col items-center justify-center gap-1 ${nav === id ? 'text-emerald-600 font-bold' : 'text-slate-500'}`}>
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
