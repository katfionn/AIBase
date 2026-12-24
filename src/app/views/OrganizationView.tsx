import React, { useMemo, useState } from 'react';
import {
  Building2,
  Search,
  UserPlus,
  Users,
  Shield,
  Trash2,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Ban,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { UserAccount } from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { OgCloseButton } from '../components/obsidian/OgCloseButton';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_LABELS: Record<UserAccount['role'], { label: string; cls: string }> = {
  admin: { label: '超级管理员', cls: 'bg-blue-50 text-blue-700 border border-blue-200' },
  operator: { label: '平台运营', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  viewer: { label: '只读审计', cls: 'bg-amber-50 text-amber-800 border border-amber-200' },
};

const DEFAULT_DEPARTMENTS = ['平台研发部', 'AI 产品部', '商业增长部', '运营中心'];

export function OrganizationView({ onClose }: { onClose: () => void }) {
  const { db, currentUser, inviteUser, toggleUserStatus, deleteUser } = usePlatform();

  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | UserAccount['role']>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    name: '',
    department: '平台研发部',
    role: 'operator' as UserAccount['role'],
  });
  const [inviteError, setInviteError] = useState('');
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);

  const departments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of DEFAULT_DEPARTMENTS) counts.set(d, 0);
    for (const u of db.users) {
      const dept = (u.department || '未分配部门').trim();
      counts.set(dept, (counts.get(dept) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [db.users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.users.filter((u) => {
      if (selectedDept !== 'ALL' && (u.department || '未分配部门') !== selectedDept) return false;
      if (roleFilter && u.role !== roleFilter) return false;
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.email.toLowerCase().includes(q) &&
        !(u.department || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db.users, selectedDept, roleFilter, search]);

  const pagedUsers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, page, pageSize]);

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    const email = inviteForm.email.replace(/\s+/g, '').toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setInviteError('请输入合法的企业邮箱地址');
      return;
    }
    if (!inviteForm.name.trim()) {
      setInviteError('请输入成员姓名');
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      setInviteError('该邮箱已在组织成员列表中');
      return;
    }
    inviteUser(
      email,
      inviteForm.name.trim(),
      inviteForm.department.trim() || '未分配部门',
      inviteForm.role
    );
    toast.success(`已向 ${email} 发送成员邀请，首次登录将引导设置密码`);
    setInviteOpen(false);
    setInviteForm({ email: '', name: '', department: '平台研发部', role: 'operator' });
  };

  const activeCount = db.users.filter((u) => u.status === 'active').length;
  const invitedCount = db.users.filter((u) => u.status === 'invited').length;

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* 顶栏 */}
      <div className="og-card px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-[#cbd5e1] cursor-pointer transition-colors"
            aria-label="返回工作台"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-base font-semibold text-[#e6e9f2] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#38bdf8]" />
              组织架构与成员权限
            </h1>
            <p className="text-xs text-[#a6abba] mt-0.5">
              共 {db.users.length} 名成员 · {activeCount} 人已激活 · {invitedCount} 人待首次设密激活
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setInviteError('');
            setInviteOpen(true);
          }}
          className="px-4 py-2 text-xs font-medium bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <UserPlus className="w-3.5 h-3.5" />
          邀请新成员
        </button>
      </div>

      {/* 主体：左侧部门目录 + 右侧成员表 */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden">
        {/* 左侧部门树 */}
        <aside className="lg:col-span-3 og-card p-4 flex flex-col overflow-y-auto">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#767d8e] px-2 mb-2.5">
            组织部门
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSelectedDept('ALL');
                setPage(1);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                selectedDept === 'ALL'
                  ? 'bg-[#2563eb]/20 text-[#60a5fa] border border-[#60a5fa]/35 font-medium'
                  : 'text-[#cbd5e1] hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Users className="w-3.5 h-3.5" />
                全部成员
              </span>
              <span className="font-mono text-[11px] opacity-80">{db.users.length}</span>
            </button>

            {departments.map((dept) => {
              const active = selectedDept === dept.name;
              return (
                <button
                  key={dept.name}
                  type="button"
                  onClick={() => {
                    setSelectedDept(dept.name);
                    setPage(1);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563eb]/20 text-[#60a5fa] border border-[#60a5fa]/35 font-medium'
                      : 'text-[#a6abba] hover:bg-white/[0.05] hover:text-[#e6e9f2] border border-transparent'
                  }`}
                >
                  <span className="truncate">{dept.name}</span>
                  <span className="font-mono text-[11px] opacity-75">{dept.count}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* 右侧成员表格 */}
        <section className="lg:col-span-9 og-card flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#767d8e] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索姓名、邮箱或部门..."
                  className="h-8 pl-8 pr-3 w-56 text-xs rounded-lg border border-white/15 focus:outline-none"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value as '' | UserAccount['role']);
                  setPage(1);
                }}
                className="h-8 px-2.5 text-xs rounded-lg border border-white/15 focus:outline-none"
              >
                <option value="">全部角色</option>
                <option value="admin">超级管理员</option>
                <option value="operator">平台运营</option>
                <option value="viewer">只读审计</option>
              </select>
            </div>
            <span className="text-xs text-[#a6abba] tabular-nums">
              当前视图：{selectedDept === 'ALL' ? '全部部门' : selectedDept}（{filteredUsers.length} 人）
            </span>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-white/[0.08] text-xs">
              <thead className="bg-white/[0.03] sticky top-0 z-10">
                <tr className="text-left text-[#a6abba]">
                  <th className="px-4 py-3 font-medium">成员</th>
                  <th className="px-4 py-3 font-medium">所属部门</th>
                  <th className="px-4 py-3 font-medium">权限角色</th>
                  <th className="px-4 py-3 font-medium">账号状态</th>
                  <th className="px-4 py-3 font-medium">最近登录</th>
                  <th className="px-4 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {pagedUsers.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const roleMeta = ROLE_LABELS[u.role];
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {u.avatarUrl ? (
                            <img
                              src={u.avatarUrl}
                              alt={u.name}
                              className="w-8 h-8 rounded-full object-cover border border-white/20 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#38bdf8]/25 to-[#6366f1]/30 border border-[#60a5fa]/35 text-[#e6e9f2] font-semibold flex items-center justify-center shrink-0">
                              {u.name.slice(0, 1)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-[#e6e9f2] flex items-center gap-1.5">
                              <span>{u.name}</span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px]">
                                  当前账号
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-[#767d8e]">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#cbd5e1] whitespace-nowrap">{u.department || '未分配部门'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 ${roleMeta.cls}`}>
                          <Shield className="w-3 h-3" />
                          {roleMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {u.status === 'active' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> 已激活
                          </span>
                        ) : u.status === 'invited' ? (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <Clock className="w-3.5 h-3.5" /> 待首次设密
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-400">
                            <Ban className="w-3.5 h-3.5" /> 已停用
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#767d8e] tabular-nums whitespace-nowrap">
                        {u.lastLoginAt || '尚未登录'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isSelf ? (
                          <span className="text-[#767d8e]">—</span>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                toggleUserStatus(u.id);
                                toast.success(u.status === 'disabled' ? '已恢复该成员账号' : '已停用该成员账号');
                              }}
                              className="text-[#60a5fa] hover:underline cursor-pointer"
                            >
                              {u.status === 'disabled' ? '启用' : '停用'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteUserId(u.id)}
                              className="text-red-400 hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              移除
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {pagedUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-14 text-center text-[#767d8e]">
                      当前部门或筛选条件下暂无成员
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <DataTableFooter
            total={filteredUsers.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </section>
      </div>

      {/* 邀请成员弹窗 */}
      {inviteOpen && (
        <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleInviteSubmit}
            className="og-popover w-full max-w-md overflow-hidden animate-in zoom-in-95"
          >
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#e6e9f2]">邀请组织成员</h3>
              <OgCloseButton onClick={() => setInviteOpen(false)} />
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[#cbd5e1] mb-1">企业邮箱 *</label>
                <input
                  type="email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="member@company.com"
                  className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-[#cbd5e1] mb-1">成员姓名 *</label>
                <input
                  type="text"
                  value={inviteForm.name}
                  onChange={(e) => setInviteForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="输入姓名"
                  className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#cbd5e1] mb-1">所属部门</label>
                  <input
                    type="text"
                    list="og-dept-list"
                    value={inviteForm.department}
                    onChange={(e) => setInviteForm((f) => ({ ...f, department: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-white/15 focus:outline-none"
                  />
                  <datalist id="og-dept-list">
                    {departments.map((d) => (
                      <option key={d.name} value={d.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[#cbd5e1] mb-1">权限角色</label>
                  <select
                    value={inviteForm.role}
                    onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value as UserAccount['role'] }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-white/15 focus:outline-none"
                  >
                    <option value="operator">平台运营</option>
                    <option value="viewer">只读审计</option>
                    <option value="admin">超级管理员</option>
                  </select>
                </div>
              </div>
              {inviteError && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-600 text-xs">
                  {inviteError}
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-white/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="px-4 py-2 text-xs text-[#cbd5e1] border border-white/15 rounded-lg hover:bg-white/[0.06] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg cursor-pointer"
              >
                确认邀请
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={deleteUserId !== null}
        title="移除组织成员"
        description="确定将该成员从组织架构中移除吗？移除后该邮箱将无法登录控制台。"
        confirmLabel="确认移除"
        onCancel={() => setDeleteUserId(null)}
        onConfirm={() => {
          if (deleteUserId) {
            deleteUser(deleteUserId);
            toast.success('成员已移除');
          }
          setDeleteUserId(null);
        }}
      />
    </div>
  );
}
