/**
 * Keys, one short form per company. This is the only place an API key is ever
 * typed, and the value goes straight to the main process: it is never put in
 * the store, in a log, or anywhere the renderer keeps state after this
 * component unmounts. A saved key is never shown again, only that there is one.
 */

import { useState } from 'react';
import { platformWords } from '@shared/platform';
import { AI_PROVIDERS, PROVIDERS } from '@shared/centurion-models';
import type { AiProvider, AiSettings } from '@shared/centurion-models';
import {
  BUTTON_SMALL,
  HelpText,
  INPUT,
  LINK_IN_ROW,
  PanelBody,
  PanelSection,
  PanelText,
  TYPE,
} from '@renderer/components/panel';
import { openInBrowser, removeKey, saveKey } from './centurion-setup-actions';

const promise = (): string =>
  `Your key is encrypted by ${platformWords().keyKeeper}, stored on this computer, and sent only to that company.`;

/** The owner's note (2026-12-27): the document text leaves the computer, so say what to arrange first. */
const SENSITIVE =
  'Before you use Centurion on anything sensitive or privileged, ask that company for zero data retention on your account, so it does not keep what you send.';

interface KeyEntryProps {
  provider: AiProvider;
  autoFocus: boolean;
  onSaved(): void;
  onError(message: string | null): void;
}

function KeyEntry({ provider, autoFocus, onSaved, onError }: KeyEntryProps) {
  const [key, setKeyValue] = useState('');
  const [saving, setSaving] = useState(false);
  const canSave = key.trim() !== '' && !saving;

  async function submit(): Promise<void> {
    if (!canSave) return;
    setSaving(true);
    onError(null);
    const failure = await saveKey(provider, key);
    setSaving(false);
    if (failure !== null) return onError(failure);
    setKeyValue('');
    onSaved();
  }

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-label={`${PROVIDERS[provider].name} API key`}
        placeholder={PROVIDERS[provider].keyHint}
        value={key}
        onChange={(event) => setKeyValue(event.target.value)}
        className={`${INPUT} font-mono`}
      />
      <button type="submit" disabled={!canSave} className={`shrink-0 ${BUTTON_SMALL.primary}`}>
        {saving ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}

interface ProviderKeyProps {
  provider: AiProvider;
  hasKey: boolean;
  /** Opened for this provider: the box is out, even over a saved key the company refused. */
  isWanted: boolean;
}

function ProviderKey({ provider, hasKey, isWanted }: ProviderKeyProps) {
  const [replacing, setReplacing] = useState(isWanted);
  const [error, setError] = useState<string | null>(null);
  const { name, keysUrl } = PROVIDERS[provider];

  async function remove(): Promise<void> {
    setReplacing(false);
    setError(await removeKey(provider));
  }

  return (
    <section className="flex flex-col gap-1.5" aria-label={`${name} key`}>
      <div className="flex items-baseline gap-3">
        <h4 className={`flex-1 ${TYPE.label}`}>{name}</h4>
        {hasKey ? (
          <>
            <span className={TYPE.help}>Key saved</span>
            {!replacing && (
              <button type="button" className={LINK_IN_ROW} onClick={() => setReplacing(true)}>
                Replace
              </button>
            )}
            <button type="button" className={LINK_IN_ROW} onClick={() => void remove()}>
              Remove
            </button>
          </>
        ) : (
          <button type="button" className={LINK_IN_ROW} onClick={() => openInBrowser(keysUrl)}>
            Get a key
          </button>
        )}
      </div>
      {(!hasKey || replacing) && (
        <KeyEntry
          provider={provider}
          autoFocus={isWanted || replacing}
          onSaved={() => setReplacing(false)}
          onError={setError}
        />
      )}
      {error !== null && (
        <div role="alert">
          <HelpText tone="error">{error}</HelpText>
        </div>
      )}
    </section>
  );
}

interface KeysFormProps {
  settings: AiSettings;
  keysFor: AiProvider | null;
}

export function KeysForm({ settings, keysFor }: KeysFormProps) {
  return (
    <div className="flex flex-col gap-4">
      {AI_PROVIDERS.map((provider) => (
        <ProviderKey
          // Reopened for another provider, the boxes start over.
          key={`${provider}-${keysFor ?? 'none'}`}
          provider={provider}
          hasKey={settings.keys[provider]}
          isWanted={keysFor === provider}
        />
      ))}
      <HelpText>{promise()}</HelpText>
      <HelpText>{SENSITIVE}</HelpText>
    </div>
  );
}

/** The panel before any key exists: the same form, with what it is for. */
export function FirstRun({ settings }: { settings: AiSettings }) {
  return (
    <PanelBody>
      <PanelSection title="Connect Centurion">
        <PanelText>
          Centurion answers questions about the document you have open. It runs on your own account
          with Anthropic or OpenAI, so paste an API key from either one.
        </PanelText>
      </PanelSection>
      <KeysForm settings={settings} keysFor={null} />
    </PanelBody>
  );
}
