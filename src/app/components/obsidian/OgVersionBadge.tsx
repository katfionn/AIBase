interface OgVersionBadgeProps {
  version: string;
  repoUrl?: string;
  hidden?: boolean;
}

export function OgVersionBadge({
  version,
  repoUrl = 'https://github.com/katfionn/AIBase',
  hidden = false,
}: OgVersionBadgeProps) {
  if (hidden) return null;
  const formattedVersion = version.startsWith('v') ? version : `v${version}`;

  return (
    <a
      href={repoUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={`查看 GitHub 仓库 (${formattedVersion})`}
      data-testid="og-version-badge"
      className="fixed bottom-3.5 right-4 z-30 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0b101e]/85 hover:bg-[#131c33]/95 border border-white/15 hover:border-[#4d8eff]/50 text-[11px] font-mono text-[#a6abba] hover:text-[#e6e9f2] shadow-[0_8px_22px_rgba(0,0,0,0.42)] backdrop-blur-md transition-all"
    >
      <svg
        viewBox="0 0 16 16"
        width="13"
        height="13"
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
      </svg>
      <span>{formattedVersion}</span>
    </a>
  );
}
