# Obsidian Glass UI — Enterprise Admin Extension Kit (`obsidian-glass-ui-contrib`)

This directory stores a clean, standalone copy of the Enterprise Admin UI components and tokens created for **AIbase** on top of `katfionn/obsidian-glass-ui`, preserved for future upstream PR submission.

## Included Artifacts
- `tokens-admin.css` — Obsidian Glass dark-canvas CSS custom properties, `.modal-close-icon-btn` (34×34 circular close control), `.og-pagination` standard, and AIveo3-compatible `body.eco-mode` low-performance mode overrides.
- `OgRaytraceBackdrop.tsx` — GPU-composited ambient volumetric beams and RAF cursor glow that automatically disables in `eco-mode`.
- `OgCloseButton.tsx` — Standard 34×34 circular close button with crisp 16×16 stroke SVG.
- `OgSettingsHubCard.tsx` — Categorized settings hub section card featuring a vertical colored accent bar and rounded-square icon tile grid.
- `OgVersionBadge.tsx` — Compact bottom-right GitHub repository + version badge with automatic hiding in immersive views.

## Design Guidelines
1. Keep surface contrast high on dark obsidian (`#060913` canvas, `#e6e9f2` primary ink, `#a6abba` secondary ink).
2. Always honor `body.eco-mode` by disabling `backdrop-filter` blur and animated volumetric beams on lower-spec GPUs.
3. Preserve `34×34` circular close buttons on modals and drawers for consistent tactile ergonomics.
