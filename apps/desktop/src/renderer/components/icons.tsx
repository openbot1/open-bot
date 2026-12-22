/**
 * Shared stroke icon set (Nolane UI pass, 2026-12-22).
 *
 * One visual language for the shell: 24px grid, 1.7px stroke,
 * round caps/joins, currentColor. Decorative by default
 * (aria-hidden) — the adjacent text label or the button's
 * aria-label carries the meaning, so screen readers never hear
 * an emoji name glued to a nav label again.
 */
import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  bot: (<><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M8 4h8" /><circle cx="9" cy="13.5" r="0.6" fill="currentColor" /><circle cx="15" cy="13.5" r="0.6" fill="currentColor" /><path d="M9.5 16.5h5" /></>),
  dashboard: (<><rect x="3.5" y="3.5" width="7" height="9" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.5" /></>),
  plans: (<><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.5 6H15a3 3 0 0 1 3 3v6.5M6 8.5V15a3 3 0 0 0 3 3h6.5" strokeDasharray="3 3" /></>),
  store: (<><path d="M4 7l1.2-3h13.6L20 7M4 7h16M4 7v3a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 10V7M5.5 13.5V20h13v-6.5M9.5 20v-4h5v4" /></>),
  package: (<><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>),
  plug: (<><path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0V8zM12 16.5V21" /></>),
  grid: (<><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>),
  clock: (<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  link: (<><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 1 0-5.7-5.7L12 6.6M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 5.7 5.7L12 17.4" /></>),
  users: (<><circle cx="9" cy="8.5" r="3.5" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 5.6a3.5 3.5 0 0 1 0 5.8M17.8 14.8A5.5 5.5 0 0 1 20.5 20" /></>),
  monitor: (<><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M9 20.5h6M12 16.5v4" /></>),
  fleet: (<><path d="M4 16l1.5 4h13L20 16M12 16V5M12 5l6 7H6l6-7z" /></>),
  sliders: (<><path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="17" r="2" /></>),
  chat: (<><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-5 4v-14.5z" /></>),
  radio: (<><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M6 18a9 9 0 0 1 0-12M18 6a9 9 0 0 1 0 12" /></>),
  spark: (<><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3zM19 16.5l.8 2.2 2.2.8-2.2.8L19 22.5l-.8-2.2-2.2-.8 2.2-.8L19 16.5z" /></>),
  memory: (<><path d="M12 4a4 4 0 0 1 4 4c1.7.5 3 2 3 3.8 0 1.2-.6 2.3-1.5 3 .3.6.5 1.3.5 2.2a3.5 3.5 0 0 1-6 2.4V8a4 4 0 0 1 0-4zM12 4a4 4 0 0 0-4 4c-1.7.5-3 2-3 3.8 0 1.2.6 2.3 1.5 3-.3.6-.5 1.3-.5 2.2a3.5 3.5 0 0 0 6 2.4" /></>),
  canvas: (<><rect x="3.5" y="4" width="17" height="14" rx="2" /><circle cx="9" cy="9.5" r="1.6" /><path d="M4 16l5-4 3.5 3L16 12l4.5 4" /></>),
  tools: (<><path d="M14.5 6.5a4 4 0 0 1 5.2-3.8l-2.6 2.6 1 2.4 2.4 1a4 4 0 0 1-5.3 4.6L7 21.5a2 2 0 0 1-2.8-2.8l8.2-8.2a4 4 0 0 1 2.1-4z" /></>),
  globe: (<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5z" /></>),
  scroll: (<><path d="M7 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7M7 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2M7 4v16M10 9h6M10 13h6" /></>),
  mic: (<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" /></>),
  replay: (<><path d="M4.5 9a8 8 0 1 1-1 6M4 4v5h5M12 8v4.5l3 2" /></>),
  flask: (<><path d="M10 3h4M11 3v5.5L5.8 18a2 2 0 0 0 1.8 3h8.8a2 2 0 0 0 1.8-3L13 8.5V3M8 14.5h8" /></>),
  chart: (<><path d="M4 4v16h16M8 16v-5M12 16V8M16 16v-8" /></>),
  bolt: (<><path d="M13 2.5L4.5 13.5H11L9.5 21.5 19 10h-6.5L13 2.5z" /></>),
  puzzle: (<><path d="M10 4a2 2 0 1 1 4 0h6v6a2 2 0 1 0 0 4v6h-6a2 2 0 1 0-4 0H4v-6a2 2 0 1 0 0-4V4h6z" /></>),
  alarm: (<><circle cx="12" cy="13" r="7.5" /><path d="M12 9.5V13l2.5 1.8M5.5 3.5L3 6M18.5 3.5L21 6" /></>),
  gear: (<><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>),
  health: (<><path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.8c0 5.7-8 10.7-8 10.7z" /><path d="M6.5 12h3l1.5-2.5 2 4 1.5-1.5h3" /></>),
  pin: (<><path d="M9 4h6l-1 6 3.5 3.5H6.5L10 10 9 4zM12 13.5V21" /></>),
  eyeOff: (<><path d="M4 4l16 16M9.9 5.2A9.5 9.5 0 0 1 12 5c5 0 8.5 4.5 9.5 7-.5 1.2-1.6 2.8-3.2 4.2M6 7.5C4.2 8.8 3 10.7 2.5 12 3.5 14.5 7 19 12 19c1.4 0 2.7-.3 3.8-.9M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>),
  eye: (<><path d="M2.5 12C3.5 9.5 7 5 12 5s8.5 4.5 9.5 7c-1 2.5-4.5 7-9.5 7S3.5 14.5 2.5 12z" /><circle cx="12" cy="12" r="3" /></>),
  pencil: (<><path d="M16.5 4.5l3 3L8 19l-4 1 1-4L16.5 4.5z" /></>),
  copy: (<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>),
  trash: (<><path d="M4 7h16M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" /></>),
  dots: (<><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></>),
  plus: (<><path d="M12 5v14M5 12h14" /></>),
  chevronLeft: (<><path d="M14.5 5.5L8 12l6.5 6.5" /></>),
  chevronRight: (<><path d="M9.5 5.5L16 12l-6.5 6.5" /></>),
  search: (<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></>),
  paperclip: (<><path d="M20 12.5l-8.2 8.2a5 5 0 0 1-7-7L13 5.5a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4" /></>),
  send: (<><path d="M21 3L10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8 21 3z" /></>),
  stop: (<><rect x="6" y="6" width="12" height="12" rx="2" /></>),
  volume: (<><path d="M4 10v4h3.5L12 18V6L7.5 10H4zM15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10" /></>),
  image: (<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M4 17l5-4.5 3.5 3L16 12l4.5 4" /></>),
  file: (<><path d="M6 3h8l4 4v14H6V3zM14 3v4h4" /></>),
  check: (<><path d="M4.5 12.5l5 5L19.5 7" /></>),
  alert: (<><path d="M12 4L2.8 20h18.4L12 4zM12 10v4.5" /><circle cx="12" cy="17.2" r="0.7" fill="currentColor" /></>),
  info: (<><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><circle cx="12" cy="8" r="0.7" fill="currentColor" /></>),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
