/**
 * Lets compiled programs recurse as deep as on a judge.
 *
 * A browser gives WebAssembly about 1 MB of call stack, which a DFS over a path of 10^5 nodes uses up. This rewrites the
 * module so that every function which can call itself, directly or through others, first counts how much stack is in use.
 * When a stack is nearly full, the call moves to a new one: `connectStacks` below suspends the program (JavaScript Promise
 * Integration), runs the call on a stack of its own and goes on with the result.
 *
 * For a recursive function `f` the old code moves to a new function at the end of the module, and `f` becomes a small wrapper
 * around it, so no index in the module changes. A new table holds the way out to JavaScript (0) and, from 1 on, for each such
 * function one without parameters that takes them from global variables.
 */
export const SECTION = { type: 1, import: 2, function: 3, table: 4, memory: 5, global: 6, export: 7, element: 9, code: 10, data: 11 };
const ORDER = [1, 2, 3, 4, 5, 13, 6, 7, 8, 9, 12, 10, 11];
const I32 = 0x7f;
const ZERO = { 0x7f: [0x41, 0], 0x7e: [0x42, 0], 0x7d: [0x43, 0, 0, 0, 0], 0x7c: [0x44, 0, 0, 0, 0, 0, 0, 0, 0], 0x7b: [0xfd, 12, ...Array(16).fill(0)] };

/** Bytes of one stack that may be used before a call moves to the next. V8 gives each about 984 KB. */
const STACK_LIMIT = 700 * 1024;
const PAGE = 65536;
/** What a frame needs besides its variables, for the function and its wrapper together. */
const FRAME_BASE = 176;

function uleb(n) {
  const out = [];
  do {
    const byte = n % 128;
    n = Math.floor(n / 128);
    out.push(n ? byte | 0x80 : byte);
  } while (n);
  return out;
}

function sleb(n) {
  const out = [];
  for (;;) {
    const byte = n & 0x7f;
    n >>= 7;
    if ((n === 0 && !(byte & 0x40)) || (n === -1 && byte & 0x40)) return [...out, byte];
    out.push(byte | 0x80);
  }
}

export class Reader {
  constructor(bytes, pos = 0, end = bytes.length) {
    this.bytes = bytes;
    this.pos = pos;
    this.end = end;
  }

  byte() { return this.bytes[this.pos++]; }

  u32() {
    let result = 0;
    let scale = 1;
    for (;;) {
      const b = this.bytes[this.pos++];
      result += (b & 0x7f) * scale;
      if (!(b & 0x80)) return result;
      scale *= 128;
    }
  }

  leb() { while (this.bytes[this.pos++] & 0x80); }

  skipName() {
    const length = this.u32();
    this.pos += length;
  }

  list(read) { return Array.from({ length: this.u32() }, (_, i) => read(i)); }

  limits() {
    const flags = this.byte();
    this.leb();
    if (flags & 1) this.leb();
  }

  constExpr() { // only what linkers write: one constant or a global, and end
    while (instruction(this) !== 0x0b);
  }
}

const memarg = (r) => {
  if (r.u32() & 0x40) r.leb();
  r.leb();
};

/** Steps over one instruction and returns its opcode. Calls are told to `onCall`. */
export function instruction(r, onCall) {
  const op = r.byte();
  if (op >= 0x45 && op <= 0xc4) return op;
  if (op >= 0x28 && op <= 0x3e) { memarg(r); return op; }
  if ((op >= 0x20 && op <= 0x26) || op === 0x41 || op === 0x42) { r.leb(); return op; }
  switch (op) {
    case 0x00: case 0x01: case 0x05: case 0x0a: case 0x0b: case 0x0f: case 0x19: case 0x1a: case 0x1b: case 0xd1: case 0xd3: case 0xd4:
      break;
    case 0x02: case 0x03: case 0x04: case 0x06: case 0x07: case 0x08: case 0x09: case 0x0c: case 0x0d: case 0x18:
    case 0x3f: case 0x40: case 0xd0: case 0xd2: case 0xd5: case 0xd6:
      r.leb();
      break;
    case 0x0e:
      for (let n = r.u32() + 1; n; n--) r.leb();
      break;
    case 0x10: case 0x12:
      onCall?.(r.u32(), -1);
      break;
    case 0x11: case 0x13:
      onCall?.(-1, r.u32());
      r.leb();
      break;
    case 0x14: case 0x15:
      onCall?.(-1, r.u32());
      break;
    case 0x1c:
      for (let n = r.u32(); n; n--) r.leb();
      break;
    case 0x1f:
      r.leb();
      for (let n = r.u32(); n; n--) {
        if (r.byte() < 2) r.leb();
        r.leb();
      }
      break;
    case 0x43: r.pos += 4; break;
    case 0x44: r.pos += 8; break;
    case 0xfc: {
      const sub = r.u32();
      if (sub >= 8) r.leb();
      if (sub === 8 || sub === 10 || sub === 12 || sub === 14) r.leb();
      break;
    }
    case 0xfd: {
      const sub = r.u32();
      if (sub <= 11 || sub === 92 || sub === 93) memarg(r);
      else if (sub === 12 || sub === 13) r.pos += 16;
      else if (sub >= 21 && sub <= 34) r.pos += 1;
      else if (sub >= 84 && sub <= 91) { memarg(r); r.pos += 1; }
      break;
    }
    case 0xfe:
      if (r.u32() === 3) r.pos += 1;
      else memarg(r);
      break;
    default:
      throw new Error(`Unknown WebAssembly instruction 0x${op.toString(16)}`);
  }
  return op;
}

