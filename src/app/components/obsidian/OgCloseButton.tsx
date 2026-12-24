interface OgCloseButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  className?: string;
}

export function OgCloseButton({
  onClick,
  ariaLabel = '关闭',
  className = '',
}: OgCloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`modal-close-icon-btn ${className}`}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  );
}
