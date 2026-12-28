/**
 * The models, grouped by company, under the header. A company with no key shows
 * its models greyed out beside the way to add one, so the attorney can see what
 * a second key would bring.
 */

import { useState } from 'react';
import { Check } from 'lucide-react';
import type { AiProvider, AiSettings, CenturionModel } from '@shared/centurion-models';
import { HelpText, LINK_IN_ROW, TYPE } from '@renderer/components/panel';
import { chooseModel } from './centurion-setup-actions';
import { modelGroups } from './model-options';
import type { ModelGroup } from './model-options';

interface ModelRowProps {
  model: CenturionModel;
  isCurrent: boolean;
  disabled: boolean;
  onPick(): void;
}

function ModelRow({ model, isCurrent, disabled, onPick }: ModelRowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={isCurrent}
      onClick={onPick}
      // Muted, not dimmed: the notes are there to be read before a key is bought.
      className={`flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-text-primary transition-colors duration-150 hover:bg-armory-interactive disabled:cursor-not-allowed disabled:text-text-muted disabled:hover:bg-transparent ${
        isCurrent ? 'bg-armory-interactive' : ''
      }`}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-ui">{model.label}</span>
        <span className={`text-xs ${disabled ? '' : 'text-text-secondary'}`}>{model.note}</span>
      </span>
      {isCurrent && <Check size={14} className="mt-0.5 shrink-0 text-brand-400" aria-hidden />}
    </button>
  );
}

interface GroupProps {
  group: ModelGroup;
  currentId: string | null;
  onPick(modelId: string): void;
  onAddKey(provider: AiProvider): void;
}

function Group({ group, currentId, onPick, onAddKey }: GroupProps) {
  return (
    <section className="flex flex-col gap-0.5" aria-label={`${group.name} models`}>
      <div className="flex items-baseline justify-between px-2">
        <h4 className={TYPE.label}>{group.name}</h4>
        {!group.hasKey && (
          <button
            type="button"
            className={LINK_IN_ROW}
            aria-label={`Add key for ${group.name}`}
            onClick={() => onAddKey(group.provider)}
          >
            Add key
          </button>
        )}
      </div>
      {group.models.map((model) => (
        <ModelRow
          key={model.id}
          model={model}
          isCurrent={model.id === currentId}
          disabled={!group.hasKey}
          onPick={() => onPick(model.id)}
        />
      ))}
    </section>
  );
}

interface ModelPickerProps {
  settings: AiSettings;
  onAddKey(provider: AiProvider): void;
  onChosen(): void;
}

export function ModelPicker({ settings, onAddKey, onChosen }: ModelPickerProps) {
  const [error, setError] = useState<string | null>(null);

  async function pick(modelId: string): Promise<void> {
    const failure = await chooseModel(modelId);
    setError(failure);
    if (failure === null) onChosen();
  }

  return (
    <div className="-mx-2 flex flex-col gap-3">
      {modelGroups(settings).map((group) => (
        <Group
          key={group.provider}
          group={group}
          currentId={settings.modelId}
          onPick={(modelId) => void pick(modelId)}
          onAddKey={onAddKey}
        />
      ))}
      {error !== null && <HelpText tone="error">{error}</HelpText>}
    </div>
  );
}
