/**
 * What the exhibit panel's two buttons do: stamp the label onto pages, or add
 * a divider page carrying it. Either one files the exhibit's bookmark in the
 * same op when bookmarking is on, so stamp and bookmark come off with one Undo.
 */

import type { DocumentSession } from '@shared/types';
import { clearedToStamp } from './exhibit-overlap';
import { exhibitBookmarkTitle, slipSheetReceipt, type ExhibitForm } from './exhibit-form';
import { describePageCount } from './page-range';
import type { StampRunner } from './use-stamp-runner';

export interface ExhibitActions {
  stamp(): void;
  slipSheet(): void;
}

export interface ActionInputs {
  session: DocumentSession;
  runner: StampRunner;
  form: ExhibitForm;
  pages: readonly number[];
  slipSheetAt: number;
  onStamped(appliedLabel: string): void;
}

const BOOKMARKED = ' and bookmarked it';

export function exhibitActions({
  session,
  runner,
  form,
  pages,
  slipSheetAt,
  onStamped,
}: ActionInputs): ExhibitActions {
  const applyStamp = (): Promise<void> =>
    runner.run('Stamping the exhibit', async () => {
      const bookmarkTitle = exhibitBookmarkTitle(form, form.label);
      const result = await window.librarius.stamp.exhibit(session.id, {
        label: form.label,
        pages: [...pages],
        position: form.position,
        fontSize: form.fontSize,
        margin: form.margin,
        bordered: form.bordered,
        ...(bookmarkTitle === undefined ? {} : { bookmarkTitle }),
      });
      // Count on from what landed on the page, and only once it has landed: a
      // stamp that failed leaves the label where the attorney left it.
      const label = result.detail.labelsApplied[0] ?? form.label;
      onStamped(label);
      const bookmarked = bookmarkTitle === undefined ? '' : BOOKMARKED;
      return `Stamped "${label}" on ${describePageCount(pages.length)}${bookmarked}. Save the document to keep it.`;
    });

  const stamp = (): void => {
    void clearedToStamp(session, form, pages).then((cleared) =>
      cleared ? applyStamp() : undefined
    );
  };

  const slipSheet = (): void => {
    void runner.run('Inserting the slip sheet', async () => {
      const label = form.label.trim();
      const bookmarkTitle = exhibitBookmarkTitle(form, label);
      await window.librarius.stamp.slipSheet(session.id, {
        label,
        atPage: slipSheetAt,
        fontSize: form.slipSheetFontSize,
        bordered: form.bordered,
        position: form.slipSheetPosition,
        ...(bookmarkTitle === undefined ? {} : { bookmarkTitle }),
      });
      // A divider page spends a label exactly as a stamp does, so the sequence
      // moves on: A used on a sheet means the next exhibit is B.
      onStamped(label);
      return slipSheetReceipt(label, slipSheetAt, bookmarkTitle !== undefined);
    });
  };

  return { stamp, slipSheet };
}
