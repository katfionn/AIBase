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
        setError('该邮箱尚未在受邀名单中，请联系管理员在「组织架构」或「系统设置 → 成员权限」中添加后再登录');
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
      setError('初始密码至少需要 8 位字符');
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
    <div className="og-admin-root relative min-h-screen w-full bg-[#060913] flex items-center justify-center p-5 sm:p-6 overflow-hidden">
      <OgRaytraceBackdrop perfMode={perfMode} />

      <div className="relative z-10 w-full max-w-[464px] og-login-card og-login-card-enter px-8 sm:px-10 pt-10 pb-9">
        {/* Centered Brand Signature (Aligned with veo.71.gold Obsidian Login Card) */}
        <div className="flex flex-col items-center text-center gap-3.5 mb-8">
          <div className="og-logo-ring">
            <AIBaseLogo size={54} className="rounded-[16px]" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-center gap-2">
              <h1 className="text-[26px] font-bold text-[#e6e9f2] tracking-[-0.025em] leading-tight">
                AIbase
              </h1>
              {runtimeMode === 'demo' && (
                <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/30">
                  Demo
                </span>
              )}
            </div>
            <p className="text-[13.5px] text-[#a6abba] leading-relaxed">
              {runtimeMode === 'production' ? 'AI 能力统筹平台 · 生产控制台' : 'AI 能力统筹平台 · 本地演示版'}
            </p>
          </div>
        </div>

        <div key={step} className="og-tab-enter">
          {step === 'claim-admin' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div className="og-hint-box">
                <div className="font-semibold text-[#e6e9f2] flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-[#4d8eff]" />
                  首次部署初始化 · 设置超级管理员
                </div>
                <p className="text-[#bfdbfe]/90 mt-1">
                  当前生产实例尚未设置管理员密码。请创建初始管理员凭据，完成后此引导入口将自动永久关闭。
                </p>
              </div>

              <div>
                <label htmlFor="claim-email" className="block text-[13px] font-medium text-[#a6abba] mb-1.5">
                  管理员企业邮箱
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    id="claim-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@company.com"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-name" className="block text-[13px] font-medium text-[#a6abba] mb-1.5">
                  管理员名称
                </label>
                <div className="relative">
                  <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    id="claim-name"
                    type="text"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="系统管理员"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-pwd" className="block text-[13px] font-medium text-[#a6abba] mb-1.5">
                  设置管理员密码（至少 8 位）
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    id="claim-pwd"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入至少 8 位高强度密码"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-pwd2" className="block text-[13px] font-medium text-[#a6abba] mb-1.5">
                  确认管理员密码
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    id="claim-pwd2"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                  />
                </div>
              </div>

              {error && <div className="og-hint-box og-hint-danger">{error}</div>}

              <button
                type="submit"
                disabled={submitting}
                className="og-btn-primary w-full h-12 text-[14.5px] rounded-[13px] mt-1"
              >
                <CheckCircle2 size={16} />
                <span>{submitting ? '正在初始化...' : '完成初始化并进入生产工作台'}</span>
              </button>
            </form>
          )}

          {step === 'email' && (
            <form onSubmit={handleCheckEmail} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-[13px] font-medium text-[#a6abba] mb-1.5">
                  企业邮箱账号
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="请输入企业邮箱，例如 name@company.com"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                    autoFocus
                  />
                </div>
              </div>

              {error && <div className="og-hint-box og-hint-danger">{error}</div>}

              <button
                type="submit"
                disabled={submitting}
                className="og-btn-primary w-full h-12 text-[14.5px] rounded-[13px] mt-1"
              >
                <span>{submitting ? '正在验证...' : '下一步'}</span>
                <ArrowRight size={16} />
              </button>
            </form>
          )}

          {step === 'setup-password' && (
            <form onSubmit={handleSetupPassword} className="space-y-4">
              <div className="og-hint-box">
                <div className="font-semibold text-[#e6e9f2] flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-[#4d8eff]" />
                  欢迎首次登录，{userName}
                </div>
                <p className="text-[#bfdbfe]/90 mt-1">
                  管理员已为你分配账号 <span className="font-mono text-[#e6e9f2]">{email}</span>，请先设置登录密码以激活账号。
                </p>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#a6abba] mb-1.5">设置初始密码（至少 8 位）</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入至少 8 位密码"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#a6abba] mb-1.5">确认初始密码</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                  />
                </div>
              </div>

              {error && <div className="og-hint-box og-hint-danger">{error}</div>}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError('');
                  }}
                  className="og-btn-ghost px-5 h-12 text-sm rounded-[13px]"
                >
                  返回
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="og-btn-primary flex-1 h-12 text-[14.5px] rounded-[13px]"
                >
                  <CheckCircle2 size={16} />
                  <span>完成设密并进入工作台</span>
                </button>
              </div>
            </form>
          )}

          {step === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="flex items-center justify-between text-xs bg-white/[0.04] border border-white/[0.10] rounded-[12px] px-3.5 py-2.5">
                <div className="min-w-0 truncate">
                  <span className="text-[#767d8e]">当前账号：</span>
                  <span className="font-mono font-medium text-[#e6e9f2]">{email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError('');
                  }}
                  className="text-[#4d8eff] hover:text-[#7db0ff] font-medium shrink-0 ml-2 cursor-pointer transition-colors"
                >
                  更换
                </button>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#a6abba] mb-1.5">登录密码</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767d8e]" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入登录密码"
                    className="w-full h-12 pl-10 pr-4 text-[14.5px] rounded-[13px] border"
                    autoFocus
                  />
                </div>
              </div>

              {error && <div className="og-hint-box og-hint-danger">{error}</div>}

              <button
                type="submit"
                disabled={submitting}
                className="og-btn-primary w-full h-12 text-[14.5px] rounded-[13px] mt-1"
              >
                {submitting ? '正在验证...' : '登录工作台'}
              </button>
            </form>
          )}
        </div>

        {/* 仅在独立 Demo 模式下显示预设演示账号快捷入口；生产环境严格禁止 */}
        {runtimeMode === 'demo' && (
          <div className="mt-6 pt-5 border-t border-white/[0.08] space-y-2.5">
            <p className="text-[11px] font-medium tracking-wide text-[#767d8e] text-center">
              本地演示快捷入口
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => quickFill('newbie@aibase.internal')}
                className="og-btn-ghost flex-col items-start px-3.5 py-2.5 text-left rounded-[13px]"
              >
                <span className="text-xs font-medium text-[#e6e9f2]">受邀新成员</span>
                <span className="text-[11px] text-[#767d8e] font-normal truncate w-full">体验首次设密流程</span>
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
                className="og-btn-ghost flex-col items-start px-3.5 py-2.5 text-left rounded-[13px]"
              >
                <span className="text-xs font-medium text-[#e6e9f2]">演示管理员进入</span>
                <span className="text-[11px] text-[#767d8e] font-normal font-mono truncate w-full">
                  admin@aibase.internal
                </span>
              </button>
            </div>
          </div>
        )}

        {/* 仅当本地开发环境存在 /demo 静态产物时提供跳转入口（生产容器镜像不包含 /demo） */}
        {runtimeMode === 'production' && hasDemoBundle && (
          <div className="mt-6 pt-4 border-t border-white/[0.08] flex items-center justify-between text-xs text-[#767d8e]">
            <span>需要离线演示环境？</span>
            <a
              href="./demo/"
              className="text-[#4d8eff] hover:text-[#7db0ff] font-medium inline-flex items-center gap-1 transition-colors"
            >
              打开独立 Demo <ExternalLink size={12} />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
