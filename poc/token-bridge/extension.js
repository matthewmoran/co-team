// co-team PoC token bridge: a throwaway, unpublished VS Code extension (docs/12-proof-of-concept-
// plan.md, "Conventions for every experiment"). It obtains the owner's GitHub session through
// vscode.authentication.getSession and sends the access token, with the account label VS Code
// reports for it, to the waiting PoC runner over the named pipe the runner serves (protocol.js).
//
// One click (2026-11-29, owner feedback). The extension activates on startup (onStartupFinished)
// and polls the runner's request file, %LOCALAPPDATA%\co-team\poc\bridge\request.json, about once
// a second (rendezvous.js). For a fresh request it runs the send flow by itself: it reads the
// owner's expected personal login from %LOCALAPPDATA%\co-team\poc\expected-github-login.txt, asks
// VS Code for that account directly (no account picker; if it is not signed in, it says so in one
// sentence, sends nothing, and tries again when the sign-ins change), and shows one modal dialog
// naming the account and the scopes with two buttons: "Send token" (this run only) and "Send for
// every test run until this window closes" (a standing consent held in memory only, shown as a
// status bar item that turns it off when clicked). The command "co-team PoC: Send GitHub token to
// runner" with the typed pairing code stays as the fallback.
//
// Account guard (owner constraint of 2026-11-29): only the owner's personal GitHub account may be
// used for testing, never the job's Enterprise seat. The bridge asks VS Code's `github` provider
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
    placeHolder: 'Pick your PERSONAL GitHub account. Never a work or enterprise account.',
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
  const handled = new Map(); // pipeId -> 'done' | 'waiting-for-account'
  let busy = false;

  const getAccountSession = async (login, scopes, { probeOnly }) => {
    const found = await accountFor(login);
    if (found.unsupported) return { notSignedIn: true };
    if (!found.account) return { notSignedIn: true };
    if (probeOnly) return {};
    const session = await vscode.authentication.getSession(AUTH_PROVIDER_ID, scopes, { createIfNone: true, account: found.account });
    return { session: sessionInfo(session) };
  };

  const ask = async ({ accountLabel, scopes, runId }) => vscode.window.showWarningMessage(
    rendezvous.consentText({ accountLabel, scopes, runId }),
    { modal: true, detail: 'Only your personal account is used for testing. "Send for every test run until this window closes" is kept in memory only; the status bar item turns it off.' },
    rendezvous.BUTTONS.once,
    rendezvous.BUTTONS.standing,
  );

  const poll = async () => {
    if (busy) return;
    const r = rendezvous.readRequestFile(rendezvous.requestFilePath());
    if (r.state !== 'fresh' || handled.get(r.request.pipeId) === 'done') return;
    if (handled.get(r.request.pipeId) === 'waiting-for-account') return;
    busy = true;
    try {
      const result = await rendezvous.autoSend({
        request: r.request,
        expectedLogin: rendezvous.readExpectedLoginFile(rendezvous.expectedLoginPath()),
        getAccountSession,
        ask,
        consent,
        sendTokenOverPipe,
        allowedScopes: ALLOWED_SCOPES,
      });
      handled.set(r.request.pipeId, result.notSignedIn ? 'waiting-for-account' : 'done');
      showStanding();
      // Every send is announced; one made under the standing consent says so, so an unexpected run stands out.
      if (result.sent) vscode.window.showInformationMessage(`co-team PoC: token for "${result.accountLabel}" sent to run ${r.request.runId}${result.askedOwner === false ? ' without asking (standing consent; the status bar item turns it off)' : ''}.`);
      else vscode.window.showWarningMessage(`co-team PoC: ${result.reason}.`);
    } catch (e) {
      handled.set(r.request.pipeId, 'done');
      vscode.window.showErrorMessage(`co-team PoC token bridge: ${firstLine(e)}`);
    } finally {
      busy = false;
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
      for (const [id, state] of handled) if (state === 'waiting-for-account') handled.delete(id);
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
            `Send a GitHub access token for the account "${accountLabel}", with scopes [${scopes.join(', ') || 'none requested'}], to the co-team proof-of-concept runner on this machine? Only your PERSONAL account may be used for testing, never a work or enterprise account. The runner shows this account name in its terminal and stops unless it matches the personal login you gave it. The token stays in the runner's memory and is used only to authenticate its own agent host.`,
            { modal: true },
            'Send token',
          );
          return choice === 'Send token';
        },
      });
      if (result.sent) vscode.window.showInformationMessage(`Token for "${result.accountLabel}" sent to the PoC runner (scopes granted: ${(result.scopes || []).join(', ') || 'not reported'}). Check the runner's terminal: it continues only if this is the personal login you gave it.`);
      else vscode.window.showWarningMessage(`Token not sent: ${result.reason}`);
    } catch (e) {
      vscode.window.showErrorMessage(`Token bridge: ${firstLine(e)}`);
    }
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
