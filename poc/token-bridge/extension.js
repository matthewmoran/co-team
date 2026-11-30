// co-team PoC token bridge: a throwaway, unpublished VS Code extension (docs/12-proof-of-concept-
// plan.md, "Conventions for every experiment"). It obtains the owner's GitHub session through
// vscode.authentication.getSession and sends the access token, with the account label VS Code
// reports for it, to the waiting PoC runner over the named pipe the runner serves (protocol.js).
//
// One click (2026-11-29, owner feedback). The extension activates on startup (onStartupFinished)
// and polls the runner's request file, %LOCALAPPDATA%\co-team\poc\bridge\request.json, about once
// a second (rendezvous.js). For a fresh request it runs the send flow by itself: it reads the
// expected login for the request's binding (the personal expected-login file, or on the work
// computer the work login in its binding file; a computer serves one account only), asks
// VS Code for that account directly (no account picker; if it is not signed in, it says so in one
// sentence, sends nothing, and tries again when the sign-ins change), and shows one modal dialog
// naming the account and the scopes with two buttons: "Send token" (this run only) and "Send for
// every test run until this window closes" (a standing consent held in memory only, shown as a
// status bar item that turns it off when clicked). The command "co-team PoC: Send GitHub token to
// runner" with the typed pairing code stays as the fallback.
//
// Old dialogs (2026-11-30, run 20261130T021254Z-P0-11). A modal dialog stays open after its run has
// ended, and VS Code's API offers no way to close it from code. Answering it then sends nothing and
// says "that test run has already ended" (protocol.js). Each request is tracked on its own, so an
// old dialog no longer blocks newer requests (rendezvous.js createRequestTracker). Whether VS Code
// shows a second modal dialog while the first is open, or only after it closes, is Unverified.
//
// Account guard (owner constraint of 2026-11-29; the enterprise binding added with the owner's
// approval the same day): a request names its binding. For `individual` the expected login is the
// personal one (expected-github-login.txt); for `enterprise` it is the work login in the machine-
// local binding file (binding.js), and the dialog says it is the WORK account and offers no standing
// consent. An unknown binding is refused. The bridge asks VS Code's `github` provider
// only (never `github-enterprise`), sends only for the expected login, and sends the label so the
// runner can compare it with the same login.
//
// API used beyond getSession (not from the research notes; VS Code's published extension API,
// "Unverified: not researched"): AuthenticationSession.account.label; authentication.getAccounts
// and the `account` option of getSession; authentication.onDidChangeSessions; for the fallback
// command without getAccounts, the `clearSessionPreference` option.
//
// The token and the label exist only in memory: nothing is written to disk or settings, logged,
// or put in an environment variable or a command line, and they are not kept after the send. Load
// it for one session without installing it: code --extensionDevelopmentPath=<absolute path of this
// folder>.
'use strict';

const vscode = require('vscode');
const { AUTH_PROVIDER_ID, parsePairingCode, sendTokenOverPipe } = require('./protocol.js');
const rendezvous = require('./rendezvous.js');
const bindingLib = require('./binding.js');

/** The account this computer is set up for (machine.json; one machine, one account), for the fallback command's wording. */
const computerAccount = () => {
  const m = bindingLib.readMachineAccount(process.env.LOCALAPPDATA);
  return m.ok ? m.account : 'individual';
};

/**
 * Scopes the bridge is willing to request: exactly the two a 1.148.0 dedicated host lists for
 * `copilotcli` on https://api.github.com (verified by run 20261129T145444Z-P0-4, root state before
 * sign-in). The runner asks for the scopes listed in AgentInfo.protectedResources, or its
 * DEFAULT_GITHUB_SCOPES; anything outside this list is refused here, so widening it (for example
 * to `repo`) is a deliberate edit by the owner, never something a runner can ask for.
 */
const ALLOWED_SCOPES = ['read:user', 'user:email'];
const POLL_MS = 1000;

const firstLine = (e) => String(e && e.message ? e.message : e).split(/\r?\n/)[0];

