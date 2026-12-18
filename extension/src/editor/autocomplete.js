const CPP_STATIC_ITEMS = [
  // STL Containers & Types
  { label: 'vector', insertText: 'vector<>', cursorBack: 1, detail: 'std::vector<T>', kind: 'ty' },
  { label: 'pair', insertText: 'pair<, >', cursorBack: 3, detail: 'std::pair<A, B>', kind: 'ty' },
  { label: 'tuple', insertText: 'tuple<>', cursorBack: 1, detail: 'std::tuple<...>', kind: 'ty' },
  { label: 'array', insertText: 'array<, >', cursorBack: 3, detail: 'std::array<T, N>', kind: 'ty' },
  { label: 'string', insertText: 'string', detail: 'std::string', kind: 'ty' },
  { label: 'set', insertText: 'set<>', cursorBack: 1, detail: 'std::set<T>', kind: 'ty' },
  { label: 'multiset', insertText: 'multiset<>', cursorBack: 1, detail: 'std::multiset<T>', kind: 'ty' },
  { label: 'unordered_set', insertText: 'unordered_set<>', cursorBack: 1, detail: 'std::unordered_set<T>', kind: 'ty' },
  { label: 'map', insertText: 'map<, >', cursorBack: 3, detail: 'std::map<K, V>', kind: 'ty' },
  { label: 'multimap', insertText: 'multimap<, >', cursorBack: 3, detail: 'std::multimap<K, V>', kind: 'ty' },
  { label: 'unordered_map', insertText: 'unordered_map<, >', cursorBack: 3, detail: 'std::unordered_map<K, V>', kind: 'ty' },
  { label: 'priority_queue', insertText: 'priority_queue<>', cursorBack: 1, detail: 'max-heap by default', kind: 'ty' },
  { label: 'queue', insertText: 'queue<>', cursorBack: 1, detail: 'std::queue<T>', kind: 'ty' },
  { label: 'stack', insertText: 'stack<>', cursorBack: 1, detail: 'std::stack<T>', kind: 'ty' },
  { label: 'deque', insertText: 'deque<>', cursorBack: 1, detail: 'std::deque<T>', kind: 'ty' },
  { label: 'bitset', insertText: 'bitset<>', cursorBack: 1, detail: 'std::bitset<N>', kind: 'ty' },
  { label: 'function', insertText: 'function<>', cursorBack: 1, detail: 'std::function', kind: 'ty' },
  { label: 'long long', insertText: 'long long', detail: '64-bit integer', kind: 'ty' },
  { label: 'long double', insertText: 'long double', detail: 'extended float', kind: 'ty' },
  { label: '__int128', insertText: '__int128', detail: '128-bit integer', kind: 'ty' },
  { label: 'nullptr', insertText: 'nullptr', detail: 'null pointer', kind: 'kw' },
  { label: 'constexpr', insertText: 'constexpr', detail: 'keyword', kind: 'kw' },
  { label: 'continue', insertText: 'continue;', detail: 'keyword', kind: 'kw' },
  { label: 'return', insertText: 'return ', detail: 'keyword', kind: 'kw' },
  { label: 'namespace', insertText: 'namespace ', detail: 'keyword', kind: 'kw' },
  { label: 'struct', insertText: 'struct ', detail: 'keyword', kind: 'kw' },
  { label: 'template', insertText: 'template<typename T>', detail: 'template header', kind: 'snip' },
  { label: 'auto', insertText: 'auto', detail: 'keyword', kind: 'kw' },
  { label: 'const', insertText: 'const', detail: 'keyword', kind: 'kw' },
  { label: 'while', insertText: 'while () {\n    \n}', cursorBack: 9, detail: 'while loop', kind: 'snip' },
  { label: 'fori', insertText: 'for (int i = 0; i < n; i++) {\n    \n}', cursorBack: 2, detail: 'for 0..n-1', kind: 'snip' },
  { label: 'forr', insertText: 'for (int i = n - 1; i >= 0; i--) {\n    \n}', cursorBack: 2, detail: 'for n-1..0', kind: 'snip' },
  { label: 'fastio', insertText: 'ios::sync_with_stdio(false);\ncin.tie(nullptr);', detail: 'fast C++ I/O', kind: 'snip' },
  { label: 'bits', insertText: '#include <bits/stdc++.h>', detail: 'all STL headers', kind: 'snip' },

  // Common STL Functions
  { label: 'sort', insertText: 'sort(.begin(), .end())', cursorBack: 15, detail: 'std::sort', kind: 'fn' },
  { label: 'reverse', insertText: 'reverse(.begin(), .end())', cursorBack: 15, detail: 'std::reverse', kind: 'fn' },
  { label: 'lower_bound', insertText: 'lower_bound()', cursorBack: 1, detail: 'first >= val', kind: 'fn' },
  { label: 'upper_bound', insertText: 'upper_bound()', cursorBack: 1, detail: 'first > val', kind: 'fn' },
  { label: 'binary_search', insertText: 'binary_search()', cursorBack: 1, detail: 'bool', kind: 'fn' },
  { label: 'min_element', insertText: 'min_element()', cursorBack: 1, detail: 'iterator', kind: 'fn' },
  { label: 'max_element', insertText: 'max_element()', cursorBack: 1, detail: 'iterator', kind: 'fn' },
  { label: 'accumulate', insertText: 'accumulate()', cursorBack: 1, detail: 'range sum', kind: 'fn' },
  { label: 'next_permutation', insertText: 'next_permutation()', cursorBack: 1, detail: 'next perm', kind: 'fn' },
  { label: 'unique', insertText: 'unique()', cursorBack: 1, detail: 'remove adj dupes', kind: 'fn' },
  { label: 'iota', insertText: 'iota()', cursorBack: 1, detail: 'fill sequence', kind: 'fn' },
  { label: 'fill', insertText: 'fill()', cursorBack: 1, detail: 'fill range', kind: 'fn' },
  { label: 'gcd', insertText: 'gcd()', cursorBack: 1, detail: 'std::gcd(a, b)', kind: 'fn' },
  { label: 'lcm', insertText: 'lcm()', cursorBack: 1, detail: 'std::lcm(a, b)', kind: 'fn' },
  { label: 'popcount', insertText: 'popcount()', cursorBack: 1, detail: 'set bits count', kind: 'fn' },
  { label: 'countl_zero', insertText: 'countl_zero()', cursorBack: 1, detail: 'leading zeros', kind: 'fn' },
  { label: 'countr_zero', insertText: 'countr_zero()', cursorBack: 1, detail: 'trailing zeros', kind: 'fn' },
  { label: 'make_pair', insertText: 'make_pair()', cursorBack: 1, detail: 'pair<A, B>', kind: 'fn' },
  { label: 'to_string', insertText: 'to_string()', cursorBack: 1, detail: 'std::string', kind: 'fn' },
  { label: 'stoll', insertText: 'stoll()', cursorBack: 1, detail: 'long long', kind: 'fn' },
  { label: 'stoi', insertText: 'stoi()', cursorBack: 1, detail: 'int', kind: 'fn' },
  { label: 'memset', insertText: 'memset()', cursorBack: 1, detail: 'fill bytes', kind: 'fn' },
  { label: 'swap', insertText: 'swap()', cursorBack: 1, detail: 'std::swap(a, b)', kind: 'fn' },
  { label: 'cout', insertText: 'cout << ', detail: 'stdout stream', kind: 'var' },
  { label: 'cin', insertText: 'cin >> ', detail: 'stdin stream', kind: 'var' },
  { label: 'cerr', insertText: 'cerr << ', detail: 'stderr stream', kind: 'var' },
  { label: 'endl', insertText: 'endl', detail: 'newline + flush', kind: 'sym' },
];

