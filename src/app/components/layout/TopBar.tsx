import { Bell, User } from 'lucide-react';

export function TopBar() {
  return (
    <div className="h-16 border-b border-white/[0.08] bg-[#0a0a0a] flex items-center justify-between px-6">
      {/* Breadcrumb/Title */}
      <div className="flex items-center gap-4">
        <h1 className="text-lg font-medium">工作区</h1>
      </div>

      {/* Right side */}
      <div className="flex items-center gap-4">
        {/* Notifications */}
        <button className="p-2 rounded-lg hover:bg-white/[0.04] transition-colors">
          <Bell className="w-5 h-5 text-white/60" />
        </button>

        {/* User Menu */}
        <button className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-white/[0.04] transition-colors">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <User className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm text-white/80">用户</span>
        </button>
      </div>
    </div>
  );
}
