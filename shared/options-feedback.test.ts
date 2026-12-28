import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_PANEL_IDS,
  FEEDBACK_TOOL_IDS,
  ESIGN_INTEREST_TOPIC,
  FEEDBACK_TOPICS,
  FEEDBACK_TOPIC_IDS,
  cleanFeedbackText,
  countCharacters,
  cutToCharacters,
} from './options-feedback';

const source = (path: string): string => readFileSync(resolve(import.meta.dirname, path), 'utf8');

const at = (...codes: number[]): string => String.fromCodePoint(...codes);
const ACUTE = at(0x301);
// Woman, joiner, scales, variation selector: one emoji a person sees as one character.
const JUDGE = at(0x1f469, 0x200d, 0x2696, 0xfe0f);

describe('feedback text', () => {
  it('counts characters as a person sees them', () => {
    expect(countCharacters('abc')).toBe(3);
    expect(countCharacters(`e${ACUTE}`)).toBe(1);
    expect(countCharacters(`${JUDGE} ok`)).toBe(4);
  });

  it('cuts at the limit without splitting a character', () => {
    expect(cutToCharacters('abcdef', 4)).toBe('abcd');
    expect(cutToCharacters(`ae${ACUTE}b`, 2)).toBe(`ae${ACUTE}`);
    expect(cutToCharacters('short', 10)).toBe('short');
  });

  it('removes control, invisible and direction-override characters but keeps line breaks', () => {
    const override = at(0x202e);
    const hidden = at(0x200b, 0xfeff, 0xe0041);
    const dirty = `  first${at(0)} line\r\nsecond${override} line${hidden}  `;
    expect(cleanFeedbackText(dirty)).toBe('first line\nsecond line');
  });

  it('keeps the joiner emoji are built with, and at most four accents on a letter', () => {
    expect(cleanFeedbackText(JUDGE)).toBe(JUDGE);
    expect(cleanFeedbackText(`a${ACUTE.repeat(9)}b`)).toBe(`a${ACUTE.repeat(4)}b`);
  });
});

describe('the closed lists a piece may name', () => {
  it('names every tool panel in the registry, and nothing else', () => {
    const registry = source('../src/app/tool-registry.ts');
    const ids = [...registry.matchAll(/\{ id: '([a-z-]+)', title:|(?:job|page)\('([a-z-]+)'/g)].map(
      (match) => match[1] ?? match[2]
    );
    expect(ids.length).toBeGreaterThanOrEqual(10);
    expect([...FEEDBACK_TOOL_IDS].sort()).toEqual(ids.filter((id) => id !== 'feedback').sort());
  });

  it('names every right-rail panel', () => {
    const panels = source('../src/app/shell/layout-store.ts');
    const ids = /RAIL_PANELS[^=]*=\s*\[([^\]]+)\]/.exec(panels)?.[1] ?? '';
    expect(ids.match(/'([a-z]+)'/g)?.map((id) => id.slice(1, -1))).toEqual([...FEEDBACK_PANEL_IDS]);
  });

  it('has ten topics with distinct ids and labels', () => {
    expect(new Set(FEEDBACK_TOPICS.map((topic) => topic.id)).size).toBe(10);
    expect(new Set(FEEDBACK_TOPICS.map((topic) => topic.label)).size).toBe(10);
  });

  it('files the e-signatures answer under a topic the feedback panel does not offer', () => {
    expect(FEEDBACK_TOPICS.map((topic) => topic.id)).not.toContain(ESIGN_INTEREST_TOPIC.id);
    expect(FEEDBACK_TOPIC_IDS).toEqual([
      ...FEEDBACK_TOPICS.map((topic) => topic.id),
      'esign-interest',
    ]);
  });
});