const CPP_MEMBER_ITEMS = [
  { label: 'push_back', insertText: 'push_back()', cursorBack: 1, detail: 'append element', kind: 'fn' },
  { label: 'emplace_back', insertText: 'emplace_back()', cursorBack: 1, detail: 'construct in place', kind: 'fn' },
  { label: 'pop_back', insertText: 'pop_back()', detail: 'remove last', kind: 'fn' },
  { label: 'push_front', insertText: 'push_front()', cursorBack: 1, detail: 'prepend element', kind: 'fn' },
  { label: 'pop_front', insertText: 'pop_front()', detail: 'remove first', kind: 'fn' },
  { label: 'push', insertText: 'push()', cursorBack: 1, detail: 'insert element', kind: 'fn' },
  { label: 'pop', insertText: 'pop()', detail: 'remove top/front', kind: 'fn' },
  { label: 'top', insertText: 'top()', detail: 'peek top', kind: 'fn' },
  { label: 'front', insertText: 'front()', detail: 'first element', kind: 'fn' },
  { label: 'back', insertText: 'back()', detail: 'last element', kind: 'fn' },
  { label: 'size', insertText: 'size()', detail: 'size_t', kind: 'fn' },
  { label: 'empty', insertText: 'empty()', detail: 'bool', kind: 'fn' },
  { label: 'clear', insertText: 'clear()', detail: 'remove all', kind: 'fn' },
  { label: 'resize', insertText: 'resize()', cursorBack: 1, detail: 'change size', kind: 'fn' },
  { label: 'reserve', insertText: 'reserve()', cursorBack: 1, detail: 'reserve capacity', kind: 'fn' },
  { label: 'assign', insertText: 'assign()', cursorBack: 1, detail: 'replace contents', kind: 'fn' },
  { label: 'begin', insertText: 'begin()', detail: 'iterator', kind: 'fn' },
  { label: 'end', insertText: 'end()', detail: 'iterator', kind: 'fn' },
  { label: 'rbegin', insertText: 'rbegin()', detail: 'reverse_iterator', kind: 'fn' },
  { label: 'rend', insertText: 'rend()', detail: 'reverse_iterator', kind: 'fn' },
  { label: 'insert', insertText: 'insert()', cursorBack: 1, detail: 'insert item', kind: 'fn' },
  { label: 'erase', insertText: 'erase()', cursorBack: 1, detail: 'erase item/range', kind: 'fn' },
  { label: 'find', insertText: 'find()', cursorBack: 1, detail: 'iterator/pos', kind: 'fn' },
  { label: 'count', insertText: 'count()', cursorBack: 1, detail: 'count matches', kind: 'fn' },
  { label: 'contains', insertText: 'contains()', cursorBack: 1, detail: 'bool (C++20)', kind: 'fn' },
  { label: 'lower_bound', insertText: 'lower_bound()', cursorBack: 1, detail: 'iterator >= key', kind: 'fn' },
  { label: 'upper_bound', insertText: 'upper_bound()', cursorBack: 1, detail: 'iterator > key', kind: 'fn' },
  { label: 'first', insertText: 'first', detail: 'pair.first', kind: 'var' },
  { label: 'second', insertText: 'second', detail: 'pair.second', kind: 'var' },
  { label: 'substr', insertText: 'substr()', cursorBack: 1, detail: 'string slice', kind: 'fn' },
  { label: 'length', insertText: 'length()', detail: 'size_t', kind: 'fn' },
  { label: 'append', insertText: 'append()', cursorBack: 1, detail: 'append text', kind: 'fn' },
  { label: 'c_str', insertText: 'c_str()', detail: 'const char*', kind: 'fn' },
  { label: 'swap', insertText: 'swap()', cursorBack: 1, detail: 'swap contents', kind: 'fn' },
];