/** The account to ask for: the owner's pick when several are signed in, if VS Code can list them (fallback command). */
async function pickAccount() {
  if (typeof vscode.authentication.getAccounts !== 'function') return { account: null, listed: false };
  const accounts = await vscode.authentication.getAccounts(AUTH_PROVIDER_ID);
  if (accounts.length <= 1) return { account: accounts[0] ?? null, listed: true };
  const pick = await vscode.window.showQuickPick(accounts.map((a) => ({ label: a.label, account: a })), {
    title: 'co-team PoC token bridge: which GitHub account?',
    placeHolder: computerAccount() === 'enterprise' ? 'Pick your WORK GitHub account: this computer is set up for it. Never your personal account here.' : 'Pick your PERSONAL GitHub account. Never a work or enterprise account.',
    ignoreFocusOut: true,
  });
  return pick ? { account: pick.account, listed: true } : { cancelled: true };
}

/** The signed-in account whose label is `login` (any case), or null. Needs authentication.getAccounts. */
async function accountFor(login) {
  if (typeof vscode.authentication.getAccounts !== 'function') return { unsupported: true };
  const accounts = await vscode.authentication.getAccounts(AUTH_PROVIDER_ID);
  return { account: accounts.find((a) => String(a.label).toLowerCase() === login.toLowerCase()) ?? null };
}

const sessionInfo = (session) => (session ? { token: session.accessToken, scopes: session.scopes, accountLabel: session.account ? session.account.label : null, provider: AUTH_PROVIDER_ID } : null);

