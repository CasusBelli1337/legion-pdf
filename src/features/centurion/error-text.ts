/**
 * What the panel shows when an ask fails. The taxonomy code arrives on the
 * terminal `ai:chunk` (`AiChunk.code`), typed by shared/; the thrown error
 * carries only the plain-English sentence, because Electron flattens an Error to
 * its message across IPC. This pairs that sentence with the code.
 */

import type { CenturionErrorCode } from '@shared/types';
import type { HeaderSection } from './centurion-setup';
import { PRODUCT_NAME } from '@shared/product';
import { describeError } from '@renderer/lib/describe-error';

export interface CenturionFailure {
  /** Code from main, or 'UNKNOWN' when the failure never reached the service. */
  code: CenturionErrorCode;
  /** Plain English, ready to render. Never a stack trace. */
  message: string;
}

const FALLBACK = `Centurion hit an unexpected problem. Try again; if it repeats, restart ${PRODUCT_NAME}.`;

export function readFailure(error: unknown, code?: CenturionErrorCode | null): CenturionFailure {
  const message = describeError(error);
  return {
    code: code ?? 'UNKNOWN',
    message: message === '' ? FALLBACK : message,
  };
}

/**
 * Which section of the header fixes each failure. Every code has a row, so a new
 * one does not compile until someone has decided. No credit is fixed on the
 * provider's billing page, not here: its sentence says so.
 */
const REMEDY: Readonly<Record<CenturionErrorCode, HeaderSection | null>> = {
  NO_KEY: 'keys',
  BAD_KEY: 'keys',
  NO_CREDIT: null,
  RATE_LIMIT: null,
  NETWORK: null,
  CONTEXT_TOO_LONG: 'context',
  BUSY: null,
  CLIPPED: null,
  DECLINED: null,
  MODEL_UNAVAILABLE: 'model',
  BAD_REQUEST: null,
  CANCELED: null,
  UNKNOWN: null,
};

export function sectionFor(failure: CenturionFailure): HeaderSection | null {
  return REMEDY[failure.code];
}
