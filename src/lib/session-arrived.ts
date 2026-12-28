import type { DocumentSession } from '@shared/types';
import { rememberParts } from './document-parts';
import { rememberPagesTooLarge } from './page-guard';

/** What must be remembered about a session's bytes before pdf.js loads them. */
export function sessionArrived(session: DocumentSession): void {
  rememberPagesTooLarge(session);
  rememberParts(session);
}
