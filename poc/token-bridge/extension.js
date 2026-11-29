// co-team PoC token bridge: a throwaway, unpublished VS Code extension (docs/12-proof-of-concept-
// plan.md, "Conventions for every experiment"). Its only command obtains the user's GitHub
// session through vscode.authentication.getSession and sends the access token to the waiting PoC
// runner over the named pipe named in the pairing code the runner printed (see protocol.js).
//
// The token exists only in memory: it is not written, logged, shown, put in a setting, an
// environment variable or a command line, and it is not kept after the send. Load it for one
// session without installing it: code --extensionDevelopmentPath=<absolute path of this folder>.
'use strict';

const vscode = require('vscode');
const { parsePairingCode, sendTokenOverPipe } = require('./protocol.js');

/**
 * Scopes the bridge is willing to request. Unverified: which scopes a dedicated host needs is
 * "Unverified: not researched" (docs/12, E2 step 2). The runner asks for the scopes listed in
 * AgentInfo.protectedResources, or its DEFAULT_GITHUB_SCOPES; anything outside this list is
 * refused here, so widening it is a deliberate edit by the owner.
 */
const ALLOWED_SCOPES = ['read:user', 'user:email', 'repo', 'workflow', 'read:org'];

const firstLine = (e) => String(e && e.message ? e.message : e).split(/\r?\n/)[0];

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
        confirmScopes: async (scopes) => {
          const choice = await vscode.window.showWarningMessage(
            `Send a GitHub access token for your signed-in account, with scopes [${scopes.join(', ') || 'none requested'}], to the co-team proof-of-concept runner on this machine? It stays in the runner's memory and is used only to authenticate its own agent host.`,
            { modal: true },
            'Send token',
          );
          return choice === 'Send token';
        },
        getToken: async (scopes) => {
          const session = await vscode.authentication.getSession('github', scopes, { createIfNone: true });
          return session ? { token: session.accessToken, scopes: session.scopes } : null;
        },
      });
      if (result.sent) vscode.window.showInformationMessage(`Token sent to the PoC runner (scopes granted: ${(result.scopes || []).join(', ') || 'not reported'}).`);
      else vscode.window.showWarningMessage(`Token not sent: ${result.reason}`);
    } catch (e) {
      vscode.window.showErrorMessage(`Token bridge: ${firstLine(e)}`);
    }
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
