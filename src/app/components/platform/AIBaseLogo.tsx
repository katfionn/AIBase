interface AIBaseLogoProps {
  size?: number;
  className?: string;
}

export function AIBaseLogo({ size = 32, className = '' }: AIBaseLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      aria-label="AIbase Logo"
    >
      <rect width="32" height="32" rx="8" fill="#070B14" />
      <path d="M16 6L26 24H21.2L16 14.2L10.8 24H6L16 6Z" fill="#38BDF8" />
      <circle cx="16" cy="21.5" r="2.5" fill="#6366F1" />
    </svg>
  );
}
