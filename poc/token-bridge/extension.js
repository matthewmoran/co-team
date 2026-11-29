// co-team PoC token bridge: a throwaway, unpublished VS Code extension (docs/12-proof-of-concept-
// plan.md, "Conventions for every experiment"). Its only command obtains the user's GitHub
// session through vscode.authentication.getSession and sends the access token, with the account
// label VS Code reports for it, to the waiting PoC runner over the named pipe named in the pairing
// code the runner printed (see protocol.js).
//
// Account guard (owner constraint of 2026-11-29): only the owner's personal GitHub account may be
// used for testing, never the job's Enterprise seat. The bridge therefore asks VS Code's `github`
// provider only (never `github-enterprise`), lets the owner pick the account when several are
// signed in, shows the account in its consent dialog, and sends the label so that the runner can
// show it and compare it with the personal login the owner gave the runner.
//
// API used beyond getSession (not from the research notes; VS Code's published extension API,
// "Unverified: not researched"): AuthenticationSession.account.label; authentication.getAccounts
// (used only if present) and the `account` option of getSession; otherwise the long-standing
// `clearSessionPreference` option, which makes VS Code ask which account to use when more than one
// is signed in.
//
// The token and the label exist only in memory: they are not written, logged, put in a setting,
// an environment variable or a command line, and they are not kept after the send. Load it for
// one session without installing it: code --extensionDevelopmentPath=<absolute path of this folder>.
'use strict';

const vscode = require('vscode');
const { AUTH_PROVIDER_ID, parsePairingCode, sendTokenOverPipe } = require('./protocol.js');

/**
 * Scopes the bridge is willing to request: exactly the two a 1.148.0 dedicated host lists for
 * `copilotcli` on https://api.github.com (verified by run 20261129T145444Z-P0-4, root state before
 * sign-in). The runner asks for the scopes listed in AgentInfo.protectedResources, or its
 * DEFAULT_GITHUB_SCOPES; anything outside this list is refused here, so widening it (for example
 * to `repo`) is a deliberate edit by the owner, never something a runner can ask for.
 */
const ALLOWED_SCOPES = ['read:user', 'user:email'];

const firstLine = (e) => String(e && e.message ? e.message : e).split(/\r?\n/)[0];

/** The account to ask for: the owner's pick when several are signed in, if VS Code can list them. */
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

function activate(context) {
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
          const session = await vscode.authentication.getSession(AUTH_PROVIDER_ID, scopes, options);
          return session ? { token: session.accessToken, scopes: session.scopes, accountLabel: session.account ? session.account.label : null, provider: AUTH_PROVIDER_ID } : null;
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
