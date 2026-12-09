import { validatePasswordStrength } from '../../utils/validation';

interface PasswordStrengthIndicatorProps {
  password: string;
}

export function PasswordStrengthIndicator({
  password,
}: PasswordStrengthIndicatorProps) {
  if (!password) return null;

  const { strength, message } = validatePasswordStrength(password);

  const strengthConfig = {
    weak: {
      color: 'bg-red-500',
      textColor: 'text-red-400',
      width: 'w-1/3',
    },
    medium: {
      color: 'bg-yellow-500',
      textColor: 'text-yellow-400',
      width: 'w-2/3',
    },
    strong: {
      color: 'bg-green-500',
      textColor: 'text-green-400',
      width: 'w-full',
    },
  };

  const config = strengthConfig[strength];

  return (
    <div className="mt-2 space-y-1.5">
      {/* Progress Bar */}
      <div className="h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
        <div
          className={`h-full ${config.color} transition-all duration-300 ${config.width}`}
        />
      </div>

      {/* Strength Text */}
      <div className="flex items-center justify-between text-xs">
        <span className={`${config.textColor} font-medium`}>{message}</span>
        <span className="text-white/40">
          {strength === 'weak' && '需要更强的密码'}
          {strength === 'medium' && '建议使用更复杂的密码'}
          {strength === 'strong' && '密码强度良好'}
        </span>
      </div>

      {/* Hints */}
      {strength !== 'strong' && (
        <div className="text-xs text-white/40 space-y-0.5">
          <p>提示：包含大小写字母、数字和特殊字符可提高密码强度</p>
        </div>
      )}
    </div>
  );
}
