import { NavLink } from 'react-router';
import {
  LayoutDashboard,
  MessageSquare,
  Workflow,
  Palette,
  History,
  Settings,
  FolderOpen
} from 'lucide-react';

const navigation = [
  { name: '工作区', href: '/workspace', icon: LayoutDashboard },
  { name: '项目', href: '/workspace/projects', icon: FolderOpen },
  { name: '历史记录', href: '/workspace/history', icon: History },
  { name: '设置', href: '/settings', icon: Settings },
];

export function Sidebar() {
  return (
    <div className="w-64 bg-[#0a0a0a] border-r border-white/[0.08] flex flex-col">
      {/* Logo */}
      <div className="h-16 flex items-center px-6 border-b border-white/[0.08]">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <span className="text-white font-bold text-sm">P</span>
          </div>
          <span className="font-semibold text-lg">PFlow</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {navigation.map((item) => (
          <NavLink
            key={item.name}
            to={item.href}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-white/[0.08] text-white'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.04]'
              }`
            }
          >
            <item.icon className="w-5 h-5" />
            <span>{item.name}</span>
          </NavLink>
        ))}
      </nav>

      {/* Daemon Status */}
      <div className="p-4 border-t border-white/[0.08]">
        <div className="flex items-center gap-2 text-xs text-white/60">
          <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
          <span>Daemon 已连接</span>
        </div>
      </div>
    </div>
  );
}
