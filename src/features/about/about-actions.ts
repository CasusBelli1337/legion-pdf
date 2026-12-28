/**
 * Opening About and Privacy, and following About's links. Both are left-pane
 * panels like Document Properties, so they push the page aside and never
 * cover it.
 */

import { PRODUCT_NAME, SOURCE_CODE_URL } from '@shared/product';
import { useAppStore } from '@renderer/app/store';

export const ABOUT_TOOL_ID = 'about';
export const PRIVACY_TOOL_ID = 'privacy';

export function openAbout(): void {
  useAppStore.getState().setActiveTool(ABOUT_TOOL_ID);
}

export function openPrivacy(): void {
  useAppStore.getState().setActiveTool(PRIVACY_TOOL_ID);
}

/** The public repository, in the attorney's browser (https only, via external-link.ts). */
export function openSourceCode(): void {
  void window.librarius.app.openExternal(SOURCE_CODE_URL).catch(() => undefined);
}

/** THIRD-PARTY-NOTICES.txt in the system's text viewer. */
export function openNotices(path: string): void {
  void window.librarius.app.openPath(path).catch(() => undefined);
}

/** The foot's "Licenses": asks main where the notices file is, then opens it – or says it is missing. */
export async function openLicenses(): Promise<void> {
  const { noticesPath } = await window.librarius.app.version();
  if (noticesPath !== null) {
    openNotices(noticesPath);
    return;
  }
  useAppStore
    .getState()
    .setError(
      `This copy of ${PRODUCT_NAME} is missing its list of licenses. Reinstall it to restore the list.`,
      null
    );
}
