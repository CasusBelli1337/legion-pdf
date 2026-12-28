/**
 * Keeps one broken piece of the window from taking the whole window with it.
 *
 * React removes everything it was drawing when a component throws while
 * rendering or cleaning up. In 0.10.0 a fault in the Export panel did exactly
 * that: the window went blank, and unsaved work in other tabs was out of reach
 * although nothing had happened to it. Documents and everything pending on them
 * live outside React (the stores, and the main process), so drawing again from
 * the same state is safe: this catches the fault, says so in plain words, and
 * offers to draw that piece again.
 */

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { BUTTON } from '@renderer/components/panel';
import { CRASH_WORDS } from './crash-words';
import type { CrashScope } from './crash-words';

interface CrashGuardProps {
  scope: CrashScope;
  children: ReactNode;
}

interface CrashGuardState {
  failed: boolean;
}

export class CrashGuard extends Component<CrashGuardProps, CrashGuardState> {
  override state: CrashGuardState = { failed: false };

  static getDerivedStateFromError(): CrashGuardState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // For a developer's console only: nothing here is sent anywhere.
    console.error('Legion PDF caught a fault while drawing:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex flex-col items-start gap-3 p-4">
        <p className="text-ui leading-relaxed text-text-primary">{CRASH_WORDS[this.props.scope]}</p>
        <button
          type="button"
          className={BUTTON.secondary}
          onClick={() => this.setState({ failed: false })}
        >
          Try again
        </button>
      </div>
    );
  }
}
