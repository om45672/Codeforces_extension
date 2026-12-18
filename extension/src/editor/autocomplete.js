const MAX_SUGGESTIONS = 8;

const CPP_STATIC_ITEMS = [
  { label: 'vector', insertText: 'vector<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'pair', insertText: 'pair<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'string', insertText: 'string', detail: 'STL', kind: 'ty' },
  { label: 'map', insertText: 'map<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'unordered_map', insertText: 'unordered_map<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'set', insertText: 'set<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'multiset', insertText: 'multiset<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'unordered_set', insertText: 'unordered_set<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'priority_queue', insertText: 'priority_queue<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'queue', insertText: 'queue<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'stack', insertText: 'stack<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'deque', insertText: 'deque<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'array', insertText: 'array<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'bitset', insertText: 'bitset<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'tuple', insertText: 'tuple<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'sort()', insertText: 'sort()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'sort' },
  { label: 'reverse()', insertText: 'reverse()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'reverse' },
  { label: 'lower_bound()', insertText: 'lower_bound()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'lower_bound' },
  { label: 'upper_bound()', insertText: 'upper_bound()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'upper_bound' },
  { label: 'binary_search()', insertText: 'binary_search()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'binary_search' },
  { label: 'min_element()', insertText: 'min_element()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'min_element' },
  { label: 'max_element()', insertText: 'max_element()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'max_element' },
  { label: 'accumulate()', insertText: 'accumulate()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'accumulate' },
  { label: 'next_permutation()', insertText: 'next_permutation()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'next_permutation' },
  { label: 'unique()', insertText: 'unique()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'unique' },
  { label: 'iota()', insertText: 'iota()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'iota' },
  { label: 'fill()', insertText: 'fill()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'fill' },
  { label: 'gcd()', insertText: 'gcd()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'gcd' },
  { label: 'lcm()', insertText: 'lcm()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'lcm' },
  { label: 'popcount()', insertText: 'popcount()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'popcount' },
  { label: 'swap()', insertText: 'swap()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'swap' },
  { label: 'to_string()', insertText: 'to_string()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'to_string' },
  { label: 'stoll()', insertText: 'stoll()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'stoll' },
  { label: 'stoi()', insertText: 'stoi()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'stoi' },
  { label: 'memset()', insertText: 'memset()', cursorBack: 1, detail: 'C', kind: 'fn', matchText: 'memset' },
  { label: 'cout', insertText: 'cout << ', detail: 'stdout', kind: 'var' },
  { label: 'cin', insertText: 'cin >> ', detail: 'stdin', kind: 'var' },
  { label: 'cerr', insertText: 'cerr << ', detail: 'stderr', kind: 'var' },
  { label: 'nullptr', insertText: 'nullptr', detail: 'kw', kind: 'kw' },
  { label: 'continue', insertText: 'continue;', detail: 'kw', kind: 'kw' },
  { label: 'return', insertText: 'return ', detail: 'kw', kind: 'kw' },
];

const CPP_MEMBER_ITEMS = [
  { label: 'push_back()', insertText: 'push_back()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push_back' },
  { label: 'emplace_back()', insertText: 'emplace_back()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'emplace_back' },
  { label: 'pop_back()', insertText: 'pop_back()', detail: 'method', kind: 'fn', matchText: 'pop_back' },
  { label: 'push_front()', insertText: 'push_front()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push_front' },
  { label: 'pop_front()', insertText: 'pop_front()', detail: 'method', kind: 'fn', matchText: 'pop_front' },
  { label: 'push()', insertText: 'push()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push' },
  { label: 'pop()', insertText: 'pop()', detail: 'method', kind: 'fn', matchText: 'pop' },
  { label: 'top()', insertText: 'top()', detail: 'method', kind: 'fn', matchText: 'top' },
  { label: 'front()', insertText: 'front()', detail: 'method', kind: 'fn', matchText: 'front' },
  { label: 'back()', insertText: 'back()', detail: 'method', kind: 'fn', matchText: 'back' },
  { label: 'size()', insertText: 'size()', detail: 'method', kind: 'fn', matchText: 'size' },
  { label: 'empty()', insertText: 'empty()', detail: 'method', kind: 'fn', matchText: 'empty' },
  { label: 'clear()', insertText: 'clear()', detail: 'method', kind: 'fn', matchText: 'clear' },
  { label: 'resize()', insertText: 'resize()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'resize' },
  { label: 'reserve()', insertText: 'reserve()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'reserve' },
  { label: 'assign()', insertText: 'assign()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'assign' },
  { label: 'begin()', insertText: 'begin()', detail: 'method', kind: 'fn', matchText: 'begin' },
  { label: 'end()', insertText: 'end()', detail: 'method', kind: 'fn', matchText: 'end' },
  { label: 'rbegin()', insertText: 'rbegin()', detail: 'method', kind: 'fn', matchText: 'rbegin' },
  { label: 'rend()', insertText: 'rend()', detail: 'method', kind: 'fn', matchText: 'rend' },
  { label: 'insert()', insertText: 'insert()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'insert' },
  { label: 'erase()', insertText: 'erase()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'erase' },
  { label: 'find()', insertText: 'find()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'find' },
  { label: 'count()', insertText: 'count()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'count' },
  { label: 'contains()', insertText: 'contains()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'contains' },
  { label: 'lower_bound()', insertText: 'lower_bound()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'lower_bound' },
  { label: 'upper_bound()', insertText: 'upper_bound()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'upper_bound' },
  { label: 'first', insertText: 'first', detail: 'pair', kind: 'var' },
  { label: 'second', insertText: 'second', detail: 'pair', kind: 'var' },
  { label: 'substr()', insertText: 'substr()', cursorBack: 1, detail: 'string', kind: 'fn', matchText: 'substr' },
  { label: 'length()', insertText: 'length()', detail: 'string', kind: 'fn', matchText: 'length' },
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'string', kind: 'fn', matchText: 'append' },
  { label: 'c_str()', insertText: 'c_str()', detail: 'string', kind: 'fn', matchText: 'c_str' },
  { label: 'swap()', insertText: 'swap()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'swap' },
];

const PY_STATIC_ITEMS = [
  { label: 'range()', insertText: 'range()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'range' },
  { label: 'enumerate()', insertText: 'enumerate()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'enumerate' },
  { label: 'sorted()', insertText: 'sorted()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'sorted' },
  { label: 'reversed()', insertText: 'reversed()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'reversed' },
  { label: 'print()', insertText: 'print()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'print' },
  { label: 'input()', insertText: 'input()', detail: 'builtin', kind: 'fn', matchText: 'input' },
  { label: 'len()', insertText: 'len()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'len' },
  { label: 'map()', insertText: 'map()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'map' },
  { label: 'zip()', insertText: 'zip()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'zip' },
  { label: 'deque()', insertText: 'deque()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'deque' },
  { label: 'defaultdict()', insertText: 'defaultdict()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'defaultdict' },
  { label: 'Counter()', insertText: 'Counter()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'Counter' },
  { label: 'bisect_left()', insertText: 'bisect_left()', cursorBack: 1, detail: 'bisect', kind: 'fn', matchText: 'bisect_left' },
  { label: 'bisect_right()', insertText: 'bisect_right()', cursorBack: 1, detail: 'bisect', kind: 'fn', matchText: 'bisect_right' },
  { label: 'heappush()', insertText: 'heappush()', cursorBack: 1, detail: 'heapq', kind: 'fn', matchText: 'heappush' },
  { label: 'heappop()', insertText: 'heappop()', cursorBack: 1, detail: 'heapq', kind: 'fn', matchText: 'heappop' },
];

const PY_MEMBER_ITEMS = [
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'append' },
  { label: 'extend()', insertText: 'extend()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'extend' },
  { label: 'pop()', insertText: 'pop()', detail: 'method', kind: 'fn', matchText: 'pop' },
  { label: 'sort()', insertText: 'sort()', detail: 'method', kind: 'fn', matchText: 'sort' },
  { label: 'reverse()', insertText: 'reverse()', detail: 'method', kind: 'fn', matchText: 'reverse' },
  { label: 'keys()', insertText: 'keys()', detail: 'method', kind: 'fn', matchText: 'keys' },
  { label: 'values()', insertText: 'values()', detail: 'method', kind: 'fn', matchText: 'values' },
  { label: 'items()', insertText: 'items()', detail: 'method', kind: 'fn', matchText: 'items' },
  { label: 'get()', insertText: 'get()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'get' },
  { label: 'split()', insertText: 'split()', detail: 'method', kind: 'fn', matchText: 'split' },
  { label: 'join()', insertText: 'join()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'join' },
  { label: 'strip()', insertText: 'strip()', detail: 'method', kind: 'fn', matchText: 'strip' },
  { label: 'add()', insertText: 'add()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'add' },
];

const JAVA_STATIC_ITEMS = [
  { label: 'ArrayList', insertText: 'ArrayList<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'HashMap', insertText: 'HashMap<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'HashSet', insertText: 'HashSet<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'TreeMap', insertText: 'TreeMap<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'TreeSet', insertText: 'TreeSet<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'PriorityQueue', insertText: 'PriorityQueue<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'ArrayDeque', insertText: 'ArrayDeque<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'StringBuilder', insertText: 'StringBuilder()', detail: 'java', kind: 'ty' },
  { label: 'StringTokenizer', insertText: 'StringTokenizer()', cursorBack: 1, detail: 'util', kind: 'ty' },
  { label: 'Arrays.sort()', insertText: 'Arrays.sort()', cursorBack: 1, detail: 'util', kind: 'fn', matchText: 'Arrays.sort' },
  { label: 'Collections.sort()', insertText: 'Collections.sort()', cursorBack: 1, detail: 'util', kind: 'fn', matchText: 'Collections.sort' },
];

const JAVA_MEMBER_ITEMS = [
  { label: 'add()', insertText: 'add()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'add' },
  { label: 'get()', insertText: 'get()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'get' },
  { label: 'put()', insertText: 'put()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'put' },
  { label: 'contains()', insertText: 'contains()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'contains' },
  { label: 'containsKey()', insertText: 'containsKey()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'containsKey' },
  { label: 'getOrDefault()', insertText: 'getOrDefault()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'getOrDefault' },
  { label: 'size()', insertText: 'size()', detail: 'method', kind: 'fn', matchText: 'size' },
  { label: 'isEmpty()', insertText: 'isEmpty()', detail: 'method', kind: 'fn', matchText: 'isEmpty' },
  { label: 'length()', insertText: 'length()', detail: 'method', kind: 'fn', matchText: 'length' },
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'append' },
  { label: 'poll()', insertText: 'poll()', detail: 'method', kind: 'fn', matchText: 'poll' },
  { label: 'peek()', insertText: 'peek()', detail: 'method', kind: 'fn', matchText: 'peek' },
];

export function getCompletionContext(code, caretPos) {
  const before = code.slice(0, caretPos);
  const wordMatch = before.match(/([A-Za-z_][A-Za-z0-9_]*)$/);
  const prefix = wordMatch ? wordMatch[1] : '';
  const start = caretPos - prefix.length;
  const beforeWord = code.slice(0, start);
  const isMember = /(\.|->|::)$/.test(beforeWord);
  return { prefix, start, end: caretPos, isMember };
}

/**
 * Clean, high-signal scoring: strict prefix match (plus case-insensitive
 * acronym matching for camelCase/snake_case like `pb` -> `push_back` or `dsu`).
 * Keeps exact matches visible ONLY for snippets so `disjointSet` + Tab expands!
 */
function scoreMatch(candidate, prefixLower, allowExact = false) {
  if (!prefixLower) return 1;
  const candLower = candidate.toLowerCase();

  if (candLower === prefixLower) {
    return allowExact ? 140 : -1;
  }

  // Exact prefix match (case-sensitive gets a slight bump)
  if (candLower.startsWith(prefixLower)) {
    return 110 - Math.min(35, candidate.length - prefixLower.length);
  }

  // Only allow word-boundary/acronym match (e.g. `pb` -> `push_back`, `dS` -> `disjointSet`)
  // — never noisy random subsequence matches!
  if (prefixLower.length >= 2) {
    const boundaryChars = [];
    for (let i = 0; i < candidate.length; i++) {
      const ch = candidate[i];
      const prev = i > 0 ? candidate[i - 1] : '';
      if (i === 0 || prev === '_' || (ch >= 'A' && ch <= 'Z' && prev >= 'a' && prev <= 'z')) {
        boundaryChars.push(ch.toLowerCase());
      }
    }
    const acronym = boundaryChars.join('');
    if (acronym.startsWith(prefixLower)) {
      return 65 - Math.min(20, candidate.length - prefixLower.length);
    }
  }

  return -1;
}

function extractDocumentSymbols(code, activePrefix, activeStart, language) {
  const macroSet = new Set();
  const wordSet = new Set();

  if (language === 'cpp' || language === 'c') {
    const macroRe = /^\s*#\s*define\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
    let mm;
    while ((mm = macroRe.exec(code)) !== null) {
      macroSet.add(mm[1]);
    }
  }

  const re = /[A-Za-z_][A-Za-z0-9_]{2,}/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    if (m.index === activeStart && m[0] === activePrefix) continue;
    if (!macroSet.has(m[0])) wordSet.add(m[0]);
    if (wordSet.size >= 250) break;
  }

  const items = [];
  for (const name of macroSet) {
    items.push({
      label: name,
      matchText: name,
      insertText: name,
      cursorBack: 0,
      detail: 'macro',
      kind: 'macro',
      source: 'doc',
    });
  }
  for (const name of wordSet) {
    items.push({
      label: name,
      matchText: name,
      insertText: name,
      cursorBack: 0,
      detail: 'local',
      kind: 'word',
      source: 'doc',
    });
  }
  return items;
}

export function getLocalSuggestions(code, caretPos, language, customSnippets = []) {
  const ctx = getCompletionContext(code, caretPos);
  const prefixLower = ctx.prefix.toLowerCase();

  let pool;
  if (ctx.isMember) {
    pool = language === 'python'
      ? PY_MEMBER_ITEMS
      : language === 'java'
        ? JAVA_MEMBER_ITEMS
        : CPP_MEMBER_ITEMS;
  } else {
    const base = language === 'python'
      ? PY_STATIC_ITEMS
      : language === 'java'
        ? JAVA_STATIC_ITEMS
        : CPP_STATIC_ITEMS;
    const docSymbols = extractDocumentSymbols(code, ctx.prefix, ctx.start, language);
    // Snippets first so user triggers (like `disjointSet`) always take priority
    pool = [...(customSnippets || []), ...docSymbols, ...base];
  }

  const seen = new Set();
  const ranked = [];

  for (const item of pool) {
    const matchTarget = item.matchText || item.label.split('(')[0];
    if (seen.has(matchTarget)) continue;
    const isSnippet = item.source === 'vscode';
    const score = scoreMatch(matchTarget, prefixLower, isSnippet);
    if (score <= 0) continue;
    seen.add(matchTarget);

    let priorityBoost = 0;
    if (item.source === 'vscode') priorityBoost = 40;
    else if (item.kind === 'macro') priorityBoost = 18;
    else if (item.source === 'doc') priorityBoost = 8;
    else if (item.kind === 'fn' || item.kind === 'ty') priorityBoost = 4;

    ranked.push({
      ...item,
      matchText: matchTarget,
      cursorBack: item.cursorBack || 0,
      source: item.source || 'builtin',
      _score: score + priorityBoost,
    });
  }

  ranked.sort((a, b) => b._score - a._score || a.label.length - b.label.length);
  return {
    ctx,
    items: ranked.slice(0, MAX_SUGGESTIONS).map(({ _score, ...rest }) => rest),
  };
}

export function mergeSuggestions(clangdItems, localItems, prefix) {
  const prefixLower = String(prefix || '').toLowerCase();
  const seen = new Set();
  const out = [];

  // Keep user VS Code snippets at the very top always
  for (const item of localItems || []) {
    if (item.source !== 'vscode') continue;
    const k = item.matchText || item.label;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }

  for (const item of clangdItems || []) {
    const target = item.matchText || item.label;
    if (prefixLower && scoreMatch(target, prefixLower, false) < 0) continue;
    if (seen.has(target)) continue;
    seen.add(target);
    out.push(item);
    if (out.length >= MAX_SUGGESTIONS) return out;
  }

  for (const item of localItems || []) {
    const k = item.matchText || item.label.split('(')[0];
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= MAX_SUGGESTIONS) break;
  }

  return out;
}