export function readSections(bytes) {
  const r = new Reader(bytes, 8);
  const sections = new Map();
  while (r.pos < r.end) {
    const at = r.pos;
    const id = r.byte();
    const size = r.u32();
    if (id) sections.set(id, Object.assign(new Reader(bytes, r.pos, r.pos + size), { at })); // custom sections are left out
    r.pos += size;
  }
  return sections;
}

const section = (sections, id, read) => {
  const from = sections.get(id);
  return from ? read(new Reader(from.bytes, from.pos, from.end)) : null;
};

/** Which functions can end up in themselves again (Tarjan's strongly connected components, without recursion). */
function recursiveFunctions(count, edgesOf) {
  const index = new Int32Array(count).fill(-1);
  const low = new Int32Array(count);
  const onStack = new Uint8Array(count);
  const found = new Set();
  const stack = [];
  let next = 0;
  for (let root = 0; root < count; root++) {
    if (index[root] >= 0) continue;
    const work = [[root, edgesOf(root), 0]];
    index[root] = low[root] = next++;
    stack.push(root);
    onStack[root] = 1;
    while (work.length) {
      const top = work[work.length - 1];
      const [v, edges] = top;
      if (top[2] < edges.length) {
        const w = edges[top[2]++];
        if (w === v) found.add(v);
        if (index[w] < 0) {
          index[w] = low[w] = next++;
          stack.push(w);
          onStack[w] = 1;
          work.push([w, edgesOf(w), 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) low[work[work.length - 1][0]] = Math.min(low[work[work.length - 1][0]], low[v]);
      if (low[v] !== index[v]) continue;
      const group = [];
      let w;
      do {
        w = stack.pop();
        onStack[w] = 0;
        group.push(w);
      } while (w !== v);
      if (group.length > 1) group.forEach((g) => found.add(g));
    }
  }
  return found;
}

const lengthOf = (chunks) => chunks.reduce((n, c) => n + c.length, 0);

function joined(chunks) {
  const out = new Uint8Array(lengthOf(chunks));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The module with a limit for its memory, or it could take 4 GB. It always gets what its global variables need. */
export function limitMemory(bytes, maxBytes) {
  const memory = readSections(bytes).get(SECTION.memory);
  if (!memory) return bytes;
  const r = new Reader(bytes, memory.pos, memory.end);
  if (r.u32() !== 1 || r.byte() > 1) return bytes;
  const least = r.u32();
  const body = [1, 1, ...uleb(least), ...uleb(Math.min(PAGE, Math.max(least, Math.ceil(maxBytes / PAGE))))];
  return joined([bytes.subarray(0, memory.at), Uint8Array.from([SECTION.memory, ...uleb(body.length), ...body]), bytes.subarray(memory.end)]);
}

/**
 * Enough of `among` that every way from a function back to itself leads through one of them: those that a depth-first search
 * meets again while it is still inside them. A node from `count` on stands for a call through a pointer, and gives its caller.
 */
function onEveryCycle(count, among, edgesOf) {
  const found = new Set();
  const state = new Map(); // 1 while inside, 2 after
  for (const root of among) {
    if (state.has(root)) continue;
    const work = [[root, edgesOf(root), 0]];
    state.set(root, 1);
    while (work.length) {
      const top = work[work.length - 1];
      if (top[2] === top[1].length) {
        state.set(top[0], 2);
        work.pop();
        continue;
      }
      const to = top[1][top[2]++];
      if (!among.has(to) || state.get(to) === 2) continue;
      if (state.get(to) === 1) found.add(to < count ? to : top[0]);
      else {
        state.set(to, 1);
        work.push([to, edgesOf(to), 0]);
      }
    }
  }
  return found;
}

/**
 * Returns the module with deep recursion, or the bytes unchanged when nothing in it is recursive. With `sparse` only some of the
 * functions in each cycle count the stack, and each counts for `sparse` of its size. That is faster for a large program whose
 * recursion goes through many functions.
 */
export function deepenStack(bytes, { sparse = 0 } = {}) {
  const sections = readSections(bytes);
  const types = section(sections, SECTION.type, (r) => r.list(() => {
    if (r.byte() !== 0x60) throw new Error('Unknown WebAssembly type');
    const params = r.list(() => r.byte());
    return { params, results: r.list(() => r.byte()) };
  }));

  const funcTypes = [];
  let globals = 0;
  let tables = 0;
  section(sections, SECTION.import, (r) => r.list(() => {
    r.skipName();
    r.skipName();
    const kind = r.byte();
    if (kind === 0) funcTypes.push(r.u32());
    else if (kind === 1) { r.leb(); r.limits(); tables++; } else if (kind === 2) r.limits();
    else if (kind === 3) { r.byte(); r.byte(); globals++; } else { r.byte(); r.leb(); }
  }));
  const imported = funcTypes.length;
  section(sections, SECTION.function, (r) => r.list(() => funcTypes.push(r.u32())));
  const count = funcTypes.length - imported;
  globals += section(sections, SECTION.global, (r) => r.u32()) || 0;
  tables += section(sections, SECTION.table, (r) => r.u32()) || 0;

  // A call through a pointer may reach every function of that type whose address is in a table. In the graph of who calls whom
  // each type is a node of its own, `count` + its index, between the callers and those functions.
  const byType = new Map();
  section(sections, SECTION.element, (r) => r.list(() => {
    const flags = r.u32();
    if (flags & 4) throw new Error('Unknown WebAssembly element segment');
    if (!(flags & 1)) {
      if (flags & 2) r.leb();
      r.constExpr();
    }
    if (flags & 3) r.byte();
    r.list(() => {
      const f = r.u32();
      const type = funcTypes[f];
      if (!byType.has(type)) byType.set(type, []);
      if (f >= imported) byType.get(type).push(f - imported);
    });
  }));

  const bodies = section(sections, SECTION.code, (r) => r.list((i) => {
    const size = r.u32();
    const body = { start: r.pos, end: r.pos + size, locals: 0, calls: new Set() };
    r.list(() => { body.locals += r.u32(); r.byte(); });
    while (r.pos < body.end) {
      instruction(r, (f, type) => {
        if (f >= imported) body.calls.add(f - imported);
        else if (f < 0) body.calls.add(count + type);
      });
    }
    if (r.pos !== body.end) throw new Error(`Function ${i} could not be read`);
    return body;
  }));

  const typeOf = (f) => types[funcTypes[f + imported]];
  const canWrap = (f) => [...typeOf(f).params, ...typeOf(f).results].every((t) => ZERO[t]);
  const edgesOf = (f) => (f < count ? [...bodies[f].calls] : byType.get(f - count) || []);
  const recursive = recursiveFunctions(count + types.length, edgesOf);
  const wrapped = [...(sparse ? onEveryCycle(count, recursive, edgesOf) : recursive)]
    .filter((f) => f < count && canWrap(f)).sort((a, b) => a - b);
  if (!wrapped.length) return bytes;

  // Values cross from one stack to the next in globals.
  const used = globals++;
  const slots = {};
  const newGlobals = [[I32, 1, ...ZERO[I32], 0x0b]];
  const slotsFor = (list) => {
    const seen = {};
    return list.map((t) => {
      const n = seen[t] = (seen[t] ?? -1) + 1;
      slots[t] ??= [];
      if (n === slots[t].length) {
        slots[t].push(globals++);
        newGlobals.push([t, 1, ...ZERO[t], 0x0b]);
      }
      return slots[t][n];
    });
  };
  const get = (op, list) => list.flatMap((i) => [op, ...uleb(i)]);

  const [voidType, growType] = [types.length, types.length + 1];
  const GROW = [0x41, 0, 0x11, ...uleb(growType), ...uleb(tables)];
  const wrappers = new Map();
  const movedTypes = [];
  const moved = [];
  const thunks = [];
  const firstNew = funcTypes.length;
  wrapped.forEach((f, id) => {
    const { params, results } = typeOf(f);
    const body = bodies[f];
    const target = firstNew + id;
    const paramSlots = slotsFor(params);
    const resultSlots = slotsFor(results);
    const args = params.map((_, i) => i);
    const saved = params.length;
    const weight = Math.min(STACK_LIMIT, (sparse || 1) * (FRAME_BASE + 8 * (2 * params.length + body.locals)));
    const code = [
      1, 1, I32, // one more variable: the stack in use before this call
      0x23, ...uleb(used), 0x22, ...uleb(saved), 0x41, ...sleb(weight), 0x6a, 0x24, ...uleb(used),
      0x23, ...uleb(used), 0x41, ...sleb(STACK_LIMIT), 0x4a, 0x04, 0x40,
      ...args.flatMap((i) => [0x20, ...uleb(i), 0x24, ...uleb(paramSlots[i])]),
      0x41, 0, 0x24, ...uleb(used),
      0x41, ...sleb(id + 1), ...GROW,
      0x20, ...uleb(saved), 0x24, ...uleb(used),
      ...get(0x23, resultSlots), 0x0f,
      0x0b,
      ...get(0x20, args), 0x10, ...uleb(target),
      0x20, ...uleb(saved), 0x24, ...uleb(used),
      0x0b,
    ];
    wrappers.set(f, code);
    movedTypes.push(funcTypes[f + imported]);
    moved.push(body);
    thunks.push([0, ...get(0x23, paramSlots), 0x10, ...uleb(target), ...[...resultSlots].reverse().flatMap((i) => [0x24, ...uleb(i)]), 0x0b]);
  });
  const firstThunk = firstNew + wrapped.length;
  const enter = firstThunk + wrapped.length; // (id) calls one of them
  thunks.push([0, 0x20, 0, 0x11, ...uleb(voidType), ...uleb(tables), 0x0b]);
  const named = (name, kind, index) => [name.length, ...[...name].map((c) => c.charCodeAt(0)), kind, ...uleb(index)];
  const size = uleb(wrapped.length + 1);

  const parts = [bytes.subarray(0, 8)];
  const extend = (id, extra) => {
    const from = sections.get(id);
    const r = from && new Reader(bytes, from.pos, from.end);
    const count = r ? r.u32() : 0;
    emit(id, [Uint8Array.from(uleb(count + extra.length)), ...(r ? [bytes.subarray(r.pos, from.end)] : []), Uint8Array.from(extra.flat())]);
  };
  function emit(id, chunks) {
    parts.push(Uint8Array.from([id, ...uleb(lengthOf(chunks))]), joined(chunks));
  }
  for (const id of ORDER) {
    if (id === SECTION.type) extend(id, [[0x60, 0, 0], [0x60, 1, I32, 0]]);
    else if (id === SECTION.function) extend(id, [...movedTypes, ...wrapped.map(() => voidType), growType].map(uleb));
    else if (id === SECTION.table) extend(id, [[0x70, 1, ...size, ...size]]);
    else if (id === SECTION.global) extend(id, newGlobals);
    else if (id === SECTION.export) extend(id, [named('cfse_enter', 0, enter), named('cfse_stacks', 1, tables)]);
    else if (id === SECTION.element) extend(id, [[2, ...uleb(tables), 0x41, 1, 0x0b, 0, ...uleb(wrapped.length), ...wrapped.flatMap((_, i) => uleb(firstThunk + i))]]);
    else if (id === SECTION.code) {
      const chunks = [Uint8Array.from(uleb(bodies.length + moved.length + thunks.length))];
      const own = (code) => chunks.push(Uint8Array.from([...uleb(code.length), ...code]));
      const old = ({ start, end }) => chunks.push(Uint8Array.from(uleb(end - start)), bytes.subarray(start, end));
      bodies.forEach((body, f) => (wrappers.has(f) ? own(wrappers.get(f)) : old(body)));
      moved.forEach(old);
      thunks.forEach(own);
      emit(id, chunks);
    } else if (sections.has(id)) {
      const from = sections.get(id);
      emit(id, [bytes.subarray(from.pos, from.end)]);
    }
  }
  return joined(parts);
}

/** (module (import "" "grow" (func (param i32))) (func (export "grow") (param i32) (call 0 (local.get 0)))) as only a function of WebAssembly can be in a table. */
const GROW_MODULE = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 0x60, 1, I32, 0, 2, 9, 1, 0, 4, 103, 114, 111, 119, 0, 0, 3, 2, 1, 0, 7, 8, 1, 4, 103, 114, 111, 119, 0, 1, 10, 8, 1, 6, 0, 0x20, 0, 0x10, 0, 0x0b]);

/**
 * Gives an instance of such a module its stacks. It then has to be started with WebAssembly.promising. When it wants more than
 * `most` at once, `onFull` is called and the program stays suspended for good. Without `onFull` the call throws a RangeError,
 * which a program with exceptions could catch.
 */
export function connectStacks({ cfse_enter: enter, cfse_stacks: table }, { most = 1000, onFull = null } = {}) {
  if (!table) return;
  const start = WebAssembly.promising(enter);
  let stacks = 0;
  const grow = new WebAssembly.Suspending((id) => {
    if (stacks >= most) {
      if (!onFull) throw new RangeError('Maximum call stack size exceeded');
      onFull();
      return new Promise(() => {});
    }
    stacks += 1;
    return Promise.resolve().then(() => start(id)).finally(() => { stacks -= 1; });
  });
  table.set(0, new WebAssembly.Instance(new WebAssembly.Module(GROW_MODULE), { '': { grow } }).exports.grow);
}
