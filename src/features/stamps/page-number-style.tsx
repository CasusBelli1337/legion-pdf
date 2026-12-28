/**
 * "How the numbers read": the styles, each named by what it looks like on the
 * page, and the Custom box where the page number and the total are plain words
 * put in with a button – never codes the attorney would have to know.
 */

import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import {
  Button,
  CheckRow,
  HelpText,
  INPUT,
  PanelSection,
  SPACE,
  TYPE,
} from '@renderer/components/panel';
import {
  PAGE_NUMBER_STYLES,
  PAGE_WORDS,
  TOTAL_WORDS,
  formProblem,
  formTemplate,
  insertAtCaret,
  previewLine,
  styleLabel,
  type PageNumberForm,
  type PageNumberStyle,
} from './page-number-format';

interface CustomWordingProps {
  value: string;
  problem: string | null;
  onChange(value: string): void;
}

function CustomWording({ value, problem, onChange }: CustomWordingProps) {
  const box = useRef<HTMLInputElement>(null);
  const insert = (words: string): void => {
    const input = box.current;
    const edit = insertAtCaret(
      value,
      words,
      input?.selectionStart ?? null,
      input?.selectionEnd ?? null
    );
    onChange(edit.text);
    // After React writes the new value, which leaves the caret at the end.
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(edit.caret, edit.caret);
    });
  };
  return (
    <div className={`${SPACE.field} pl-6`}>
      <input
        ref={box}
        value={value}
        aria-label="Custom wording"
        placeholder={`Page ${PAGE_WORDS}`}
        onChange={(event) => onChange(event.target.value)}
        className={INPUT}
      />
      <div className="flex flex-wrap gap-2">
        <Button icon={Plus} onClick={() => insert(PAGE_WORDS)}>
          Page number
        </Button>
        <Button icon={Plus} onClick={() => insert(TOTAL_WORDS)}>
          Total pages
        </Button>
      </div>
      {problem === null ? (
        <HelpText>
          Type your words, then click a button to put the number where the cursor is.
        </HelpText>
      ) : (
        <HelpText tone="error">{problem}</HelpText>
      )}
    </div>
  );
}

interface NumberStyleProps {
  form: PageNumberForm;
  /** The first and last numbers this run stamps, for the labels and the preview. */
  first: number;
  last: number;
  onPick(style: PageNumberStyle): void;
  onCustom(custom: string): void;
  /** More fields for the section, under the preview. */
  children?: ReactNode;
}

export function NumberStyleSection({
  form,
  first,
  last,
  onPick,
  onCustom,
  children,
}: NumberStyleProps) {
  const problem = formProblem(form);
  return (
    <PanelSection title="How the numbers read">
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="sr-only">How the numbers read</legend>
        {PAGE_NUMBER_STYLES.map((style) => (
          <CheckRow
            key={style}
            radio={{ name: 'page-number-style' }}
            label={styleLabel(style, first, last)}
            checked={form.style === style}
            onChange={() => onPick(style)}
          />
        ))}
      </fieldset>
      {form.style === 'custom' && (
        <CustomWording value={form.custom} problem={problem} onChange={onCustom} />
      )}
      {problem === null && (
        <p className={TYPE.help}>
          Preview:{' '}
          <span className="text-text-primary">{previewLine(formTemplate(form), first, last)}</span>
        </p>
      )}
      {children}
    </PanelSection>
  );
}
