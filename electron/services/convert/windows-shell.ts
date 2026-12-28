/**
 * Talking to Windows: PowerShell, and the path translation that makes a WSL
 * path something Word can open.
 *
 * In production this runs ON Windows and both halves are trivial —
 * `powershell.exe` is on the PATH and a path is already a Windows path. The
 * interesting case is development and the Vitest suite, which run in WSL2 on the
 * same machine: `powershell.exe` reaches the Windows host through interop (by
 * absolute path when the PATH carries no /mnt/c entries, which is this machine),
 * and `wslpath -w` turns /home/... into the \\wsl.localhost\... UNC path Office
 * can open. That is what lets the real Word COM path be integration-tested here
 * instead of only on the packaged build.
 *
 * Every spawn is async with a hard timeout. Office COM can hang on a modal
 * dialog nobody can see, and a frozen Legion PDF with no error is worse than
 * either a conversion that works or one that fails out loud.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { windowsPowerShellPath } from '../os-facts';
import { ConvertFailedError } from './types';

/** Where WSL's interop layer exposes the Windows PowerShell that always exists. */
const WSL_POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

const BASE_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

let powerShellPath: string | null | undefined;

/** The PowerShell to spawn, or null when this computer has none to reach. */
export function resolvePowerShell(platform: NodeJS.Platform = process.platform): string | null {
  if (powerShellPath !== undefined) return powerShellPath;
  if (platform === 'darwin') {
    // Office on a Mac cannot be driven this way, so nothing is looked for or started.
    powerShellPath = null;
  } else if (platform === 'win32') {
    // By full path, never by name: see os-facts.ts for what a bare name would run.
    const fixed = windowsPowerShellPath();
    powerShellPath = existsSync(fixed) ? fixed : null;
  } else if (existsSync(WSL_POWERSHELL)) {
    powerShellPath = WSL_POWERSHELL;
  } else {
    powerShellPath = spawnSync('powershell.exe', ['-NoProfile', '-Command', 'exit 0']).error
      ? null
      : 'powershell.exe';
  }
  return powerShellPath;
}

/** TEST SUPPORT: forget the cached probe so a suite can re-resolve. */
export function resetPowerShellCache(): void {
  powerShellPath = undefined;
}

/**
 * The path as Windows sees it. Identity on Windows; `wslpath -w` under WSL.
 * A path Windows cannot reach is a loud failure, never a silent wrong path.
 */
export function toWindowsPath(filePath: string): string {
  if (process.platform === 'win32') return filePath;
  const translated = spawnSync('wslpath', ['-w', filePath], { encoding: 'utf8' });
  const out = translated.stdout?.trim() ?? '';
  if (translated.error !== undefined || translated.status !== 0 || out === '') {
    throw new ConvertFailedError(
      `Could not work out the Windows location of ${filePath}, so Office could not open it.`
    );
  }
  return out;
}

export interface PowerShellResult {
  status: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** What one PowerShell run is started with: fixed arguments, plus values in its environment. */
export interface PowerShellInvocation {
  args: string[];
  /** Values the script reads as `$env:NAME`. Never part of the script text. */
  variables: Readonly<Record<string, string>>;
}

const VARIABLE_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * A fixed script plus the values it works on, kept apart.
 *
 * WHY the values travel in the environment: a file name is the one thing here
 * an outsider chooses, and PowerShell has no safe way to write one into script
 * text (a single-quoted string also ends on the curly quotes U+2018 to U+201B,
 * which is how "O’Brien.docx" used to break conversion and how a crafted name
 * could run a command). Command-line arguments are little better: PowerShell
 * re-reads its own command line, and a quote or a trailing backslash in a path
 * shifts what it sees. An environment variable is handed over by Windows as
 * the exact string and is never parsed by anything.
 *
 * WHY -EncodedCommand: the script itself then needs no file and no quoting.
 */
export function powerShellInvocation(
  script: string,
  variables: Readonly<Record<string, string>>
): PowerShellInvocation {
  for (const [name, value] of Object.entries(variables)) {
    if (!VARIABLE_NAME.test(name)) throw new Error(`Not a variable name: ${name}`);
    if (value.includes('\0')) {
      throw new ConvertFailedError('That file name cannot be passed to Office.');
    }
  }
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return { args: [...BASE_ARGS, '-EncodedCommand', encoded], variables: { ...variables } };
}

/** Under WSL only the variables named in WSLENV cross over to a Windows program. */
function childEnvironment(variables: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const names = Object.keys(variables);
  if (names.length === 0) return { ...process.env };
  const inherited = { ...process.env };
  const wslenv = [inherited['WSLENV'], ...names].filter(Boolean).join(':');
  return { ...inherited, ...variables, WSLENV: wslenv };
}

function runPowerShell(
  invocation: PowerShellInvocation,
  timeoutMs: number
): Promise<PowerShellResult> {
  const command = resolvePowerShell();
  if (command === null) {
    return Promise.reject(
      new ConvertFailedError('Windows PowerShell could not be found on this computer.')
    );
  }
  return new Promise((resolve, reject) => {
    const child = spawn(command, invocation.args, {
      windowsHide: true,
      env: childEnvironment(invocation.variables),
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr, timedOut });
    });
  });
}

/** Runs a fixed script over the given values (see `powerShellInvocation`). */
export function runPowerShellScript(
  script: string,
  variables: Readonly<Record<string, string>>,
  timeoutMs: number
): Promise<PowerShellResult> {
  return runPowerShell(powerShellInvocation(script, variables), timeoutMs);
}

/**
 * One short FIXED command, for probes. Never build `command` from a file name
 * or anything else a document or the renderer supplies. Resolves '' when
 * PowerShell cannot be run.
 */
export async function probePowerShell(command: string, timeoutMs = 20_000): Promise<string> {
  try {
    const result = await runPowerShell(powerShellInvocation(command, {}), timeoutMs);
    return result.status === 0 && !result.timedOut ? result.stdout.trim() : '';
  } catch {
    return '';
  }
}
