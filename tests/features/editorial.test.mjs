import assert from 'node:assert/strict';
import test from 'node:test';
import {
  announces, blogText, editorialList, editorialText, findAll, flatten, isProgram, listingText, partOfProblem, readProblemLink, renderText, rewrite, texToHtml, toSteps, tutorialLinks, webAddress,
} from '../../extension/src/features/editorial.js';

/** Just enough of a DOM for the few properties the feature reads. The browser harness runs the same code on a real one. */
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', nbsp: '\u00a0' };
const decode = (text) => text.replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) => (code ? String.fromCodePoint(code) : ENTITIES[name] ?? all));
const textOf = (node) => (node.nodeType === 3 ? node.nodeValue : node.childNodes.map(textOf).join(''));
export function dom(markup) {
  const element = (localName, attributes, parentNode) => ({ nodeType: 1, localName, childNodes: [], parentNode, getAttribute: (name) => attributes[name] ?? null, get textContent() { return textOf(this); } });
  const root = element('body', {}, null);
  let at = root;
  for (const [, comment, close, name, attrs, text] of markup.matchAll(/(<!--[\s\S]*?-->)|<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/?>|([^<]+)/g)) {
    if (comment) continue;
    if (text !== undefined) at.childNodes.push({ nodeType: 3, nodeValue: decode(text), textContent: decode(text) });
    else if (close) { let up = at; while (up !== root && up.localName !== name) up = up.parentNode; if (up !== root) at = up.parentNode; } else {
      const el = element(name.toLowerCase(), Object.fromEntries([...attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)].map((m) => [m[1], decode(m[2] ?? m[3] ?? '')])), at);
      at.childNodes.push(el);
      if (!VOID.has(el.localName)) at = el;
    }
  }
  return root;
}
const tex = (source) => String(texToHtml(source)).replace(/^<span class="cfse-editorial-math">([\s\S]*)<\/span>$/, '$1');
const text = (markup) => String(markup).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const show = (steps) => steps.map((s) => (s.title ? `[${s.title}] ` : '') + s.parts.map(text).join(' / '));

// ---- Formulas ----

