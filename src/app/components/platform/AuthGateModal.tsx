import React, { useState } from 'react';
import { Layers, Mail, Lock, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { usePlatform } from '../../store/platformStore';
import { checkEmailAccount, loginWithPassword, setupUserPassword } from '../../services/dataAdapter';

interface AuthGateModalProps {
  onSuccess: () => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthGateModal({ onSuccess }: AuthGateModalProps) {
  const { db, runtimeMode, setCurrentUser, updateDb } = usePlatform();
  const [step, setStep] = useState<'email' | 'setup-password' | 'login'>('email');
  const [email, setEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleCheckEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    // PRD 规范：提交时自动过滤空白字符并校验邮箱格式
    const cleaned = email.replace(/\s+/g, '').toLowerCase();
    setEmail(cleaned);

    if (!EMAIL_RE.test(cleaned)) {
      setError('请输入有效的企业邮箱地址');
      return;
    }

    setSubmitting(true);
    try {
      const res = await checkEmailAccount(runtimeMode, cleaned, db.users);
      if (!res.exists) {
        setError('该邮箱尚未在受邀名单中，当前仅支持管理员在「系统设置 → 成员管理」中添加账号后登录');
        return;
      }
      if (res.status === 'disabled') {
        setError('该账号已被管理员停用');
        return;
      }
      setUserName(res.userName || cleaned);
      setStep(res.needsPasswordSetup ? 'setup-password' : 'login');
    } catch (err: any) {
      setError(err?.message || '账号校验失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('为了保障账号安全，初始密码至少需要 8 位字符');
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }
    setSubmitting(true);
    try {
      const session = await setupUserPassword(runtimeMode, email, password, db.users);
      updateDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === session.user.id ? session.user : u)),
      }));
      setCurrentUser(session.user);
      onSuccess();
    } catch (err: any) {
      setError(err?.message || '设置密码失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('请输入登录密码');
      return;
    }
    setSubmitting(true);
    try {
      const session = await loginWithPassword(runtimeMode, email, password, db.users);
      updateDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === session.user.id ? session.user : u)),
      }));
      setCurrentUser(session.user);
      onSuccess();
    } catch (err: any) {
      setError(err?.message || '登录失败');
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (targetEmail: string) => {
    setEmail(targetEmail);
    setPassword('');
    setConfirmPassword('');
    setError('');
    setStep('email');
  };

  return (
    <div className="min-h-screen w-full bg-[#F7F8FA] flex items-center justify-center p-6">
      <div className="w-full max-w-[440px] bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-7 pt-7 pb-5 border-b border-slate-100">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <Layers size={18} />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 tracking-tight">AIbase</h1>
              <p className="text-xs text-slate-500">AI 能力统筹平台</p>
            </div>
          </div>
        </div>

        <div className="p-7">
          {step === 'email' && (
            <form onSubmit={handleCheckEmail} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  企业邮箱账号
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="name@aibase.internal"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    autoFocus
                  />
                </div>
              </div>

              {error && (
                <div className="text-xs text-red-600 bg-red-50 border border-red-200/80 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                下一步 <ArrowRight size={15} />
              </button>
            </form>
          )}

          {step === 'setup-password' && (
            <form onSubmit={handleSetupPassword} className="space-y-4">
              <div className="bg-blue-50/70 border border-blue-200/70 rounded-lg px-3.5 py-2.5 text-xs text-blue-900">
                <div className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-blue-600" />
                  欢迎首次登录，{userName}
                </div>
                <p className="text-blue-700/90 mt-1">
                  管理员已为你分配账号 <span className="font-mono">{email}</span>，请先设置登录密码以激活账号。
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">设置初始密码（至少 8 位）</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入至少 8 位密码"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">确认初始密码</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              {error && (
                <div className="text-xs text-red-600 bg-red-50 border border-red-200/80 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError('');
                  }}
                  className="px-4 h-10 border border-slate-200 text-slate-600 text-sm rounded-lg hover:bg-slate-50"
                >
                  返回
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 size={15} /> 完成设密并进入工作台
                </button>
              </div>
            </form>
          )}

          {step === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200/80 rounded-lg px-3.5 py-2.5">
                <div>
                  <span className="text-slate-500">当前账号：</span>
                  <span className="font-mono font-medium text-slate-800">{email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError('');
                  }}
                  className="text-blue-600 hover:underline"
                >
                  更换
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">登录密码</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入登录密码"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    autoFocus
                  />
                </div>
              </div>

              {error && (
                <div className="text-xs text-red-600 bg-red-50 border border-red-200/80 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                登录工作台
              </button>
            </form>
          )}

          {/* 快捷体验入口（用于验证受邀首次设密与管理员快速切回） */}
          <div className="mt-6 pt-5 border-t border-slate-100 space-y-2.5">
            <p className="text-[11px] font-medium text-slate-400">快速体验预设账号</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => quickFill('newbie@aibase.internal')}
                className="px-3 py-2 text-left rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors"
              >
                <div className="text-xs font-medium text-slate-800">受邀新成员</div>
                <div className="text-[11px] text-slate-400 truncate">体验首次设密流程</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  const admin = db.users.find((u) => u.role === 'admin') || db.users[0];
                  if (admin) {
                    setCurrentUser(admin);
                    onSuccess();
                  }
                }}
                className="px-3 py-2 text-left rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors"
              >
                <div className="text-xs font-medium text-slate-800">管理员一键进入</div>
                <div className="text-[11px] text-slate-400 truncate">admin@aibase.internal</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
