/**
 * "Privacy" – docs/PRIVACY.md, shown in the left pane exactly as the repo
 * holds it: what the program sends, when, and where.
 */

import { SPACE } from '@renderer/components/panel';
import { useMemo } from 'react';
import { parseMarkdown } from './markdown-lite';
import { MarkdownView } from './markdown-view';
import { PRIVACY_MARKDOWN } from './privacy-text';

export function PrivacyPanel() {
  const blocks = useMemo(() => parseMarkdown(PRIVACY_MARKDOWN), []);
  return (
    <div className={SPACE.panel}>
      <MarkdownView blocks={blocks} />
    </div>
  );
}