const PY_STATIC_ITEMS = [
  { label: 'def', insertText: 'def ():', cursorBack: 2, detail: 'function', kind: 'kw' },
  { label: 'return', insertText: 'return ', detail: 'keyword', kind: 'kw' },
  { label: 'import', insertText: 'import ', detail: 'keyword', kind: 'kw' },
  { label: 'from', insertText: 'from ', detail: 'keyword', kind: 'kw' },
  { label: 'continue', insertText: 'continue', detail: 'keyword', kind: 'kw' },
  { label: 'range', insertText: 'range()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'enumerate', insertText: 'enumerate()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'sorted', insertText: 'sorted()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'reversed', insertText: 'reversed()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'print', insertText: 'print()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'input', insertText: 'input()', detail: 'builtin', kind: 'fn' },
  { label: 'len', insertText: 'len()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'map', insertText: 'map()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'zip', insertText: 'zip()', cursorBack: 1, detail: 'builtin', kind: 'fn' },
  { label: 'deque', insertText: 'deque()', cursorBack: 1, detail: 'collections', kind: 'ty' },
  { label: 'defaultdict', insertText: 'defaultdict()', cursorBack: 1, detail: 'collections', kind: 'ty' },
  { label: 'Counter', insertText: 'Counter()', cursorBack: 1, detail: 'collections', kind: 'ty' },
  { label: 'bisect_left', insertText: 'bisect_left()', cursorBack: 1, detail: 'bisect', kind: 'fn' },
  { label: 'bisect_right', insertText: 'bisect_right()', cursorBack: 1, detail: 'bisect', kind: 'fn' },
  { label: 'heappush', insertText: 'heappush()', cursorBack: 1, detail: 'heapq', kind: 'fn' },
  { label: 'heappop', insertText: 'heappop()', cursorBack: 1, detail: 'heapq', kind: 'fn' },
  { label: 'gcd', insertText: 'gcd()', cursorBack: 1, detail: 'math', kind: 'fn' },
  { label: 'lcm', insertText: 'lcm()', cursorBack: 1, detail: 'math', kind: 'fn' },
  { label: 'fastio', insertText: 'data = sys.stdin.buffer.read().split()', detail: 'fast stdin', kind: 'snip' },
];

const PY_MEMBER_ITEMS = [
  { label: 'append', insertText: 'append()', cursorBack: 1, detail: 'list method', kind: 'fn' },
  { label: 'extend', insertText: 'extend()', cursorBack: 1, detail: 'list method', kind: 'fn' },
  { label: 'pop', insertText: 'pop()', detail: 'remove item', kind: 'fn' },
  { label: 'sort', insertText: 'sort()', detail: 'in-place sort', kind: 'fn' },
  { label: 'reverse', insertText: 'reverse()', detail: 'in-place reverse', kind: 'fn' },
  { label: 'keys', insertText: 'keys()', detail: 'dict keys', kind: 'fn' },
  { label: 'values', insertText: 'values()', detail: 'dict values', kind: 'fn' },
  { label: 'items', insertText: 'items()', detail: 'dict items', kind: 'fn' },
  { label: 'get', insertText: 'get()', cursorBack: 1, detail: 'dict.get', kind: 'fn' },
  { label: 'split', insertText: 'split()', detail: 'str.split', kind: 'fn' },
  { label: 'join', insertText: 'join()', cursorBack: 1, detail: 'str.join', kind: 'fn' },
  { label: 'strip', insertText: 'strip()', detail: 'str.strip', kind: 'fn' },
  { label: 'add', insertText: 'add()', cursorBack: 1, detail: 'set.add', kind: 'fn' },
  { label: 'discard', insertText: 'discard()', cursorBack: 1, detail: 'set.discard', kind: 'fn' },
  { label: 'index', insertText: 'index()', cursorBack: 1, detail: 'find index', kind: 'fn' },
  { label: 'count', insertText: 'count()', cursorBack: 1, detail: 'count occ', kind: 'fn' },
];

const JAVA_STATIC_ITEMS = [
  { label: 'ArrayList', insertText: 'ArrayList<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'HashMap', insertText: 'HashMap<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'HashSet', insertText: 'HashSet<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'TreeMap', insertText: 'TreeMap<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'TreeSet', insertText: 'TreeSet<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'PriorityQueue', insertText: 'PriorityQueue<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'ArrayDeque', insertText: 'ArrayDeque<>()', cursorBack: 3, detail: 'java.util', kind: 'ty' },
  { label: 'StringBuilder', insertText: 'StringBuilder()', detail: 'fast output', kind: 'ty' },
  { label: 'StringTokenizer', insertText: 'StringTokenizer()', cursorBack: 1, detail: 'fast input', kind: 'ty' },
  { label: 'BufferedReader', insertText: 'BufferedReader', detail: 'java.io', kind: 'ty' },
  { label: 'Arrays.sort', insertText: 'Arrays.sort()', cursorBack: 1, detail: 'sort array', kind: 'fn' },
  { label: 'Collections.sort', insertText: 'Collections.sort()', cursorBack: 1, detail: 'sort list', kind: 'fn' },
  { label: 'println', insertText: 'System.out.println()', cursorBack: 1, detail: 'stdout', kind: 'fn' },
];

const JAVA_MEMBER_ITEMS = [
  { label: 'add', insertText: 'add()', cursorBack: 1, detail: 'collection', kind: 'fn' },
  { label: 'get', insertText: 'get()', cursorBack: 1, detail: 'list/map', kind: 'fn' },
  { label: 'put', insertText: 'put()', cursorBack: 1, detail: 'map', kind: 'fn' },
  { label: 'contains', insertText: 'contains()', cursorBack: 1, detail: 'bool', kind: 'fn' },
  { label: 'containsKey', insertText: 'containsKey()', cursorBack: 1, detail: 'bool', kind: 'fn' },
  { label: 'getOrDefault', insertText: 'getOrDefault()', cursorBack: 1, detail: 'map', kind: 'fn' },
  { label: 'size', insertText: 'size()', detail: 'int', kind: 'fn' },
  { label: 'isEmpty', insertText: 'isEmpty()', detail: 'bool', kind: 'fn' },
  { label: 'length', insertText: 'length()', detail: 'int', kind: 'fn' },
  { label: 'charAt', insertText: 'charAt()', cursorBack: 1, detail: 'char', kind: 'fn' },
  { label: 'append', insertText: 'append()', cursorBack: 1, detail: 'StringBuilder', kind: 'fn' },
  { label: 'toString', insertText: 'toString()', detail: 'String', kind: 'fn' },
  { label: 'poll', insertText: 'poll()', detail: 'queue/pq', kind: 'fn' },
  { label: 'peek', insertText: 'peek()', detail: 'queue/pq', kind: 'fn' },
  { label: 'remove', insertText: 'remove()', cursorBack: 1, detail: 'collection', kind: 'fn' },
];

/**
 * Extracts the completion trigger context immediately before the caret.
 */
export function getCompletionContext(code, caretPos) {
  const before = code.slice(0, caretPos);
  const wordMatch = before.match(/([A-Za-z_][A-Za-z0-9_]*)$/);
  const prefix = wordMatch ? wordMatch[1] : '';
  const start = caretPos - prefix.length;
  const beforeWord = code.slice(0, start);
  const isMember = /(\.|->|::)$/.test(beforeWord);
  const triggerChar = isMember
    ? (beforeWord.endsWith('->') ? '->' : beforeWord.endsWith('::') ? '::' : '.')
    : '';
  return { prefix, start, end: caretPos, isMember, triggerChar };
}

function scoreMatch(candidate, prefixLower) {
  if (!prefixLower) return 1;
  const candLower = candidate.toLowerCase();
  if (candLower === prefixLower) return -1; // exact match already typed
  if (candLower.startsWith(prefixLower)) {
    return 100 - Math.min(40, candidate.length - prefixLower.length);
  }
  // Subsequence fuzzy match
  let pi = 0;
  let score = 0;
  let consecutive = 0;
  for (let i = 0; i < candLower.length && pi < prefixLower.length; i++) {
    if (candLower[i] === prefixLower[pi]) {
      pi++;
      consecutive++;
      score += 4 + consecutive * 3;
    } else {
      consecutive = 0;
    }
  }
  return pi === prefixLower.length ? score : -1;
}

function extractDocumentWords(code, activePrefix, activeStart) {
  const words = new Set();
  const re = /[A-Za-z_][A-Za-z0-9_]{1,}/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    // Skip the exact token currently being typed
    if (m.index === activeStart && m[0] === activePrefix) continue;
    words.add(m[0]);
    if (words.size >= 400) break;
  }
  return Array.from(words).map((w) => ({
    label: w,
    matchText: w,
    insertText: w,
    cursorBack: 0,
    detail: 'local',
    kind: 'word',
    source: 'doc',
  }));
}

