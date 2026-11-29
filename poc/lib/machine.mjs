// One machine, one account, on the runner side (2026-11-29). The owner's ruling: the personal and
// the work account are never mixed on one computer; both are supported so that the tool can be
// built with one and then used with the other, each on its own computer.
//
// %LOCALAPPDATA%\co-team\poc\machine.json, written by `node poc\tools\setup-machine.mjs`, says which
// account this computer is set up for: `individual` (the personal Copilot Pro account) or
// `enterprise` (the work account on the job's Enterprise seat). It is the default for --account; a
// computer set up for one account refuses the other with exit 2, flag or no flag. A computer
// without machine.json counts as the personal computer it was before the file existed only when
// the personal expected-login file is there; otherwise the runners say it is not set up and stop.
// The token bridge applies the same rule (token-bridge/rendezvous.js expectedLoginFor).
import bindingLib from '../token-bridge/binding.js';
import { LOCALAPPDATA } from './paths.mjs';

export const MACHINE_FILE = bindingLib.machineFilePath(LOCALAPPDATA);
export const SETUP_MACHINE_COMMAND = bindingLib.SETUP_MACHINE_COMMAND;
export const ACCOUNT_LABEL = bindingLib.ACCOUNT_LABEL;

/** Which account this computer is set up for (binding.js readMachineAccount). */
export const readMachine = ({ localAppData = LOCALAPPDATA } = {}) => bindingLib.readMachineAccount(localAppData);

/**
 * The account a run uses: `flag` is the --account value or null. Returns { ok, account, reason,
 * machine }; when not ok, reason is one sentence naming the fix.
 */
export const resolveRunAccount = (flag, { localAppData = LOCALAPPDATA } = {}) => bindingLib.resolveAccount(flag ?? null, readMachine({ localAppData }));

/** One line for a dry run of a computer set up for the work account (the personal one prints nothing new). */
export const machineLine = (machine) => `This computer is set up for the ${ACCOUNT_LABEL[machine.account]} account (${machine.source}); --account is not needed, and the other account is refused here.`;