function activate(context) {
  const consent = rendezvous.createConsentState();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.text = '$(key) co-team PoC: sending tokens';
  status.tooltip = 'Standing consent: the co-team PoC bridge sends your GitHub token to every test run until this window closes. Click to turn it off.';
  status.command = 'coteamPoc.tokenBridge.stopStanding';
  context.subscriptions.push(status);
  const showStanding = () => (consent.standing ? status.show() : status.hide());

  context.subscriptions.push(vscode.commands.registerCommand('coteamPoc.tokenBridge.stopStanding', () => {
    if (rendezvous.revokeStanding(consent)) vscode.window.showInformationMessage('co-team PoC: standing consent turned off; the next test run asks again.');
    showStanding();
  }));

  // ---------------------------------------------------------------- automatic flow
  // One entry per request (2026-11-30, run P0-11): a dialog left open by a run that has ended no
  // longer blocks newer requests, as one global "busy" flag did; VS Code cannot close it from code.
  const tracker = rendezvous.createRequestTracker();

  const getAccountSession = async (login, scopes, { probeOnly }) => {
    const found = await accountFor(login);
    if (found.unsupported) return { notSignedIn: true };
    if (!found.account) return { notSignedIn: true };
    if (probeOnly) return {};
    const session = await vscode.authentication.getSession(AUTH_PROVIDER_ID, scopes, { createIfNone: true, account: found.account });
    return { session: sessionInfo(session) };
  };

  // The personal binding offers "Send token" and the standing consent; the enterprise binding (the
  // WORK account) offers "Send token" only, every run (rendezvous.buttonsFor).
  const ask = async ({ accountLabel, scopes, runId, binding = 'individual', buttons = rendezvous.buttonsFor(binding) }) => vscode.window.showWarningMessage(
    rendezvous.consentText({ accountLabel, scopes, runId, binding }),
    { modal: true, detail: binding === 'individual' ? 'Only your personal account is used for personal test runs. "Send for every test run until this window closes" is kept in memory only; the status bar item turns it off.' : `This request is for the ${binding} binding: your WORK GitHub account on the job's Enterprise seat. There is no standing consent for it; you are asked every run.` },
    ...buttons,
  );

  const poll = async () => {
    const r = rendezvous.readRequestFile(rendezvous.requestFilePath());
    if (r.state !== 'fresh' || !tracker.shouldHandle(r.request.pipeId)) return;
    const pipeId = r.request.pipeId;
    tracker.start(pipeId);
    let notSignedIn = false;
    try {
      const result = await rendezvous.autoSend({
        request: r.request,
        expectedLogin: rendezvous.expectedLoginFor(r.request.binding),
        getAccountSession,
        ask,
        consent,
        sendTokenOverPipe,
        allowedScopes: ALLOWED_SCOPES,
      });
      notSignedIn = Boolean(result.notSignedIn);
      showStanding();
      // Every send is announced; one made under the standing consent says so, so an unexpected run stands out.
      if (result.sent) vscode.window.showInformationMessage(`co-team PoC: token for "${result.accountLabel}"${r.request.binding === 'enterprise' ? ' (WORK account, enterprise binding)' : ''} sent to run ${r.request.runId}${result.askedOwner === false ? ' without asking (standing consent; the status bar item turns it off)' : ''}.`);
      else vscode.window.showWarningMessage(`co-team PoC: ${result.reason}.`);
    } catch (e) {
      vscode.window.showErrorMessage(`co-team PoC token bridge: ${firstLine(e)}`);
    } finally {
      tracker.finish(pipeId, { notSignedIn });
    }
  };
  const timer = setInterval(() => {
    poll().catch(() => {});
  }, POLL_MS);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  // A request waiting for the personal account is tried again when the GitHub sign-ins change.
  if (vscode.authentication.onDidChangeSessions) {
    context.subscriptions.push(vscode.authentication.onDidChangeSessions((e) => {
      if (e.provider && e.provider.id !== AUTH_PROVIDER_ID) return;
      tracker.retryWaiting();
    }));
  }

  // ---------------------------------------------------------------- fallback: typed pairing code
  context.subscriptions.push(vscode.commands.registerCommand('coteamPoc.tokenBridge.send', async () => {
    const code = await vscode.window.showInputBox({
      title: 'co-team PoC token bridge',
      prompt: 'Paste the pairing code the PoC runner printed (starts with ctpoc1.)',
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => {
        try {
          parsePairingCode(v);
          return null;
        } catch (e) {
          return firstLine(e);
        }
      },
    });
    if (!code) return;
    try {
      const result = await sendTokenOverPipe({
        pairingCode: code,
        allowedScopes: ALLOWED_SCOPES,
        getSession: async (scopes) => {
          const picked = await pickAccount();
          if (picked.cancelled) return null;
          const options = picked.account ? { createIfNone: true, account: picked.account } : { createIfNone: true, clearSessionPreference: true };
          return sessionInfo(await vscode.authentication.getSession(AUTH_PROVIDER_ID, scopes, options));
        },
        confirmSend: async ({ scopes, accountLabel }) => {
          const choice = await vscode.window.showWarningMessage(
            computerAccount() === 'enterprise'
              ? `Send a GitHub access token for your WORK account "${accountLabel}", with scopes [${scopes.join(', ') || 'none requested'}], to the co-team proof-of-concept runner on this computer? This computer is set up for the work account (enterprise binding); the runner stops unless this is the work login in its binding file. The token stays in the runner's memory and is used only to authenticate its own agent host.`
              : `Send a GitHub access token for the account "${accountLabel}", with scopes [${scopes.join(', ') || 'none requested'}], to the co-team proof-of-concept runner on this machine? Only your PERSONAL account may be used for testing, never a work or enterprise account. The runner shows this account name in its terminal and stops unless it matches the personal login you gave it. The token stays in the runner's memory and is used only to authenticate its own agent host.`,
            { modal: true },
            'Send token',
          );
          return choice === 'Send token';
        },
      });
      if (result.sent) vscode.window.showInformationMessage(`Token for "${result.accountLabel}" sent to the PoC runner (scopes granted: ${(result.scopes || []).join(', ') || 'not reported'}). Check the runner's terminal: it continues only if this is the ${computerAccount() === 'enterprise' ? 'work login in its binding file' : 'personal login you gave it'}.`);
      else vscode.window.showWarningMessage(`Token not sent: ${result.reason}`);
    } catch (e) {
      vscode.window.showErrorMessage(`Token bridge: ${firstLine(e)}`);
    }
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
