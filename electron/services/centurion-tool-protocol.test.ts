import { describe, expect, it } from 'vitest';
import { anthropicTools } from './anthropic';
import { CENTURION_TOOLS, toolDefinition } from './centurion-tool-protocol';
import { openAiTools } from './openai-provider';

describe('the tool catalogue offered to Centurion', () => {
  it('offers exactly the seven document tools, each with a schema', () => {
    expect(CENTURION_TOOLS.map((tool) => tool.name)).toEqual([
      'applyBates',
      'applyWatermark',
      'applyExhibitStamp',
      'applyPageNumbers',
      'setBookmarks',
      'suggestRedactions',
      'addSignatureFields',
    ]);
    for (const tool of CENTURION_TOOLS) {
      // Descriptions carry the "when to use it", which is what the model reads.
      expect(tool.description.length).toBeGreaterThan(120);
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(Object.keys(tool.inputSchema.properties).length).toBeGreaterThan(0);
      for (const key of tool.inputSchema.required) {
        expect(Object.keys(tool.inputSchema.properties)).toContain(key);
      }
    }
  });

  // Redaction is destruction, and e-sign fields are panel metadata: neither
  // tool ever runs against the bytes.
  it('keeps redaction and signature fields out of the main process', () => {
    expect(toolDefinition('suggestRedactions').runsIn).toBe('renderer');
    expect(toolDefinition('addSignatureFields').runsIn).toBe('renderer');
    for (const name of ['applyBates', 'applyWatermark', 'setBookmarks'] as const) {
      expect(toolDefinition(name).runsIn).toBe('main');
    }
  });

  it('tells the model a page list may be left out, except where it may not', () => {
    expect(toolDefinition('applyBates').inputSchema.required).not.toContain('pages');
    // An exhibit label belongs on named pages, never on a whole production.
    expect(toolDefinition('applyExhibitStamp').inputSchema.required).toContain('pages');
  });

  it('hands each SDK the name, description, and schema of every tool', () => {
    const anthropic = anthropicTools(CENTURION_TOOLS);
    expect(anthropic).toHaveLength(CENTURION_TOOLS.length);
    expect(anthropic[0]).toMatchObject({ name: 'applyBates', input_schema: { type: 'object' } });
    expect(String(anthropic[0]?.description)).toContain('Bates');

    const openAi = openAiTools(CENTURION_TOOLS);
    expect(openAi).toHaveLength(CENTURION_TOOLS.length);
    expect(openAi[0]).toMatchObject({
      type: 'function',
      name: 'applyBates',
      parameters: { type: 'object' },
    });
    expect(String(openAi[0]?.description)).toContain('Bates');
  });

  it('refuses to describe a tool that does not exist', () => {
    expect(() => toolDefinition('nonsense' as never)).toThrow(/Unknown tool/);
  });
});
