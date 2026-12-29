/**
 * The shell: tabs, the toolbar, and under it the tools pane, the quick-tools
 * bar, the document, and the right-hand strip; then the status footer.
 *
 * Acrobat's arrangement, because that is the muscle memory an attorney brings:
 * All tools on the LEFT (shut until asked for), a floating bar of the everyday
 * tools beside the page, the document in the middle, and pages, bookmarks and
 * comments behind a slim strip on the RIGHT. The native menu bar is hidden
 * (electron/main.ts) and its actions live on the toolbar, so there is exactly
 * one chrome row above the document and the status footer below it.
 */

import { useEffect } from 'react';
import { DocumentRail } from '../components/thumbnails';
import { TooltipLayer } from '../components/tooltip-layer';
import { TextToolsHost } from '../features/stamps';
import { ViewerApiProvider } from '../components/viewer';
import { MarkupHost } from '../features/markup';
import { registerLayoutResponder } from '../lib/layout';
import { registerRasterResponder } from '../lib/rasterize';
import { closeDocument, openDialog, openPaths } from './document-actions';
import { registerExitResponder } from './exit-actions';
import { runMenuAction } from './menu-actions';
import { keepOneToolOn } from './shell/one-tool';
import { toggleSidePanel } from './shell/layout-store';
import { shellKeyAction, type ShellKeyAction } from './shell/shell-keys';
import { selectTool } from './tool-actions';
import { useAppStore } from './store';
import { FirstUseHint } from './shell/first-hint';
import { QuickTools } from './shell/quick-tools';
import { StatusFooter } from './shell/status-footer';
import { TabBar } from './shell/tab-bar';
import { MainToolbar } from './shell/toolbar';
import { ToolsPane } from './shell/tools-pane';
import { ViewerSlot } from './shell/viewer-slot';

const ON_KEY: Record<ShellKeyAction, () => void> = {
  open: () => void openDialog(),
  'put-tool-away': () => selectTool(),
  'side-panel': () => toggleSidePanel(),
};

function sessionFor(docId: string) {
  return useAppStore.getState().sessions.find((session) => session.id === docId);
}

function useShellWiring(): void {
  useEffect(() => registerRasterResponder(sessionFor), []);
  useEffect(() => registerLayoutResponder(sessionFor), []);
  useEffect(() => window.librarius.app.onMenuAction(runMenuAction), []);
  useEffect(() => keepOneToolOn(), []);
  // Quit and window close ask here first: marks and typed answers live only in this zone.
  useEffect(() => registerExitResponder(), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = shellKeyAction(event);
      if (action === null) return;
      if (action !== 'put-tool-away') event.preventDefault();
      ON_KEY[action]();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function App() {
  useShellWiring();

  return (
    <div className="flex h-full flex-col bg-armory-base text-text-primary">
      <TabBar onClose={(docId) => void closeDocument(docId)} />
      <ViewerApiProvider>
        <MainToolbar />
        <MarkupHost />
        <TextToolsHost />
        <div className="flex min-h-0 flex-1">
          <ToolsPane />
          <QuickTools />
          <ViewerSlot onOpenPaths={(paths) => void openPaths(paths)} />
          <DocumentRail />
        </div>
      </ViewerApiProvider>
      <FirstUseHint />
      <StatusFooter />
      <TooltipLayer />
    </div>
  );
}
