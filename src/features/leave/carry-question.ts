/**
 * The question "this PDF still carries … – send it as it is?", held while the
 * strip that asks it is on screen. One at a time, tied to its document; a
 * newer question, or the strip going away, answers the older one "cancel" –
 * never left hanging, and never taken as "send".
 */

import { create } from 'zustand';
import type { LeaveSurvey } from '@shared/carried';

export type CarryChoice = 'go' | 'remove' | 'cancel';

export interface CarryAnswer {
  choice: CarryChoice;
  /** "Do not ask again for this document" was ticked. */
  remember: boolean;
}

interface CarryQuestion {
  docId: string;
  survey: LeaveSurvey;
  answer(answer: CarryAnswer): void;
}

interface CarryState {
  question: CarryQuestion | null;
  /** "Do not ask again for this document", as ticked while the strip is up. */
  remember: boolean;
}

export const useCarryQuestion = create<CarryState>(() => ({ question: null, remember: false }));

export function setRemember(remember: boolean): void {
  useCarryQuestion.setState({ remember });
}

/** True while the strip for this document is waiting for an answer. */
export function useCarryAsked(docId: string): boolean {
  return useCarryQuestion((state) => state.question?.docId === docId);
}

/** Settles the question on screen, if there is one, and takes the strip down. */
export function answerCarry(choice: CarryChoice): void {
  const { question, remember } = useCarryQuestion.getState();
  useCarryQuestion.setState({ question: null, remember: false });
  question?.answer({ choice, remember: choice === 'go' && remember });
}

/** Shows the strip in the panel that is sending, and resolves with what was pressed. */
export function askInPanel(docId: string, survey: LeaveSurvey): Promise<CarryAnswer> {
  answerCarry('cancel');
  return new Promise<CarryAnswer>((resolve) => {
    useCarryQuestion.setState({ question: { docId, survey, answer: resolve }, remember: false });
  });
}
