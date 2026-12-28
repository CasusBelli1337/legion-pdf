// #seam:ipc-contract
/**
 * The security policy of every IPC channel, as data. One row per channel says
 * what the handler can read, what it can write, whether it reaches the network,
 * and which request positions carry a path token. Three things consume it:
 *
 *   - the preload swaps a path for its token at each declared position;
 *   - `electron/ipc/guard.ts` swaps it back, refusing any token main did not
 *     issue for that use, before the handler sees a single argument;
 *   - `docs/references/ipc-security.md` is this table, rendered.
 *
 * A channel added to `shared/ipc.ts` without a row here does not compile, and
 * a handler cannot be registered for a channel that has no row.
 */

import type { InvokeChannel, SendChannel } from './ipc';
import type { PathUse } from './path-grants';
import { IPC_POLICY_ROWS } from './ipc-policy-table';

export interface PathArg {
  /** Where the token sits in the request: see `mapPathArgs` in ./path-grants. */
  at: string;
  use: PathUse;
}

export interface ChannelPolicy {
  /** What the handler can read. */
  reads: string;
  /** What the handler can write. */
  writes: string;
  /** Where on the network it can reach. */
  network: string;
  /** Request positions that carry a path token. Empty: the renderer names no path. */
  paths: readonly PathArg[];
  /** Who supplies any path the handler touches. */
  pathsFrom: string;
  /** What is checked beyond the argument schema every channel has. */
  checks: string;
  /** `ok`, or the residual risk in one sentence. */
  verdict: string;
}

export type GuardedChannel = InvokeChannel | SendChannel;

export const IPC_POLICY: Record<GuardedChannel, ChannelPolicy> = IPC_POLICY_ROWS;

export function policyOf(channel: string): ChannelPolicy | undefined {
  return Object.hasOwn(IPC_POLICY, channel) ? IPC_POLICY[channel as GuardedChannel] : undefined;
}

const HEADER = [
  'Channel',
  'Can read',
  'Can write',
  'Network',
  'Who supplies paths',
  'Checked how',
  'Verdict',
];

function cell(text: string): string {
  return text.replaceAll('|', '\\|');
}

function pathCell(policy: ChannelPolicy): string {
  const tokens = policy.paths.map((arg) => `token at \`${arg.at}\` (${arg.use})`).join(', ');
  return tokens.length === 0 ? policy.pathsFrom : `${policy.pathsFrom}; ${tokens}`;
}

/** The audit table in `docs/references/ipc-security.md`, one row per channel. */
export function renderPolicyTable(): string {
  const rows = Object.entries(IPC_POLICY).map(([channel, policy]) =>
    [
      `\`${channel}\``,
      policy.reads,
      policy.writes,
      policy.network,
      pathCell(policy),
      `argument schema; ${policy.checks}`,
      policy.verdict,
    ]
      .map(cell)
      .join(' | ')
  );
  const lines = [HEADER.join(' | '), HEADER.map(() => '---').join(' | '), ...rows];
  return lines.map((line) => `| ${line} |`).join('\n');
}
