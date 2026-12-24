/**
 * Bot avatar colour (UI-13, v0.62) — pure helpers, no React, no IPC.
 *
 * A bot's identity in the sidebar / chat header is a coloured circle
 * with its initial (no image upload — a colour is enough to tell bots
 * apart at a glance, and it needs no storage). The picker in BotForm
 * offers exactly these 8 colours; anything else stored on the bot
 * (an old value, a hand-edited settings file) falls back to the
 * default instead of rendering a broken style.
 */

/** The 8 picker colours (distinct, readable on light + dark). */
export const BOT_COLORS: string[] = [
  '#57534e', // stone
  '#5f7161', // sage
  '#65724d', // moss
  '#9d5c63', // clay rose
  '#b06a3b', // terracotta
  '#4e6e6a', // deep teal
  '#a98a3d', // ochre
  '#3f4a5a', // ink slate
];

/** Colour used when a bot has none stored (or an unknown one). */
export const BOT_COLOR_DEFAULT = BOT_COLORS[0] as string;

/** True when the value is one of the picker colours. */
export function isBotColor(value: unknown): value is string {
  return typeof value === 'string' && BOT_COLORS.includes(value);
}

/** Pre-Obsidian picker colours mapped to their nearest new equivalent,
 * so existing bots keep a distinct identity colour instead of all
 * falling back to stone (and BotForm saves the mapped value). */
const LEGACY_BOT_COLORS: Record<string, string> = {
  '#2563eb': '#3f4a5a', // blue -> ink slate
  '#16a34a': '#5f7161', // green -> sage
  '#db2777': '#9d5c63', // pink -> clay rose
  '#ea580c': '#b06a3b', // orange -> terracotta
  '#0891b2': '#4e6e6a', // cyan -> deep teal
  '#ca8a04': '#a98a3d', // amber -> ochre
  '#475569': '#57534e', // slate -> stone
  '#7c3aed': '#65724d', // legacy violet -> moss
};

/** Display colour for a bot: its stored colour when valid, the mapped
 * equivalent for a legacy colour, else default. */
export function botColor(color: unknown): string {
  if (isBotColor(color)) return color;
  if (typeof color === 'string' && LEGACY_BOT_COLORS[color]) return LEGACY_BOT_COLORS[color] as string;
  return BOT_COLOR_DEFAULT;
}

/** Avatar letter: the first non-space character, upper-cased. */
export function botInitial(name: string): string {
  const first = name.trim().charAt(0);
  return first ? first.toUpperCase() : '?';
}
