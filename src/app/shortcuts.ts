/**
 * A control's keyboard shortcut, said twice from one source: in the tooltip a
 * sighted attorney hovers ("Save (Ctrl+S)") and in `aria-keyshortcuts`, which a
 * screen reader announces. Every tooltip that names a key is built here, so the
 * two cannot say different things (shortcuts.test.ts holds the tooltips to it).
 */

import { herePlatform, keyLabel, platformKey, type PlatformId } from '@shared/platform';

/** The ARIA spelling of the key names the tooltips use (UI Events key values). */
const ARIA_KEY_NAMES: Readonly<Record<string, string>> = {
  Ctrl: 'Control',
  Esc: 'Escape',
  Del: 'Delete',
  Cmd: 'Meta',
};

/** "Ctrl+Shift+S" → "Control+Shift+S" ("Meta+Shift+S" on a Mac), as `aria-keyshortcuts` takes it. */
export function ariaKeyshortcuts(shortcut: string, platform: PlatformId = herePlatform()): string {
  return platformKey(shortcut, platform)
    .split('+')
    .map((key) => (platform === 'mac' && key === 'Ctrl' ? 'Meta' : (ARIA_KEY_NAMES[key] ?? key)))
    .join('+');
}

/**
 * A control's tooltip, shown by the app's one tooltip layer
 * (components/tooltip-layer.tsx) on hover AND on keyboard focus, which a
 * browser `title` never is. `aria-description` says the same to a screen reader.
 */
export interface TipProps {
  'data-tip': string;
  'aria-description': string;
  'data-tip-side'?: 'bottom' | 'top' | 'left' | 'right';
}

export interface ShortcutProps extends TipProps {
  'aria-keyshortcuts'?: string;
}

export function tipProps(text: string, side?: TipProps['data-tip-side']): TipProps {
  const props: TipProps = { 'data-tip': text, 'aria-description': text };
  return side === undefined ? props : { ...props, 'data-tip-side': side };
}

/** A tooltip with its key after it, and the same key for assistive technology. */
export function shortcutProps(
  text: string,
  shortcut: string | undefined,
  platform: PlatformId = herePlatform()
): ShortcutProps {
  if (shortcut === undefined) return tipProps(text);
  return {
    ...tipProps(`${text} (${keyLabel(shortcut, platform)})`),
    'aria-keyshortcuts': ariaKeyshortcuts(shortcut, platform),
  };
}
