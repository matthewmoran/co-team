// Canonical proof-of-concept locations (docs/12-proof-of-concept-plan.md and the
// "Canonical names" table in docs/README.md). Windows only, like Milestone 0.
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const POC_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const EVIDENCE_DIR = path.join(POC_DIR, 'evidence');

export const HOME = os.homedir();
export const LOCALAPPDATA = process.env.LOCALAPPDATA ?? path.join(HOME, 'AppData', 'Local');
export const APPDATA = process.env.APPDATA ?? path.join(HOME, 'AppData', 'Roaming');

/** The user's Copilot home. The PoC only ever reads it (safety rule 5). */
export const USER_COPILOT_DIR = path.join(HOME, '.copilot');
/** Demo repository and the E5 decoys live under %USERPROFILE%\.ct\poc\. */
export const CT_POC_DIR = path.join(HOME, '.ct', 'poc');
export const DEMO_REPO_DIR = path.join(CT_POC_DIR, 'demo');
/** Host folders, token files, run records and SDK state: %LOCALAPPDATA%\co-team\poc\. */
export const LOCAL_POC_DIR = path.join(LOCALAPPDATA, 'co-team', 'poc');
/**
 * The CLI's metadata folder when --cli-data-dir and VSCODE_CLI_DATA_DIR are not given. Not stated
 * in the help; inferred from the folder that exists on this machine. Only listed, never written:
 * C1 passes --cli-data-dir and checks this folder is unchanged.
 */
export const DEFAULT_CLI_DATA_DIR = process.env.VSCODE_CLI_DATA_DIR || path.join(HOME, '.vscode', 'cli');
/**
 * The agent folder the 1.148.0 supervisor logged to (`<this>\cli\agent-host-stable.log`) although
 * --cli-data-dir and --server-data-dir were given (P0 step 6, run 20261129T145444Z-P0-4). Only
 * listed, never written: C1 records a change of that log as an observation and fails on any other
 * change. VSCODE_AGENT_FOLDER (undocumented) is set for the host only when the owner opted in.
 */
export const DEFAULT_AGENT_FOLDER = process.env.VSCODE_AGENT_FOLDER || path.join(HOME, '.vscode-server');

/**
 * VS Code's user data folder, resolved the way VS Code does it (VSCODE_PORTABLE, a portable
 * `data` folder next to the install, VSCODE_APPDATA, then %APPDATA%), for the stable product.
 */
export function vscodeUserDataDir(installRoot) {
  if (process.env.VSCODE_PORTABLE) {
    return { dir: path.join(process.env.VSCODE_PORTABLE, 'user-data'), rule: 'VSCODE_PORTABLE' };
  }
  if (installRoot && existsSync(path.join(installRoot, 'data'))) {
    return { dir: path.join(installRoot, 'data', 'user-data'), rule: 'portable data folder' };
  }
  if (process.env.VSCODE_APPDATA) {
    return { dir: path.join(process.env.VSCODE_APPDATA, 'Code'), rule: 'VSCODE_APPDATA' };
  }
  return { dir: path.join(APPDATA, 'Code'), rule: 'default (%APPDATA%\\Code)' };
}
