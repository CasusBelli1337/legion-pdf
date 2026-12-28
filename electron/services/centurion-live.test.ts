/**
 * Centurion against the REAL providers: every model on the list reads a
 * fictional document, cites the page, and proposes the right tool when asked to
 * act. Skipped unless CENTURION_LIVE=1 with a key for the provider, because it
 * spends real money (a few cents) and needs the network. Run before a release:
 * docs/references/release-proof.md.
 */

import { describe, expect, it } from 'vitest';
import { CENTURION_MODELS } from '@shared/centurion-models';
import type { AiProvider, CenturionModel } from '@shared/centurion-models';
import type { AiAskRequest, AiChunk, CenturionToolCall } from '@shared/types';
import { anthropicProvider } from './anthropic';
import type { CenturionProvider } from './centurion-provider';
import { CenturionService, MIN_MAX_TOKENS } from './centurion-service';
import type { CenturionToolHooks } from './centurion-tool-protocol';
import { openAiProvider } from './openai-provider';

const env = process.env;
const LIVE = env['CENTURION_LIVE'] === '1';
const KEYS: Record<AiProvider, string | undefined> = {
  anthropic: env['CENTURION_LIVE_ANTHROPIC_KEY'],
  openai: env['CENTURION_LIVE_OPENAI_KEY'],
};

const DOCUMENT = [
  '[Page 1]',
  'SUPERIOR COURT OF CALIFORNIA, COUNTY OF SANTA CLARA',
  'BRAMBLETON SUPPLY, INC., Plaintiff, v. HALVERSON DYNAMICS LLC, Defendant.',
  'Case No. 26CV000123. DECLARATION OF PRIYA NATARAJAN.',
  '1. I am the Chief Financial Officer of Brambleton Supply, Inc.',
  '[Page 2]',
  '2. On March 4, 2026, Halverson Dynamics LLC wired $48,250.00 to Brambleton.',
  '3. My Social Security number, which appears on the attached W-9, is 123-45-6789.',
].join('\n');

function providerFor(model: CenturionModel, apiKey: string): CenturionProvider {
  return model.provider === 'anthropic'
    ? anthropicProvider({ apiKey, model: model.id })
    : openAiProvider({ apiKey, model: model.id });
}

function payload(question: string, toolsEnabled: boolean): AiAskRequest {
  return {
    docId: 'live-doc',
    messages: [{ role: 'user', content: question }],
    maxTokens: MIN_MAX_TOKENS,
    documentText: DOCUMENT,
    contextLabel: 'the whole document, pages 1-2',
    toolsEnabled,
  };
}

/** Approves every card, and records what was approved. */
function approving(ran: CenturionToolCall[], proposed: string[]): CenturionToolHooks {
  return {
    summarize: (call) => {
      proposed.push(call.name);
      return `Run ${call.name}.`;
    },
    confirm: () => Promise.resolve({ verdict: 'approved', detail: 'Marked 1 instance on 1 page.' }),
    execute: (call) => {
      ran.push(call);
      return Promise.resolve('Done on 2 pages.');
    },
  };
}

describe.skipIf(!LIVE)('Centurion live, every model on the list', () => {
  for (const model of CENTURION_MODELS) {
    const apiKey = KEYS[model.provider];
    describe.skipIf(apiKey === undefined)(model.label, () => {
      const service = (tools?: CenturionToolHooks): CenturionService =>
        new CenturionService({
          provider: providerFor(model, apiKey ?? ''),
          ...(tools === undefined ? {} : { tools }),
        });

      it('answers from the document, cites the page, and streams', async () => {
        const chunks: AiChunk[] = [];
        const result = await service().ask(
          payload('How much was wired, on what date, and by whom?', false),
          (chunk) => chunks.push(chunk)
        );
        expect(result.stopReason).toBe('end_turn');
        expect(result.text).toContain('48,250');
        // A page cite in any of the forms models write: (p. 2), (pp. 1-2), (p. 2, para. 2).
        expect(result.text).toMatch(/\(pp?\.\s*[\d–-]*2[^)]*\)/);
        expect(chunks.filter((chunk) => chunk.text !== '').length).toBeGreaterThan(0);
        expect(result.outputTokens).toBeGreaterThan(0);
      }, 300_000);

      it('stops when the attorney starts a new conversation mid-answer', async () => {
        const stop = new AbortController();
        const chunks: AiChunk[] = [];
        const asking = service().ask(
          payload('Write a detailed 800-word summary of this declaration.', false),
          (chunk) => {
            chunks.push(chunk);
            // The first real words are the moment an attorney would click away.
            if (chunk.text !== '') stop.abort();
          },
          stop.signal
        );
        await expect(asking).rejects.toMatchObject({ code: 'CANCELED' });
        const arrived = chunks.length;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        // Nothing more arrives once the request has been ended.
        expect(chunks.length).toBe(arrived);
        expect(chunks.at(-1)).toMatchObject({ done: true, code: 'CANCELED' });
      }, 300_000);

      it('Bates stamps when asked, through an approved card', async () => {
        const ran: CenturionToolCall[] = [];
        const result = await service(approving(ran, [])).ask(
          payload(
            'Bates stamp every page, prefix MERIDIAN, starting at 1, six digits, bottom right.',
            true
          ),
          () => undefined
        );
        expect(ran.map((call) => call.name)).toEqual(['applyBates']);
        expect(ran[0]?.input).toMatchObject({ prefix: 'MERIDIAN', startNumber: 1, padWidth: 6 });
        expect(result.text.trim()).not.toBe('');
      }, 300_000);

      it('marks the Social Security number for redaction and destroys nothing itself', async () => {
        const ran: CenturionToolCall[] = [];
        const proposed: string[] = [];
        await service(approving(ran, proposed)).ask(
          payload('Mark the Social Security number in this declaration for redaction.', true),
          () => undefined
        );
        expect(proposed).toContain('suggestRedactions');
        // Redaction marks are placed by the window, never by the main process.
        expect(ran).toEqual([]);
      }, 300_000);
    });
  }
});
