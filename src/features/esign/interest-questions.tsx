/**
 * The two questions and the thank-you. One click answers; once answered it
 * never asks again, unless the attorney presses "Change my answer".
 */

import { useEffect, useState } from 'react';
import type { FeedbackSendResult } from '@shared/options-feedback';
import {
  CHOICE,
  FIT_ITEM,
  FIT_ROW,
  HelpText,
  LINK,
  Notice,
  PanelSection,
} from '@renderer/components/panel';
import { isHandedOver } from '@renderer/features/feedback';
import {
  PRICE_CHOICES,
  USE_QUESTION,
  giveInterest,
  interestSetting,
  interestWords,
  priceQuestion,
  whereItGoes,
  whereItWent,
  type Interest,
} from './interest';

interface AnswerButtonProps {
  label: string;
  isChosen?: boolean;
  isBusy: boolean;
  className: string;
  onClick(): void;
}

function AnswerButton({ label, isChosen = false, isBusy, className, onClick }: AnswerButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={isChosen}
      disabled={isBusy}
      onClick={onClick}
      className={`${CHOICE.base} ${isChosen ? CHOICE.on : CHOICE.off} ${className}`}
    >
      {label}
    </button>
  );
}

interface QuestionsProps {
  wouldUse: boolean;
  isBusy: boolean;
  onWouldUse(): void;
  onAnswer(answer: Interest): void;
}

export function Questions({ wouldUse, isBusy, onWouldUse, onAnswer }: QuestionsProps) {
  return (
    <>
      <PanelSection title={USE_QUESTION}>
        <div className={FIT_ROW} role="group" aria-label={USE_QUESTION}>
          <AnswerButton
            label="Yes"
            isChosen={wouldUse}
            isBusy={isBusy}
            className={FIT_ITEM[2]}
            onClick={onWouldUse}
          />
          <AnswerButton
            label="No"
            isBusy={isBusy}
            className={FIT_ITEM[2]}
            onClick={() => onAnswer({ use: 'no' })}
          />
        </div>
      </PanelSection>
      {wouldUse && (
        <PanelSection title={priceQuestion()}>
          <div className="flex flex-col gap-1.5" role="group" aria-label={priceQuestion()}>
            {PRICE_CHOICES.map(({ id, label }) => (
              <AnswerButton
                key={id}
                label={label}
                isBusy={isBusy}
                className="w-full"
                onClick={() => onAnswer({ use: 'yes', price: id })}
              />
            ))}
          </div>
        </PanelSection>
      )}
    </>
  );
}

interface ThanksProps {
  answer: Interest;
  /** Null when it was given on an earlier day: where it went was said then. */
  result: FeedbackSendResult | null;
  onChange(): void;
}

export function Thanks({ answer, result, onChange }: ThanksProps) {
  return (
    <div role="status">
      <Notice
        tone="success"
        title="Thank you. Your answer helps decide whether to build this."
        action={
          <button type="button" onClick={onChange} className={LINK}>
            Change my answer
          </button>
        }
      >
        <p>{interestWords(answer)}</p>
        {result !== null && <HelpText>{whereItWent(result)}</HelpText>}
      </Notice>
    </div>
  );
}

/** Whether feedback can be sent today, so the sentence beside the questions is true. */
function useAddressSet(): boolean {
  const [isSet, setIsSet] = useState(false);
  useEffect(() => {
    let live = true;
    void window.librarius.feedback
      .status()
      .then((status) => {
        if (live) setIsSet(status.endpointSet);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return isSet;
}

export function InterestQuestions() {
  const [answered, setAnswered] = useState(interestSetting.read);
  const [wouldUse, setWouldUse] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [result, setResult] = useState<FeedbackSendResult | null>(null);
  const isAddressSet = useAddressSet();

  async function answer(next: Interest): Promise<void> {
    setIsBusy(true);
    const outcome = await giveInterest(next);
    setIsBusy(false);
    setResult(outcome);
    if (isHandedOver(outcome)) setAnswered(next);
  }

  function changeAnswer(): void {
    setAnswered(null);
    setWouldUse(false);
    setResult(null);
  }

  if (answered !== null) {
    return <Thanks answer={answered} result={result} onChange={changeAnswer} />;
  }
  return (
    <>
      <Questions
        wouldUse={wouldUse}
        isBusy={isBusy}
        onWouldUse={() => setWouldUse(true)}
        onAnswer={(next) => void answer(next)}
      />
      {result !== null && <Notice tone="error">{whereItWent(result)}</Notice>}
      <HelpText>{whereItGoes(isAddressSet)}</HelpText>
    </>
  );
}