export function getLocalSuggestions(code, caretPos, language) {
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
    const docWords = extractDocumentWords(code, ctx.prefix, ctx.start);
    pool = [...base, ...docWords];
  }

  const seen = new Set();
  const ranked = [];
  for (const item of pool) {
    const key = item.label;
    if (seen.has(key)) continue;
    const matchTarget = item.matchText || item.label;
    const score = scoreMatch(matchTarget, prefixLower);
    if (score <= 0) continue;
    seen.add(key);
    const kindBoost = item.kind === 'snip' ? 8 : item.kind === 'fn' ? 6 : item.kind === 'ty' ? 4 : 0;
    ranked.push({
      ...item,
      matchText: matchTarget,
      cursorBack: item.cursorBack || 0,
      source: item.source || 'builtin',
      _score: score + kindBoost,
    });
  }

  ranked.sort((a, b) => b._score - a._score || a.label.length - b.label.length);
  return {
    ctx,
    items: ranked.slice(0, 18).map(({ _score, ...rest }) => rest),
  };
}

export function mergeSuggestions(clangdItems, localItems, prefix) {
  const prefixLower = String(prefix || '').toLowerCase();
  const seen = new Set();
  const out = [];

  // Rank clangd type-aware results first, filtered by prefix
  for (const item of clangdItems || []) {
    const target = item.matchText || item.label;
    if (prefixLower && scoreMatch(target, prefixLower) < 0) continue;
    const k = `${item.insertText}|${item.label}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }

  for (const item of localItems || []) {
    const nameKey = item.matchText || item.label;
    // Skip duplicate local fallback if clangd already returned the exact symbol
    if (out.some((o) => (o.matchText || o.label.split('(')[0]) === nameKey)) continue;
    const k = `${item.insertText}|${item.label}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }

  return out.slice(0, 22);
}
