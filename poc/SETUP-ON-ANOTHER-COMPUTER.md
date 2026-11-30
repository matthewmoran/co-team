# Setting up the proof of concept on another computer

This guide is for running the proof of concept on a second computer by yourself, with no operator. The usual case is your work computer, with your work GitHub account on your employer's Copilot Enterprise seat. The tooling was built and tested against a personal Copilot Pro account on another computer. A computer is set up for **one** account only, and the scripts refuse the other one, so the personal and the work account are never used on the same computer.

Each command below is typed in a normal terminal (Windows Terminal or PowerShell), **outside VS Code**, in the folder you cloned the repository into.

## What stays on this computer

- **Your answers.** The setup writes them under `%LOCALAPPDATA%\co-team\poc\`, outside the repository, and never prints them back: `machine.json` (which account this computer is for) and, for the work account, `enterprise\binding.json` (your work login, the kind of account, your employer's approval, a credit limit and the names to keep private).
- **All evidence of the work account.** Runs write it to `poc\evidence-private\enterprise\`: run folders, the work account's own credit ledger and its usage lines. Git ignores that folder (`poc\.gitignore`), and the runner refuses to write anything unless `git check-ignore` confirms this. It never leaves this computer.
- **Nothing is pushed from this computer.** Do not commit or push from this clone. To show someone a result, use the report command in step 9 and paste its output.

## Before you start: two things only you can confirm

1. **Your employer's approval.** Your employer must have approved running this tool with your work Copilot seat on this computer. That includes the VS Code Server component it starts (`code agent host`). The setup asks you this, and it stops unless you answer yes.
2. **The VS Code Server licence.** The agent host runs under the VS Code Server licence terms. On its first start it may show a licence notice. The runner never accepts it for you: it stops and shows you the text (step 8). Whether you may accept it for work use is for you and your employer to decide.

## Steps

1. **Install what the tooling needs.** Nothing is installed for you.
   - **VS Code 1.148.0 or later**, from https://code.visualstudio.com. Tick "Add to PATH", so that `code --version` works in a new terminal.
   - **Node.js 22.12 or later** (22 LTS), from https://nodejs.org, or with `winget install OpenJS.NodeJS.LTS`.
   - **Git for Windows**, from https://git-scm.com, or with `winget install Git.Git`.

   Open a new terminal afterwards, so that it finds the new programs.

2. **Clone the repository, on the branch the proof of concept lives on.** Use `git clone -b planning-docs-and-poc-preflight <the repository's address>`, then `cd` into the folder it creates. Without `-b` the clone lands on `main`, which has no `poc` folder yet; if that happened, run `git switch planning-docs-and-poc-preflight` in the clone. Do not copy or download the folder instead: the setup and the runners check that this is a git clone.

3. **Install the one dependency.** The `--ignore-scripts` flag makes sure no install script runs.

   ```powershell
   cd poc
   npm ci --ignore-scripts
   cd ..
   ```

4. **Sign in to GitHub in VS Code** with the account this computer is for. For the work account that is your work GitHub account (the Accounts icon, bottom left, then "Sign in with GitHub"). Use the ordinary GitHub sign-in, not "GitHub Enterprise Server". The tooling does not support an account on your company's own GitHub address yet.

