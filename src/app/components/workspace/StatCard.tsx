import { LucideIcon } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: string | number;
  icon?: LucideIcon;
  trend?: {
    value: string;
    isPositive: boolean;
  };
  color?: 'default' | 'green' | 'blue' | 'purple';
}

export function StatCard({ label, value, icon: Icon, trend, color = 'default' }: StatCardProps) {
  const colorClasses = {
    default: 'text-white',
    green: 'text-green-500',
    blue: 'text-blue-500',
    purple: 'text-purple-500',
  };

  return (
    <div className="p-4 bg-white/[0.04] border border-white/[0.08] rounded-xl">
      <div className="flex items-start justify-between mb-3">
        <div className="text-white/60 text-sm">{label}</div>
        {Icon && <Icon className="w-5 h-5 text-white/40" />}
      </div>

      <div className="flex items-end justify-between">
        <div className={`text-2xl font-bold ${colorClasses[color]}`}>
          {value}
        </div>

        {trend && (
          <div
            className={`text-xs font-medium ${
              trend.isPositive ? 'text-green-400' : 'text-red-400'
            }`}
          >
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </div>
        )}
      </div>
    </div>
  );
}