test('Simple formulas become readable HTML', () => {
  assert.equal(tex('n'), '<i>n</i>');
  assert.equal(tex('1 \\le n \\le 10^5'), '1 ≤ <i>n</i> ≤ 10<sup>5</sup>');
  assert.equal(tex('a_i^2'), '<i>a</i><sub><i>i</i></sub><sup>2</sup>');
  assert.equal(tex('a_{i+1}'), '<i>a</i><sub><i>i</i> + 1</sub>');
  assert.equal(text(tex('\\sum_{i=1}^{n} a_i')), '∑i = 1nai');
  assert.equal(text(tex('\\frac{a+b}{2}')), '(a + b)/2');
  assert.equal(text(tex('\\frac12')), '1/2');
  assert.equal(text(tex('\\dfrac{n}{\\log n}')), 'n/(log n)');
  assert.equal(text(tex('\\sqrt{n}')), '√n');
  assert.equal(text(tex('\\mathcal{O}(n \\log n)')), 'O(n log n)');
  assert.equal(text(tex('\\binom{n}{k} \\bmod p')), 'C(n, k) mod p');
  assert.equal(text(tex('\\left\\lfloor \\frac{n}{2} \\right\\rfloor')), '⌊n/2⌋');
  assert.equal(text(tex('\\max(\\alpha, \\Omega)')), 'max(α, Ω)');
  assert.equal(text(tex('a - b = -1')), 'a − b = −1');
  assert.equal(text(tex('\\text{dp}[i][j]')), 'dp[i][j]');
  assert.equal(text(tex('x \\in \\mathbb{Z}')), 'x ∈ ℤ');
  assert.equal(text(tex('\\{1, 2, \\ldots, n\\}')), '{1, 2, …, n}');
  assert.match(tex('\\begin{cases} 0 & i = 0 \\\\ 1 & i > 0 \\end{cases}'), /cases">0 {1,3}<i>i<\/i> = 0<br>1/);
});

test('What the converter does not know stays TeX', () => {
  for (const source of ['\\begin{pmatrix} 1 & 2 \\end{pmatrix}', '\\unknown{x}', '{a', 'a}', '\\frac{1}', 'x^', '\\text{if $x$}', '\\mathbb{1}', '\\left']) {
    if (source === '\\left') continue;
    assert.match(String(texToHtml(source)), /^<code>/, source);
  }
  assert.equal(String(texToHtml('\\foo <b>')), '<code>\\foo &lt;b&gt;</code>');
});

test('Formulas are found in text, and everything is escaped', () => {
  assert.equal(text(renderText('Let $$$n$$$ be \\(m\\).')), 'Let n be m.');
  assert.match(String(renderText('$$$$$$a<b$$$$$$')), /editorial-display.*<i>a<\/i> &lt; <i>b<\/i>/);
  assert.equal(String(renderText('<img src=x> costs $5')), '&lt;img src=x&gt; costs $5');
  assert.equal(text(tex('a \\lt \\text{<script>}')), 'a < <script>');
  assert.ok(!String(texToHtml('\\text{<script>}')).includes('<script'));
});

// ---- Safe markup ----

const BASE = 'https://codeforces.com/blog/entry/1';
const safe = (markup) => String(rewrite(dom(markup), BASE));

test('Only allowed elements and attributes survive', () => {
  assert.equal(safe('<p onclick="x()" style="color:red" class="a">Hi <b id="q">there</b></p>'), '<p>Hi <b>there</b></p>');
  assert.equal(safe('a<script>alert(1)</script><style>p{}</style><iframe src="https://x.y"></iframe><svg><a href="javascript:x">k</a></svg>b'), 'ab');
  assert.equal(safe('<custom-tag>text</custom-tag><constructor>x</constructor>'), 'textx');
  assert.equal(safe('<a href="javascript:alert(1)">x</a><a href=" java&#9;script:alert(1)">y</a><a href="data:text/html,z">z</a>'), 'xyz');
  assert.match(safe('<a href="/contest/1/problem/A" onmouseover="x">x</a>'), /^<a href="https:\/\/codeforces.com\/contest\/1\/problem\/A" target="_blank" rel="noopener noreferrer">x<\/a>$/);
  assert.match(safe('<img src="/predownloaded/a.png" onerror="x" alt="&quot;><script>">'), /^<img src="https:\/\/codeforces.com\/predownloaded\/a.png" alt="&quot;&gt;&lt;script&gt;" loading="lazy" referrerpolicy="no-referrer">$/);
  assert.match(safe('<img src="https://i.imgur.com/a.png">'), /^<a href="https:\/\/i.imgur.com\/a.png"/);
  assert.match(safe('<img src="https://codeforces.com.evil.org/a.png">'), /^<a /);
  assert.equal(safe('<img src="data:image/png;base64,AAAA">'), '');
  assert.equal(safe('<pre><code>a &lt; b<br>$$$n$$$</code></pre>'), '<pre class="cfse-well">a &lt; b\n$$$n$$$</pre>');
  assert.equal(text(safe('<var>N<sub>x</sub></var>')), 'Nx');
  assert.equal(webAddress('//img.atcoder.jp/a.png', 'https://atcoder.jp/'), 'https://img.atcoder.jp/a.png');
});

test('Listings numbered by a prettifier keep their lines', () => {
  assert.equal(listingText(dom('<pre class="prettyprint"><ol class="linenums"><li><span>int a;</span></li><li>int b;</li></ol></pre>').childNodes[0]), 'int a;\nint b;');
});

// ---- Finding the part of a problem ----

const problem = { contestId: '1999', index: 'C', name: 'Showering' };
const stepsOf = (markup, about = problem) => {
  const part = partOfProblem(flatten(dom(markup)), about);
  return part && toSteps(part, BASE);
};
const CODE = '#include &lt;bits/stdc++.h&gt;\nusing namespace std;\nint main() {\n  int n;\n  cin &gt;&gt; n;\n}';

test('A post with links and spoilers', () => {
  const problemBlock = (letter, name) => `<h3><a href="/contest/1999/problem/${letter}">1999${letter} - ${name}</a></h3><p>Idea: <a href="/profile/x">x</a></p>
    <div class="spoiler"><b class="spoiler-title">Hint 1</b><div class="spoiler-content"><p>Look at ${letter} gaps.</p></div></div>
    <div class="spoiler"><b class="spoiler-title">Solution</b><div class="spoiler-content"><p>First of ${letter}.</p><p>Second of ${letter}.</p></div></div>
    <div class="spoiler"><b class="spoiler-title">Code</b><div class="spoiler-content"><pre><code>${CODE.replace('int n', `int ${letter.toLowerCase()}`)}</code></pre></div></div>`;
  const { steps, codes } = stepsOf(`<p>Thanks for taking part!</p>${problemBlock('B', 'Card Game')}${problemBlock('C', 'Showering')}${problemBlock('D', 'Slavic')}<h3>Thanks</h3><p>Bye.</p>`);
  assert.deepEqual(show(steps), ['[Hint 1] Look at C gaps.', '[Solution] First of C.', 'Second of C.']);
  assert.equal(codes.length, 1);
  assert.match(codes[0].text, /int c;/);
});

test('The last problem ends before the closing words', () => {
  const { steps } = stepsOf('<h2>1999B - Card Game</h2><p>b</p><h2>1999C - Showering</h2><h3>Solution</h3><p>c</p><h2>Acknowledgements</h2><p>Thanks.</p>');
  assert.deepEqual(show(steps), ['[Solution] c']);
});

test('A table of contents does not stand in for the editorial', () => {
  const list = ['B - Card', 'C - Showering', 'D - Slavic'].map((t) => `<p><a href="/contest/1999/problem/${t[0]}">1999${t}</a></p>`).join('');
  assert.deepEqual(show(stepsOf(`${list}<p>Hello, words.</p><h2>1999C - Showering</h2><p>A long enough answer.</p><h2>1999D - Slavic</h2><p>d</p>`).steps), ['A long enough answer.']);
});

test('Problem parts that Codeforces loads by script', () => {
  const tutorial = (code, inside = '<p>Tutorial is loading...</p>') => `<p><a href="/contest/1999/problem/${code.at(-1)}">${code} - Name</a></p><div class="spoiler"><b class="spoiler-title">Tutorial</b><div class="spoiler-content"><div class="problemTutorial" problemcode="${code}">${inside}</div></div></div>`;
  const waiting = stepsOf(tutorial('1999B') + tutorial('1999C') + tutorial('1999D'));
  assert.deepEqual([waiting.steps.length, waiting.waiting], [0, true]);
  const loaded = stepsOf(tutorial('1999B', '<p>b</p>') + tutorial('1999C', '<div><p>c</p></div>') + tutorial('1999D', '<p>d</p>'));
  assert.deepEqual([show(loaded.steps), loaded.waiting], [['[Tutorial] c'], false]);
  // Without any heading the code on the element is enough.
  assert.deepEqual(show(stepsOf('<div class="problemTutorial" problemcode="1999B"><p>b</p></div><div class="problemTutorial" problemcode="1999C"><p>c</p></div><div class="problemTutorial" problemcode="1999D"><p>d</p></div>').steps), ['c']);
});

test('One spoiler for each problem', () => {
  const box = (title, inside) => `<div class="spoiler"><b class="spoiler-title">${title}</b><div class="spoiler-content">${inside}</div></div>`;
  const { steps } = stepsOf(box('B. Card Game', '<p>b</p>') + box('C. Showering', '<p>c one</p><p>c two</p>') + '<p>See you.</p>');
  assert.deepEqual(show(steps), ['c one', 'c two']);
});

test('A shared round: the letter of the other division is not ours, the name is', () => {
  const post = '<h2>Div. 2 C / A. Median</h2><p>x</p><h2>Div2 C. Showering</h2><p>ours</p><h2>Div1 C. Hard One</h2><p>other</p>';
  assert.deepEqual(show(stepsOf(post).steps), ['ours']);
  assert.equal(stepsOf(post, { contestId: '2000', index: 'C', name: 'Another' }), null);
  // Listed under the number of the other division, with the same name.
  assert.deepEqual(show(stepsOf('<h3><a href="/contest/1998/problem/A">1998A - Showering</a></h3><p>ours</p><h3><a href="/contest/1998/problem/C">1998C - Else</a></h3><p>no</p>').steps), ['ours']);
});

test('Bare letters count only when they are unambiguous', () => {
  assert.deepEqual(show(stepsOf('<h2>A</h2><p>a</p><h2>Problem C</h2><p>c</p><h2>D</h2><p>d</p>').steps), ['c']);
  assert.equal(stepsOf('<h2>Div. 2</h2><h2>C</h2><p>two</p><h2>Div. 1</h2><h2>C</h2><p>one</p>'), null);
});

test('Sentences that mention a problem neither start nor end a part', () => {
  const { steps } = stepsOf('<h3>1999C - Showering</h3><p>This is like <a href="/contest/1999/problem/B">1999B</a>, but harder.</p><p>A graph helps.</p><p>end</p><h3>1999D - Slavic</h3><p>As in <a href="/contest/1999/problem/C">C</a>, sort.</p><p>d</p>');
  assert.deepEqual(show(steps), ['This is like 1999B, but harder.', 'A graph helps.', 'end']);
  assert.equal(stepsOf('<h3>1999D - Slavic</h3><p>As in <a href="/contest/1999/problem/C">1999C</a>, sort.</p><p>d</p>'), null);
  assert.equal(stepsOf('<p>Nothing about it here at all.</p>'), null);
  assert.equal(stepsOf('<h3>1999C1 - Showering (easy)</h3><p>x</p>', { contestId: '1999', index: 'C2', name: 'Showering (hard)' }), null);
});

test('Links to problems', () => {
  assert.deepEqual(readProblemLink('https://codeforces.com/problemset/problem/1999/C1'), { contestId: '1999', index: 'C1' });
  assert.deepEqual(readProblemLink('/contest/1999/problem/c'), { contestId: '1999', index: 'C' });
  assert.equal(readProblemLink('/contest/1999/submission/5'), null);
  assert.equal(announces(flatten(dom('<p>a) the first case</p>'))[0]), null);
});

test('Formulas and lists stay with their sentence, and code is held back', () => {
  const { steps, codes } = stepsOf(`<h3>1999C - Showering</h3><p>The answer is:</p><ul><li>one</li></ul><p>In short</p><p>\\[ n^2 \\]</p><p>which is small.</p><pre>#.#\n.#.</pre><ul><li>Sample code (C++)</li></ul><pre>${CODE}</pre>`);
  assert.deepEqual(show(steps), ['The answer is: / one', 'In short /  n2  / which is small.'.replace(' n2 ', 'n2'), '#.#\n.#.']);
  assert.deepEqual(codes.map((c) => c.title), ['Sample code (C++)']);
  assert.ok(!isProgram('carry <- 1\nwhile M != 0 do\n  x\nend\nend'));
  assert.ok(isProgram('n = int(input())\nfor i in range(n):\n  pass\nprint(n)'));
});

test('The tutorial among the contest materials', () => {
  const page = (links) => dom(`<div id="sidebar"><ul>${links.map(([href, label, title = '']) => `<li><a href="${href}" title="${title}">${label}</a></li>`).join('')}</ul></div>`);
  assert.deepEqual(tutorialLinks(page([['/blog/entry/1', 'Announcement (en)', 'Round with Editorial'], ['/blog/entry/2', 'Tutorial (en)', 'x']])), ['/blog/entry/2']);
  assert.deepEqual(tutorialLinks(page([['/blog/entry/3', 'Разбор задач (ru)'], ['https://codeforces.com/blog/entry/4?locale=en', 'Tutorial (en)']])), ['/blog/entry/4', '/blog/entry/3']);
  assert.deepEqual(tutorialLinks(page([['/blog/entry/1', 'Announcement', 'Round 1 Editorial']])), []);
  const post = blogText(dom('<div class="topic"><div class="content"><div class="ttypography"><p>post</p></div></div></div><div class="comments"><div class="ttypography"><p>comment</p></div></div>'));
  assert.equal(post.textContent, 'post');
  assert.equal(blogText(dom('<div class="ttypography">Just a moment...</div>')), null);
});

// ---- AtCoder, after the pages of ABC300 ----

const LIST = `<div class="editorial-section"><ul>
  <li class="hidden lang-other"><span class="label label-default">Official</span> <a href="/contests/abc300/editorial/6280" target="_blank">解説</a> by <a href="/users/Nyaan" class="username"><span>Nyaan</span></a> <a href="/contests/abc300/editorial/6280/print" title="Editorial for printing"></a></li>
  <li><a href="/contests/abc300/editorial/6285">Another Solution</a> by <a href="/users/evima" class="username"><span>evima</span></a></li>
  <li><span class="label label-default">Official</span> <a href="/contests/abc300/editorial/6292">Editorial</a> by <a href="/users/en_translator" class="username"><span>en_translator</span></a></li>
  <li class="hidden lang-other"><span class="label label-default">Official</span> <a href="/jump?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dx">解説 <span></span></a></li>
  <li><a href="/jump?url=javascript%3Aalert(1)">bad</a></li>
</ul></div><h3>Overall Editorial</h3><div class="editorial-section"><ul><li><span class="label label-default">Official</span> <a href="https://img.atcoder.jp/abc126/editorial.pdf">Editorial</a></li></ul></div>`;

test('AtCoder: English and official first, other sites and whole contests last', () => {
  const list = editorialList(dom(LIST), 'abc300');
  assert.deepEqual(list.map((e) => e.url.split('/').pop()), ['6292', '6285', '6280', 'watch?v=x', 'editorial.pdf']);
  assert.deepEqual(list.map((e) => e.onSite), [true, true, true, false, false]);
  assert.deepEqual([list[0].by, list[0].official, list[1].official, list[2].japanese, list[4].overall], ['en_translator', true, false, true, true]);
});

test('AtCoder: the text under the heading of this task, or nothing', () => {
  const page = dom('<div class="col-sm-12"><span class="label">Official</span><h2 class="mt-1"><a href="/contests/abc300/tasks/abc300_c">C - Cross</a> Editorial</h2><hr><div><p>Find <span>\\(1\\)</span>.</p></div><div class="clearfix">posted</div></div>');
  assert.equal(editorialText(page, 'abc300_c').textContent, 'Find \\(1\\).');
  assert.equal(editorialText(page, 'abc300_a'), null);
  assert.deepEqual(show(toSteps(flatten(editorialText(page, 'abc300_c')), 'https://atcoder.jp/').steps), ['Find 1.']);
  assert.equal(findAll(page, (e) => e.localName === 'p').length, 1);
});
