import { Outlet } from 'react-router';

export function AppShell() {
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white">
      <Outlet />
    </div>
  );
}
