/**
 * The signature library, as the panel sees it: a list of stored PNGs and a way
 * to add one.
 *
 * Everything goes in as BYTES over `stamp:signatureAddBytes` – the page never
 * tells main which file to read. A PNG imported untouched is sent exactly as
 * the file holds it, so the stored image is byte for byte the one they picked;
 * a cleaned-up scan, or a JPEG that had to become a PNG, is encoded first.
 */

import { useCallback, useEffect, useState } from 'react';
import type { SignatureAsset } from '@shared/types';
import { describeError } from '@renderer/lib/describe-error';
import { encodePng, decodeImageFile } from './cleanup-canvas';
import type { Pixels } from './signature-cleanup';

export interface SignatureLibraryState {
  signatures: SignatureAsset[];
  busy: boolean;
  error: string | null;
  /**
   * Adds an image to the library. `cleaned` carries the pixels the import
   * dialog produced, or null to keep the chosen file as it is.
   */
  importFile(file: File, cleaned: Pixels | null): Promise<void>;
  /** Deletes a stored signature; the list becomes what the main process returns. */
  remove(signatureId: string): Promise<void>;
  dismiss(): void;
}

/** "arthur-signature.png" becomes "arthur-signature". */
export function labelFromFileName(name: string): string {
  const stem = name.replace(/\.[a-z0-9]+$/i, '').trim();
  return stem.length === 0 ? 'Signature' : stem;
}

/** True for a file the library can store without re-encoding it first. */
export function isStorablePng(file: File): boolean {
  return file.type.toLowerCase().includes('png') || /\.png$/i.test(file.name);
}

/** The two routes in, chosen so an untouched PNG is never re-encoded. */
async function storeImage(file: File, cleaned: Pixels | null): Promise<SignatureAsset> {
  const label = labelFromFileName(file.name);
  if (cleaned === null && isStorablePng(file)) {
    return window.librarius.stamp.signatureAddBytes(
      new Uint8Array(await file.arrayBuffer()),
      label
    );
  }
  const pixels = cleaned ?? (await decodeImageFile(file));
  return window.librarius.stamp.signatureAddBytes(await encodePng(pixels), label);
}

export function useSignatureLibrary(): SignatureLibraryState {
  const [signatures, setSignatures] = useState<SignatureAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void window.librarius.stamp
      .signatureList()
      .then((stored) => {
        if (!cancelled) setSignatures(stored);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(describeError(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [reloads]);

  const importFile = useCallback(async (file: File, cleaned: Pixels | null): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await storeImage(file, cleaned);
      setReloads((count) => count + 1);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  }, []);

  const remove = useCallback(async (signatureId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setSignatures(await window.librarius.stamp.signatureRemove(signatureId));
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  }, []);

  const dismiss = useCallback(() => setError(null), []);

  return { signatures, busy, error, importFile, remove, dismiss };
}
