import React, { useRef, useState } from 'react';
import { ArrowLeft, Camera, KeyRound, Save, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';

const PRESET_AVATARS: { id: string; label: string; svg: string }[] = [
  {
    id: 'cyan-prism',
    label: '青蓝棱镜',
    svg: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#0B132B"/><path d="M40 16L62 58H18L40 16Z" fill="#38BDF8"/><circle cx="40" cy="48" r="7" fill="#6366F1"/></svg>'
    )}`,
  },
  {
    id: 'indigo-orb',
    label: '深蓝光环',
    svg: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#111827"/><circle cx="40" cy="40" r="22" fill="none" stroke="#6366F1" stroke-width="6"/><circle cx="40" cy="40" r="9" fill="#38BDF8"/></svg>'
    )}`,
  },
  {
    id: 'emerald-grid',
    label: '翡翠矩阵',
    svg: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#071B1E"/><rect x="20" y="20" width="17" height="17" rx="4" fill="#34D399"/><rect x="43" y="20" width="17" height="17" rx="4" fill="#38BDF8"/><rect x="20" y="43" width="17" height="17" rx="4" fill="#38BDF8"/><rect x="43" y="43" width="17" height="17" rx="4" fill="#10B981"/></svg>'
    )}`,
  },
  {
    id: 'amber-pulse',
    label: '琥珀星核',
    svg: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#1E140A"/><polygon points="40,14 50,32 68,40 50,48 40,66 30,48 12,40 30,32" fill="#F59E0B"/></svg>'
    )}`,
  },
  {
    id: 'violet-wave',
    label: '紫罗兰波',
    svg: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#151029"/><circle cx="32" cy="36" r="16" fill="#A855F7" fill-opacity="0.85"/><circle cx="48" cy="44" r="16" fill="#38BDF8" fill-opacity="0.75"/></svg>'
    )}`,
  },
];

function resizeImageToDataUrl(file: File, size = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png', 0.9));
      };
      img.onerror = () => reject(new Error('无法读取该图片文件'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export function UserProfileView({ onClose }: { onClose: () => void }) {
  const { currentUser, updateCurrentUserProfile, changeCurrentUserPassword } = usePlatform();

  const [name, setName] = useState(currentUser?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser?.avatarUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  if (!currentUser) return null;

  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片格式的文件（PNG / JPG / WebP）');
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file, 160);
      setAvatarUrl(dataUrl);
      toast.success('头像已裁切预览，点击「保存个人资料」生效');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '头像处理失败');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('昵称不能为空');
      return;
    }
    setSavingProfile(true);
    try {
      await updateCurrentUserProfile({
        name: name.trim(),
        avatarUrl,
      });
      toast.success('个人资料与头像已更新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存个人资料失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('新密码长度至少为 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setSavingPwd(true);
    try {
      await changeCurrentUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('登录密码已更新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '密码修改失败');
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="og-card px-5 py-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-[#cbd5e1] cursor-pointer transition-colors"
          aria-label="返回工作台"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-[#e6e9f2]">个人信息</h1>
          <p className="text-xs text-[#a6abba] mt-0.5">管理个人头像、显示昵称及登录密码安全设置</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 左侧：头像与基础资料 */}
        <form onSubmit={handleSaveProfile} className="lg:col-span-7 og-card p-6 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#e6e9f2]">
            <User className="w-4 h-4 text-[#38bdf8]" />
            <span>头像与基本资料</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <div className="relative">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={name || currentUser.name}
                  className="w-20 h-20 rounded-full object-cover border-2 border-[#4d8eff]/50 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#38bdf8]/25 to-[#6366f1]/35 border-2 border-[#4d8eff]/45 text-2xl font-bold text-[#e6e9f2] flex items-center justify-center">
                  {(name || currentUser.name).slice(0, 1)}
                </div>
              )}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="上传本地头像"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] text-white border border-[#60a5fa] flex items-center justify-center cursor-pointer shadow-lg"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleUploadAvatar}
                className="hidden"
              />
            </div>

            <div className="flex-1 min-w-[200px] space-y-2">
              <div className="text-xs text-[#cbd5e1] font-medium">选择预设头像或上传图片</div>
              <div className="flex flex-wrap items-center gap-2">
                {PRESET_AVATARS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.label}
                    onClick={() => setAvatarUrl(p.svg)}
                    className={`w-9 h-9 rounded-full overflow-hidden border-2 transition-transform hover:scale-105 cursor-pointer ${
                      avatarUrl === p.svg ? 'border-[#38bdf8]' : 'border-white/15'
                    }`}
                  >
                    <img src={p.svg} alt={p.label} className="w-full h-full object-cover" />
                  </button>
                ))}
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    title="恢复文字头像"
                    className="h-9 px-2.5 rounded-full border border-white/15 text-[11px] text-[#a6abba] hover:text-white hover:bg-white/[0.06] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    清除
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-3.5 text-xs">
            <div>
              <label className="block text-[#cbd5e1] font-medium mb-1.5">用户昵称</label>
              <input
                type="text"
                maxLength={32}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="请输入您的显示昵称"
                className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#767d8e] mb-1">企业邮箱（只读）</label>
                <input
                  type="text"
                  disabled
                  value={currentUser.email}
                  className="w-full h-9 px-3 rounded-lg border border-white/10 font-mono opacity-75 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-[#767d8e] mb-1">所属部门与角色</label>
                <input
                  type="text"
                  disabled
                  value={`${currentUser.department || '未分配'} · ${
                    currentUser.role === 'admin' ? '超级管理员' : currentUser.role === 'viewer' ? '只读审计' : '平台运营'
                  }`}
                  className="w-full h-9 px-3 rounded-lg border border-white/10 opacity-75 cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 text-xs font-medium bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? '正在保存...' : '保存个人资料'}
            </button>
          </div>
        </form>

        {/* 右侧：修改密码 */}
        <form onSubmit={handleChangePassword} className="lg:col-span-5 og-card p-6 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#e6e9f2]">
            <KeyRound className="w-4 h-4 text-[#a5b4fc]" />
            <span>修改登录密码</span>
          </div>

          <div>
            <label className="block text-[#cbd5e1] mb-1.5">当前密码</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="请输入当前登录密码"
              className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[#cbd5e1] mb-1.5">新密码（至少 8 位）</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="请输入至少 8 位新密码"
              className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[#cbd5e1] mb-1.5">确认新密码</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="请再次输入新密码"
              className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingPwd}
              className="px-4 py-2 text-xs font-medium bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {savingPwd ? '正在更新...' : '更新密码'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
