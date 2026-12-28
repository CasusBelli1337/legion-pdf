/**
 * What a comment shows on the page besides pdf.js's own drawing of it: an
 * outline round the marked words while its card is open, the flash when the
 * panel points at it, and the dashed preview of the words a new comment is
 * being written about. None of it takes clicks; the page underneath stays
 * selectable.
 */

import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { Box } from '@renderer/components/viewer';
import { endFlash } from './comments-store';
import type { CommentFlash } from './comments-store';
import './comments.css';

const FLASH_MS = 1700;

function around(box: Box, pad: number): CSSProperties {
  return {
    left: box.left - pad,
    top: box.top - pad,
    width: box.width + pad * 2,
    height: box.height + pad * 2,
  };
}

export function OpenOutline({ boxes }: { boxes: readonly Box[] }) {
  return boxes.map((box, index) => (
    <div
      key={index}
      aria-hidden
      style={around(box, 2)}
      className="pointer-events-none absolute rounded-sm border-2 border-brand-500"
    />
  ));
}

/** Blinks round the comment, brings it into view, and clears itself. */
export function FlashRing({ boxes, flash }: { boxes: readonly Box[]; flash: CommentFlash }) {
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => {
    first.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
    const timer = window.setTimeout(() => endFlash(flash.seq), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash.seq]);
  return boxes.map((box, index) => (
    <div
      key={`${flash.seq}-${index}`}
      ref={index === 0 ? first : undefined}
      aria-hidden
      data-comment-flash
      style={around(box, 4)}
      className="comment-flash pointer-events-none absolute rounded-md border-2 border-brand-500 bg-brand-500/20"
    />
  ));
}

/** The words a new comment is about, until it is saved and the real highlight appears. */
export function DraftWords({ boxes }: { boxes: readonly Box[] }) {
  return boxes.map((box, index) => (
    <div
      key={index}
      aria-hidden
      style={around(box, 1)}
      className="pointer-events-none absolute rounded-sm border border-dashed border-brand-500 bg-brand-500/15"
    />
  ));
}
