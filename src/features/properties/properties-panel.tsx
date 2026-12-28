/**
 * Ctrl+D: what this PDF says about itself and what it is made of – title and
 * author, the file, the pages. Read only, in the left pane, so the document
 * stays in view beside it (it is never a dialog over the page). It follows
 * every edit: the facts are re-read from the bytes the tab now holds.
 */

import { Fragment } from 'react';
import type { DocumentSession } from '@shared/types';
import { useActiveSession } from '../../app/store';
import { NoDocumentState } from '../../app/shell/no-document-state';
import { TYPE } from '../../components/panel';
import type { FactGroup } from './document-facts';
import { FolderPath } from './folder-path';
import { useDocumentFacts } from './use-document-facts';

function Group({ group }: { group: FactGroup }) {
  return (
    <section className="flex flex-col gap-2 border-b border-armory-border px-4 py-3">
      <h3 className={TYPE.heading}>{group.title}</h3>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-ui">
        {group.facts.map((fact) => (
          <Fragment key={fact.label}>
            <dt className="text-xs leading-5 text-text-muted">{fact.label}</dt>
            <dd
              className={`break-words ${fact.quiet === true ? 'text-text-muted' : 'text-text-primary'}`}
            >
              {fact.path === undefined ? (
                fact.value
              ) : (
                <FolderPath path={fact.path} file={fact.file} />
              )}
            </dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

function PropertiesBody({ session }: { session: DocumentSession }) {
  const groups = useDocumentFacts(session);
  return (
    <div className="flex flex-col">
      <p
        className="truncate px-4 pt-3 text-ui font-medium text-text-primary"
        title={session.fileName}
      >
        {session.fileName}
      </p>
      {groups.map((group) => (
        <Group key={group.title} group={group} />
      ))}
      <p className={`px-4 py-3 ${TYPE.help}`}>
        To strip the author, dates and other hidden information before sending this out, use Remove
        hidden information in All tools.
      </p>
    </div>
  );
}

export function PropertiesPanel() {
  const session = useActiveSession();
  if (session === null) {
    return <NoDocumentState job="see its title, author, pages and PDF version" />;
  }
  return <PropertiesBody key={session.id} session={session} />;
}
