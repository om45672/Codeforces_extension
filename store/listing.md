# Chrome Web Store listing

Everything the developer dashboard asks for, in its order. `npm run store` makes the package.

## Package

`release/cf-side-editor-store.zip`

## Store listing

**Description**

```
CF Side Editor puts a code editor beside the problem you are reading on Codeforces and AtCoder. Write your solution, submit it with your own login and watch the verdict come in, without leaving the page.

EDITOR
• C++, C, Python and Java, with suggestions, snippets, your own templates, and errors underlined while you type
• 20 themes, light and dark, for the page and the code together
• Your code is saved while you type, with a history of every submission

SUBMITTING
• One button fills in the judge's own submit form, and the live verdict shows up in the editor
• It asks before a doubtful submission, such as code that fails a sample
• The problems of a contest in a row, with what you solved and the time left

PRACTICE
• Rating and tags only when you ask, one at a time
• Editorials paragraph by paragraph
• Notes, and reminders to solve a problem again
• All hints stay closed while a contest runs

RUNNING TESTS
• A C++ and C compiler is built in. Press Run and the samples are checked, with nothing to install
• Deep recursion, bits/stdc++.h and the ordered set (pb_ds) work as on the judges
• Stress tests, custom checkers, a debug mode that finds the line of a bug, and a console for interactive problems
• Your code is compiled and run on your own computer
Python, Java or your own compilers need a small free program as well, the local runner. Settings shows the one command for it.

FOR MEMBERS OF OCD
OCD (ocd-repo.vercel.app) is a practice site for a college. If you use it in this browser:
• You can solve its problems on the site, with the same editor
• When a solution of yours is accepted, the extension tells OCD the judge, the problem and the number of the submission, so your progress updates by itself. Your code is never sent to OCD. You can turn reports from the judges' own pages off in Settings
• After you press "Enter contest" in an OCD contest, the extension brings you back to the contest from other tabs until it ends, you finish early or you close it
If you do not use OCD, none of this happens and nothing is sent to it.

PRIVACY
No advertising and no tracking. Your code, notes and settings stay in your browser. Your code goes to the judge when you press Submit.

Free and open source: https://github.com/om45672/Codeforces_extension
Not affiliated with Codeforces or AtCoder.
```

**Category:** Developer Tools
**Language:** English

**Store icon:** `store/icon-128.png`
**Screenshots**, in this order: the five files in `store/screenshots/`
**Small promo tile:** `store/promo-small-440x280.png`
**Marquee promo tile:** `store/promo-marquee-1400x560.png`
**Promo video, official URL:** leave empty

**Homepage URL:** https://om45672.github.io/Codeforces_extension/
**Support URL:** https://github.com/om45672/Codeforces_extension/issues
**Mature content:** no

## Privacy

**Single purpose**

```
Solving competitive programming problems beside their statement: a code editor next to problems on Codeforces and AtCoder, and on the practice site OCD that uses the same problems, which tests and submits the user's solution and shows the verdict.
```

**storage**

```
Keeps the user's code, tests, templates, notes, submission history and settings in the browser.
```

**scripting**

```
When the user presses Submit, the extension opens the judge's own submit page in a tab and uses scripting to fill in the code and language and press the submit button there. It is also used to read a problem's page in a tab after Codeforces has checked the browser. All injected code is part of the package.
```

**notifications**

```
Shows the verdict of a submission when the user is in another tab or program, and at most one reminder a day for problems the user chose to solve again.
```

**offscreen**

```
The built-in C++ compiler and the programs it makes run in web workers, so that a long computation does not block a page and can be stopped. A service worker cannot start workers, so an offscreen document does. It is opened when the user writes or runs code, and once after an installation or update to prepare the compiler. It closes itself after some minutes without use.
```

**alarms**

```
Schedules the daily reminder for problems the user chose to solve again, and tries again later when an accepted solution could not be reported to the OCD site.
```

**unlimitedStorage**

```
The code of every submission is kept as a history, together with drafts, tests and notes for each problem. Over months of practice this grows past the normal limit, and losing a user's code would be serious.
```

**Host permissions**

```
codeforces.com and its subdomains, atcoder.jp: showing the editor on problem pages, reading samples, limits and verdicts, and filling in the submit form with the user's own login.
ocd-repo.vercel.app: a practice site by the same developer. The editor runs on its problem pages, and accepted solutions are reported to it (judge, problem, submission number, never code), only for people who use that site in this browser.
localhost:3000: the same site while its developers run it on their own computer, to test it with the released extension.
kenkoooo.com: the public list of AtCoder problem difficulties, downloaded when the user asks for a difficulty.
127.0.0.1:27125: the optional local runner that the user installs to run tests with their own compiler. Requests carry a secret key.
```

**Remote code:** No, I am not using remote code.

The compiler (Clang, as WebAssembly) and its libraries are files of the package. The programs it runs are made on this computer from the code that the user writes in the editor, and run in WebAssembly without access to the browser, pages, files or the network. `wasm-unsafe-eval` in the manifest is for this.

**Data usage**, tick these two:

- Personally identifiable information: the user name on the judge, which the OCD page gets to check that it is the registered one
- Website content: the solutions the user submits to the judge, and which problems were accepted, for OCD

Then tick all three certifications. They are true: data is not sold, not used for anything unrelated to the purpose, and not used for credit or lending.

**Privacy policy URL:** https://om45672.github.io/Codeforces_extension/privacy.html

## Distribution

Free of charge, Public, all regions.

## Test instructions

No user name or password. Additional instructions:

```
1. Open https://codeforces.com/problemset/problem/4/A. The editor opens on the right. No account is needed to write code and use templates, themes and notes.
2. Submitting uses the reviewer's own Codeforces login. Without one, the submit page asks to sign in.
3. Paste a C++ solution and press Run. The built-in compiler checks it on the samples. Right after the installation the compiler is still being prepared, so the first run can take some seconds. Python and Java need the optional local runner, and Run then shows how to set it up. That is expected.
4. OCD (ocd-repo.vercel.app) is a practice site for members of one college and needs an approved account. Keeping people in a contest's tab only happens there, after they press "Enter contest" and agree to the rules shown, and ends when the contest does, when they press "Finish early" or when they close the tab. The code is in background/lock.js.
```