5. **Run the setup.**

   ```powershell
   node poc\tools\setup-machine.mjs
   ```

   It first checks the prerequisites from steps 1 to 3. For anything missing it says what is missing and how to get it, then stops. Fix it and run the setup again. It then creates the demo repository it uses (`%USERPROFILE%\.ct\poc\demo`) if it is missing, and asks one question at a time:
   - **Which account is this computer for:** 1 personal, 2 work.
   - **Work:**
     - your work GitHub login;
     - the kind of account (1 an ordinary github.com account, 2 a company-managed account whose login ends with `_` and a short code, 3 your company's own GitHub address, which is not built yet);
     - your employer's approval (yes or no), and an optional note on where it is recorded;
     - the most credits the tool may spend in total;
     - names to keep out of all evidence (your employer's organization and enterprise names, internal host names), comma separated.
   - **Personal:** your personal login.

   Logins and names are not shown while you type. A good result ends with lines that start with `saved:` (they name fields, never values), then "Next, in this terminal" and two commands. If you run the setup again later, it shows what is already set and keeps it when you press Enter. `node poc\tools\setup-machine.mjs --show` lists which fields are set, never their values.

   If the setup says the computer is already set up for the other account, it has changed nothing. A computer is never switched silently.

6. **Run the self-test (optional, recommended).** It needs no account and starts no agent host: `node poc\selftest.mjs`. A good result ends with "N of N tests passed".

7. **Read what the first contact will do.** This command starts nothing:

   ```powershell
   node poc\preflight\p0-step8.mjs --sign-in-only --dry-run
   ```

   You do not need `--account`: the scripts use the account this computer is set up for. On the work computer, the output says the binding is complete ("values not shown"), and names the private evidence folder.

8. **The first contact: sign in, spend nothing.**

   ```powershell
   node poc\preflight\p0-step8.mjs --sign-in-only
   ```

   This starts a separate agent host in its own folders, signs it in with a token that VS Code gives it after you agree, reads the model list and the plan, asks for a session configuration, and stops. It creates no session, sends no prompt and spends no credits.
   - **The token dialog.** The dialog appears in the VS Code window titled **[Extension Development Host]**. That is the small helper window that runs the token bridge. If none is open, the runner opens it after about 10 seconds. When the window has picked up the request, the terminal prints "The bridge window answered after N ms; its pop-up is open in the VS Code window titled [Extension Development Host]". For the work account the dialog says it is your **WORK** account and offers only "Send token". It asks on every run.
   - **When no bridge window is open** (usual on a new computer): the runner opens it itself about 10 s after the "Owner: click ..." line and prints "No bridge answered within 10 s: opened the bridge window". The window then starts and its pop-up follows a few seconds later; on the personal computer the whole wait was 13.7 s.
   - **VS Code's own question, the first time** (Unverified: it was not captured, because the personal computer had already allowed the extension). The first time on a computer, VS Code itself will probably ask, before our dialog, whether the extension "co-team PoC token bridge" may use your GitHub account. Allow it; our "Send token" dialog follows. To take that permission back later: in VS Code's **Accounts** menu, choose the GitHub account, then **Manage Trusted Extensions**, and untick *co-team PoC token bridge*.
   - **How long it waits.** The run waits for your click up to 600 s (10 minutes) in all, and the terminal says so. The run stops if 600 s pass without your answer, and at once if the helper window is closed or reloaded while it waits. It then prints one sentence: nothing was signed in and nothing was spent. Close any old co-team pop-up that is still open in VS Code (answering an old one sends nothing), then run the same command again.
   - **On the terminal**, the account check shows the first two characters and the length of the account VS Code reported and of the expected login, then "match" or "no match".
   - **A good result:** no check is marked `fail`; `P0-08-sign-in-only` is marked `pass` ("stopped after resolveSessionConfig; no createSession, no turn"); the exit code is 0. The plan check `P0-08-account-plan` is usually `inconclusive`, because the host shows no plan before a turn. That is expected and does not change the exit code, but it makes the run's overall result "inconclusive" rather than "pass" (in `run.json` and in the report). On the personal computer a good first contact looked exactly like that: 31 checks passed, 1 inconclusive.
   - **When the runner opened the bridge window**, the check `P0-S-copilot-unchanged` may be `inconclusive` too, with entries that name `copilot-runtime.exe` and `Code.exe`, or processes that have ended, and the note "the runner opened a VS Code window in this run". That is VS Code's own Copilot starting with the new window, and it is fine (on the personal computer: 30 passed, 2 inconclusive). It is not fine if that check counts any entry as attributable: the check then fails, and the run is not good.
   - **If it stops with exit 3**, the host showed a licence notice or a question. Nothing was answered, and the text is printed. Read it. If you (and your employer) accept exactly that text, run the same command again with `--owner-accepted-terms <id>`, using the id it printed.
   - **Every other refusal** says what to fix in one sentence. Fix that and run it again.

9. **The report.** It prints a short, redacted summary of the newest run on this computer. Its first line says it is safe to paste into a chat or an issue.

   ```powershell
   node poc\tools\report.mjs
   ```

   For the first contact its "Result" line says "inconclusive", for the reason given in step 8. It passes the same checks as committed evidence before it prints anything. If a check still finds something, it prints nothing but the rule names, and you send only the run id.

## After the first contact

- **The first run with a prompt** is `node poc\preflight\p0-step8.mjs`, without `--sign-in-only`. It sends one prompt. On the personal account such a turn cost about 11 credits. The cost is counted in the work account's own ledger, against your credit limit, and the runner refuses a turn that would cross the limit.
- **Discovery.** The first turn records the shape of the seat's quota (its premium-request allowance) and stops further turns in that run. The plan check is `inconclusive` in that run. Then run the setup again. It shows what was recorded and asks whether later runs should compare against it. Answer yes once the numbers look right for your employer's plan.
- **The file-change test** is `node poc\preflight\p0-file-change.mjs`. It appends one line to the demo repository's `README.md` and restores it afterwards.
- **A personal-looking plan.** If a run shows a Copilot Pro-shaped plan on the work account, it stops: probably the wrong account is signed in to VS Code.
