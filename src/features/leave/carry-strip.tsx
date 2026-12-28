/**
 * What a panel shows before its document is uploaded: the strip listing what
 * the PDF still carries, and the three ways on. Built from the panel kit and
 * placed in the panel's own column, so it pushes the panel's content and never
 * covers the page. The choices go where the panel's main button always is –
 * the action bar – so they are on screen however long the list is.
 */

import { useEffect } from 'react';
import {
  CARRIED_TITLE,
  DO_NOT_ASK_LABEL,
  REMOVE_HIDDEN_LABEL,
  SEND_AS_IS_LABEL,
  asItIsOpenSentence,
  carriedLines,
} from '@shared/carried';
import { Button, CheckRow, Notice, TYPE } from '@renderer/components/panel';
import { answerCarry, setRemember, useCarryQuestion } from './carry-question';

export function CarryStrip({ docId }: { docId: string }) {
  const question = useCarryQuestion((state) => state.question);
  const remember = useCarryQuestion((state) => state.remember);
  // The panel closing or another tab coming forward is a "cancel", never a "send".
  useEffect(() => () => answerCarry('cancel'), [docId]);
  if (question === null || question.docId !== docId) return null;

  return (
    <Notice tone="warning" title={CARRIED_TITLE}>
      <ul className="flex list-disc flex-col gap-0.5 pl-4">
        {carriedLines(question.survey.items).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className={`my-1.5 ${TYPE.help}`}>{asItIsOpenSentence(question.survey.unsaved)}</p>
      <CheckRow label={DO_NOT_ASK_LABEL} checked={remember} onChange={setRemember} />
    </Notice>
  );
}

/** The strip's three buttons, for the panel's action bar while the question is up. */
export function CarryChoices() {
  return (
    <>
      <Button onClick={() => answerCarry('remove')}>{REMOVE_HIDDEN_LABEL}</Button>
      <Button onClick={() => answerCarry('go')}>{SEND_AS_IS_LABEL}</Button>
      <Button onClick={() => answerCarry('cancel')}>Cancel</Button>
    </>
  );
}
