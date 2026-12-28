/**
 * The two answers the viewer's search gives over a document with a page too
 * large to draw: Find's report names the page it left out, and the bare hit
 * list – whose callers cannot say a page was skipped – still refuses, so no
 * caller hands on fewer hits than the document holds without saying why.
 */

import { describe, expect, it } from 'vitest';
import type { TextMatch } from '@shared/types';
import { PageTooLargeError } from '../../lib/page-guard';
import type { SearchSurvey } from './document-survey';
import { ViewerController } from './viewer-controller';

const HIT: TextMatch = { page: 1, text: 'Ashgrove', index: 0, quads: [] };

function controllerFinding(pagesLeftOut: number[]): ViewerController {
  const controller = new ViewerController();
  const survey: SearchSurvey = {
    matches: [HIT],
    related: [],
    picturePages: [],
    sparsePages: [],
    unreadablePages: [],
    pagesLeftOut,
    approximate: 0,
    unplaced: 0,
    extraLetters: () => 0,
  };
  controller.attachSearch(async () => survey);
  return controller;
}

describe('the viewer search over a page too large to draw', () => {
  it('gives Find the hits and the page it left out', async () => {
    const report = await controllerFinding([2]).findReport('Ashgrove');
    expect(report).toEqual({ matches: [HIT], pagesLeftOut: [2] });
  });

  it('refuses the bare hit list rather than leave a page out unsaid', async () => {
    await expect(controllerFinding([2]).findText('Ashgrove')).rejects.toThrow(PageTooLargeError);
    await expect(controllerFinding([]).findText('Ashgrove')).resolves.toEqual([HIT]);
  });
});
