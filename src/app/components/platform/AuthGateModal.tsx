import React, { useEffect, useState } from 'react';
import { Mail, Lock, ArrowRight, CheckCircle2, ShieldCheck, User, ExternalLink } from 'lucide-react';
import { usePlatform } from '../../store/platformStore';
import {
  checkEmailAccount,
  claimInitialAdmin,
  loginWithPassword,
  setupUserPassword,
} from '../../services/dataAdapter';
import { AIBaseLogo } from './AIBaseLogo';
import { OgRaytraceBackdrop } from '../obsidian/OgRaytraceBackdrop';
import { loadUiPreferences } from '../../utils/uiPreferences';

interface AuthGateModalProps {
  onSuccess: () => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthGateModal({ onSuccess }: AuthGateModalProps) {
  const { db, runtimeMode, hasDemoBundle, bootstrapStatus, completeAuthSession, setCurrentUser } = usePlatform();
  const isFirstRunClaim = runtimeMode === 'production' && Boolean(bootstrapStatus?.needsAdminClaim);

  const [step, setStep] = useState<'claim-admin' | 'email' | 'setup-password' | 'login'>(
    isFirstRunClaim ? 'claim-admin' : 'email'
  );
  const [email, setEmail] = useState(
    isFirstRunClaim ? bootstrapStatus?.defaultAdminEmail || 'admin@aibase.internal' : ''
  );
  const [adminName, setAdminName] = useState('系统管理员');
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isFirstRunClaim) {
      setStep('claim-admin');
      setEmail((prev) => prev || bootstrapStatus?.defaultAdminEmail || 'admin@aibase.internal');
    } else if (step === 'claim-admin') {
      setStep('email');
    }
  }, [isFirstRunClaim, bootstrapStatus?.defaultAdminEmail]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleaned = email.replace(/\s+/g, '').toLowerCase();
    setEmail(cleaned);
    if (!EMAIL_RE.test(cleaned)) {
      setError('请输入合法的管理员企业邮箱');
      return;
    }
    if (!adminName.trim()) {
      setError('请输入管理员显示名称');
      return;
    }
    if (password.length < 8) {
      setError('生产管理员密码至少需要 8 位字符');
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }
    setSubmitting(true);
    try {
      const session = await claimInitialAdmin(cleaned, adminName, password);
      await completeAuthSession(session);
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '初始化管理员失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '账号校验失败');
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
      await completeAuthSession(session);
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '设置密码失败');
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
      await completeAuthSession(session);
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '登录失败');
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

  const perfMode = loadUiPreferences().perfMode;

  return (
    <div className="og-admin-root relative min-h-screen w-full bg-[#060913] flex items-center justify-center p-6 overflow-hidden">
      <OgRaytraceBackdrop perfMode={perfMode} />
      <div className="relative z-10 w-full max-w-[440px] og-popover overflow-hidden">
        <div className="px-7 pt-7 pb-5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AIBaseLogo size={38} className="rounded-xl shadow-[0_6px_18px_rgba(56,189,248,0.22)]" />
            <div>
              <h1 className="text-base font-bold text-[#e6e9f2] tracking-tight">AIbase</h1>
              <p className="text-xs text-[#a6abba]">
                {runtimeMode === 'production' ? 'AI 能力统筹平台 · 生产控制台' : 'AI 能力统筹平台 · 本地演示版'}
              </p>
            </div>
          </div>
          {runtimeMode === 'demo' && (
            <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
              Demo
            </span>
          )}
        </div>

        <div className="p-7">
          {step === 'claim-admin' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div className="bg-blue-50/70 border border-blue-200/70 rounded-lg px-3.5 py-2.5 text-xs text-blue-900">
                <div className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-blue-600" />
                  首次部署初始化 · 设置超级管理员
                </div>
                <p className="text-blue-700/90 mt-1">
                  当前生产实例尚未设置管理员密码。请创建初始管理员凭据，完成后此引导入口将自动永久关闭。
                </p>
              </div>

              <div>
                <label htmlFor="claim-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  管理员企业邮箱
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="claim-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@company.com"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  管理员名称
                </label>
                <div className="relative">
                  <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="claim-name"
                    type="text"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="系统管理员"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
                  设置管理员密码（至少 8 位）
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="claim-pwd"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入至少 8 位高强度密码"
                    className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-pwd2" className="block text-xs font-medium text-slate-700 mb-1.5">
                  确认管理员密码
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="claim-pwd2"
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

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 size={15} /> {submitting ? '正在初始化...' : '完成初始化并进入生产工作台'}
              </button>
            </form>
          )}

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
                    placeholder="name@company.com"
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
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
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
                  className="px-4 h-10 border border-slate-200 text-slate-600 text-sm rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  返回
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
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
                  className="text-blue-600 hover:underline cursor-pointer"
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
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? '正在验证...' : '登录工作台'}
              </button>
            </form>
          )}

          {/* 仅在独立 Demo 模式下显示预设演示账号快捷入口；生产环境严格禁止 */}
          {runtimeMode === 'demo' && (
            <div className="mt-6 pt-5 border-t border-slate-100 space-y-2.5">
              <p className="text-[11px] font-medium text-slate-400">Demo 本地演示账号</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => quickFill('newbie@aibase.internal')}
                  className="px-3 py-2 text-left rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors cursor-pointer"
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
                  className="px-3 py-2 text-left rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-slate-800">演示管理员进入</div>
                  <div className="text-[11px] text-slate-400 truncate">admin@aibase.internal</div>
                </button>
              </div>
            </div>
          )}

          {/* 仅当本地开发环境存在 /demo 静态产物时提供跳转入口（生产容器镜像不包含 /demo） */}
          {runtimeMode === 'production' && hasDemoBundle && (
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>需要离线示例数据演示环境？</span>
              <a
                href="./demo/"
                className="text-blue-600 hover:underline font-medium inline-flex items-center gap-1"
              >
                打开独立静态 Demo <ExternalLink size={12} />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
