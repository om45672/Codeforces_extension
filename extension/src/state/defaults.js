import { SYSTEM, installCommand } from './platform.js';

let runnerPair = '';
/** The command that sets up the local runner and connects this install to it. */
export const installCmd = () => installCommand(SYSTEM, runnerPair);

/** Before the command is shown: puts in what connects this install to the runner, unless install.sh has done that already. */
export async function prepareInstallCommand() {
  const res = await chrome.runtime.sendMessage({ type: 'cfse:runner-pair' }).catch(() => null);
  runnerPair = res?.pair || '';
}
export const HEADERS_DIR = '~/.cf-side-editor/headers';

export const LANGUAGES = {
  cpp: {
    id: 'cpp',
    label: 'C++',
    ext: '.cpp',
    commentPrefix: '//',
    cfMatchPatterns: [
      /gnu\s+g\+\+23/i,
      /gnu\s+g\+\+20/i,
      /gnu\s+g\+\+17/i,
      /gnu\s+g\+\+/i,
      /clang\+\+/i,
      /g\+\+/i,
    ],
    acMatchPatterns: [
      /^c\+\+\s*23.*gcc/i,
      /^c\+\+\s*\d+.*gcc/i,
      /^c\+\+.*gcc/i,
      /^c\+\+/i,
    ],
  },
  c: {
    id: 'c',
    label: 'C',
    ext: '.c',
    commentPrefix: '//',
    cfMatchPatterns: [
      /gnu\s+gcc\s+c11/i,
      /gnu\s+gcc/i,
      /\bgcc\b.*\bc\b/i,
    ],
    acMatchPatterns: [
      /^c\s*\d*\s*\(gcc/i,
      /^c\s*\d*\s*\(/i,
    ],
  },
  python: {
    id: 'python',
    label: 'Python 3',
    ext: '.py',
    commentPrefix: '#',
    cfMatchPatterns: [
      /pypy\s*3/i,
      /python\s*3/i,
    ],
    acMatchPatterns: [
      /^python.*pypy/i,
      /^pypy/i,
      /^python.*cpython/i,
      /^python/i,
    ],
  },
  java: {
    id: 'java',
    label: 'Java',
    ext: '.java',
    commentPrefix: '//',
    cfMatchPatterns: [
      /java\s*21/i,
      /java\s*17/i,
      /java\s*11/i,
      /\bjava\b/i,
    ],
    acMatchPatterns: [
      /^java\s*\d*\s*\(/i,
    ],
  },
};

export const LANGUAGE_ORDER = ['cpp', 'c', 'python', 'java'];

export const DEFAULT_TEMPLATES = [
  {
    id: 'tpl-cpp-default',
    name: 'C++23 Fast IO',
    language: 'cpp',
    isDefault: true,
    code: `#include <bits/stdc++.h>
using namespace std;

using ll = long long;

void solve() {
    {{CURSOR}}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) {
        solve();
    }
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-cpp-single',
    name: 'C++23 Single Case',
    language: 'cpp',
    isDefault: false,
    code: `#include <bits/stdc++.h>
using namespace std;

using ll = long long;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    {{CURSOR}}
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-cpp-header',
    name: 'C++23 Problem Header',
    language: 'cpp',
    isDefault: false,
    code: `// Problem: {{PROBLEM_NAME}} ({{CONTEST_ID}}{{INDEX}})
// URL: {{URL}}
// Limits: {{TIME_LIMIT}} / {{MEMORY_LIMIT}}
// Date: {{DATE}}

#include <bits/stdc++.h>
using namespace std;

using ll = long long;
using ld = long double;
using pii = pair<int, int>;
using pll = pair<ll, ll>;

#ifdef LOCAL
#define dbg(x) cerr << "[dbg] " << #x << " = " << (x) << '\\n'
#else
#define dbg(x) ((void)0)
#endif

void solve() {
    {{CURSOR}}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) solve();
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-c-default',
    name: 'C17 Fast Starter',
    language: 'c',
    isDefault: true,
    code: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    {{CURSOR}}
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-python-default',
    name: 'Python 3 Fast IO',
    language: 'python',
    isDefault: true,
    code: `import sys

def solve() -> None:
    data = sys.stdin.buffer.read().split()
    if not data:
        return
    it = iter(data)
    {{CURSOR}}

if __name__ == "__main__":
    solve()
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-java-default',
    name: 'Java Fast IO',
    language: 'java',
    isDefault: true,
    code: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringBuilder sb = new StringBuilder();
        {{CURSOR}}
        System.out.print(sb.toString());
    }
}
`,
    updatedAt: 1700000000000,
  },
];

export const DEFAULT_SETTINGS = {
  autoOpen: true,
  hideSidebar: true,
  restylePage: false,
  panelWidthPct: 60,
  bottomHeightPx: 270,
  testsPosition: 'side',
  sidePaneWidthPx: 268,
  theme: 'dark',
  darkTheme: 'github-dark-default',
  lightTheme: 'github-light-default',
  statementZoom: 1,
  variableHints: true,
  confetti: true,
  autoTimer: false,
  minimap: false,
  fontSize: 14,
  fontFamily: 'auto',
  fontLigatures: true,
  tabSize: 4,
  wordWrap: false,
  autoSuggest: true,
  clangdEnabled: false,
  liveDiagnostics: true,
  language: 'cpp',
  cppCompiler: '',
  cppStd: 'c++23',
  cCompiler: '',
  cStd: 'c17',
  pythonBin: '',
  compileFlags: '',
  defineLocal: true,
  compareMode: 'tokens',
  floatEps: 1e-6,
  programTypeByLang: {},
  atcoderLanguageByLang: {},
  submitMode: 'background',
  openSubmissionOnFail: false,
  autoSaveToDisk: false,
  solutionsDir: '~/.cf-side-editor/solutions',
  syncTemplatesToDisk: true,
  debugMode: false,
  stressRuns: 500,
  stressSeconds: 60,
  autoSplitSamples: false,
  contestBar: true,
  submitGuard: true,
  keepHistory: true,
  notifyVerdict: true,
  bundleHeaders: true,
  vscodeFolder: '~/.cf-side-editor/workspace',
  githubSync: false,
  githubFolder: '',
  githubPush: true,
  revisitReminders: true,
  reportToOcd: true,
};

export function expandTemplatePlaceholders(code, problem) {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const replacements = {
    '{{PROBLEM_NAME}}': problem?.title || 'Problem',
    '{{CONTEST_ID}}': problem?.contestId || '',
    '{{INDEX}}': problem?.index || '',
    '{{URL}}': problem?.problemUrl || (typeof location !== 'undefined' ? location.href : ''),
    '{{DATE}}': dateStr,
    '{{TIME_LIMIT}}': problem?.timeLimitMs ? `${problem.timeLimitMs} ms` : '',
    '{{MEMORY_LIMIT}}': problem?.memoryLimitMb ? `${problem.memoryLimitMb} MB` : '',
  };

  let out = String(code ?? '');
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }

  const cursorToken = '{{CURSOR}}';
  const cursorIdx = out.indexOf(cursorToken);
  if (cursorIdx !== -1) {
    out = out.slice(0, cursorIdx) + out.slice(cursorIdx + cursorToken.length);
    return { code: out, cursorOffset: cursorIdx };
  }
  return { code: out, cursorOffset: null };
}

/** `patterns` names the list in LANGUAGES to go by: each site calls its compilers something else. */
export function pickBestCfProgramType(options, language, savedId, patterns = 'cfMatchPatterns') {
  if (!Array.isArray(options) || options.length === 0) return '';
  if (savedId && options.some((o) => String(o.value) === String(savedId))) {
    return String(savedId);
  }
  const lang = LANGUAGES[language];
  if (!lang) return String(options[0].value);
  for (const pattern of lang[patterns]) {
    const match = options.find((o) => pattern.test(o.label));
    if (match) return String(match.value);
  }
  return '';
}
