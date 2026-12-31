/**
 * What a compiled program gets from its system: input, output, a clock, random numbers and files in memory.
 * The calls are those of WASI preview 1 (https://github.com/WebAssembly/WASI/tree/main/legacy/preview1).
 */
const OK = 0;
const BAD_FILE = 8;
const EXISTS_NOT = 44;
const NOT_THERE = 52; // the call itself is missing
const NOT_SEEKABLE = 70;
const ROOT = 3;
const STREAM = 6;
const FOLDER = 3;
const FILE = 4;
const CREATE = 1;
const TRUNCATE = 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Collects output in few large pieces, as programs may print a character at a time. */
export class Output {
  constructor(maxBytes) {
    this.maxBytes = maxBytes;
    this.bytes = new Uint8Array(1024);
    this.length = 0;
  }

  /** Returns false when it was too much. What still fits is kept. */
  add(piece) {
    const fits = Math.min(piece.length, this.maxBytes - this.length);
    if (this.length + fits > this.bytes.length) {
      const larger = new Uint8Array(Math.max(this.length + fits, this.bytes.length * 2));
      larger.set(this.bytes.subarray(0, this.length));
      this.bytes = larger;
    }
    this.bytes.set(piece.subarray(0, fits), this.length);
    this.length += fits;
    return fits === piece.length;
  }

  text() { return decoder.decode(this.bytes.subarray(0, this.length)); }
}

/**
 *   memory()                   the memory of the program
 *   args, files                strings, and { name: text } for what it may open
 *   read(buffer)               fills it from the input and returns how much that was, 0 at the end. May return a promise.
 *   write(isError, bytes)      `bytes` are only valid during the call
 *   exit(code)                 must not return
 */
export function systemCalls({ memory, args = [], files = {}, read, write, exit }) {
  const view = () => new DataView(memory().buffer);
  const slice = (at, length) => new Uint8Array(memory().buffer, at, length);
  const disk = new Map(Object.entries(files).map(([name, text]) => [name, { bytes: encoder.encode(text) }]));
  const open = new Map(); // descriptor -> { file, at }

  const setU32 = (at, value) => view().setUint32(at, value, true);
  const setU64 = (at, value) => view().setBigUint64(at, BigInt(value), true);
  const buffers = (list, count) => Array.from({ length: count }, (_, i) => slice(view().getUint32(list + 8 * i, true), view().getUint32(list + 8 * i + 4, true)));

  const listSizes = (list) => (count, bytes) => {
    setU32(count, list.length);
    setU32(bytes, list.reduce((sum, text) => sum + encoder.encode(text).length + 1, 0));
    return OK;
  };
  const listItems = (list) => (pointers, at) => {
    list.forEach((text, i) => {
      const bytes = encoder.encode(`${text}\0`);
      setU32(pointers + 4 * i, at);
      slice(at, bytes.length).set(bytes);
      at += bytes.length;
    });
    return OK;
  };

  const kindOf = (fd) => (fd < ROOT ? STREAM : fd === ROOT ? FOLDER : open.has(fd) ? FILE : 0);
  const stat = (at, kind, size) => {
    slice(at, 64).fill(0);
    view().setUint8(at + 16, kind);
    setU64(at + 24, 1);
    setU64(at + 32, size);
    return OK;
  };
  const nameAt = (path, length) => decoder.decode(slice(path, length)).replace(/^(\.?\/)+/, '');

  /** Writes into a file, whose room grows by doubling. Returns where that ends. */
  const put = ({ file, at }, piece) => {
    const end = at + piece.length;
    if (end > file.bytes.length) {
      file.room ??= file.bytes;
      if (end > file.room.length) {
        const larger = new Uint8Array(Math.max(end, file.room.length * 2));
        larger.set(file.bytes);
        file.room = larger;
      }
      file.bytes = file.room.subarray(0, end);
    }
    file.bytes.set(piece, at);
    return end;
  };

  const total = (done, result) => {
    setU32(result, done);
    return OK;
  };

  return {
    args_sizes_get: listSizes(args),
    args_get: listItems(args),
    environ_sizes_get: listSizes([]),
    environ_get: listItems([]),
    clock_res_get: (id, result) => { setU64(result, 1000); return OK; },
    clock_time_get(id, precision, result) {
      setU64(result, Math.round((id === 0 ? Date.now() : performance.now()) * 1e6));
      return OK;
    },
    random_get(at, length) {
      for (let done = 0; done < length; done += 65536) crypto.getRandomValues(slice(at + done, Math.min(65536, length - done)));
      return OK;
    },
    sched_yield: () => OK,
    poll_oneoff(subscriptions, events, count, result) {
      // Sleeping takes no time here: nothing else could happen meanwhile
      for (let i = 0; i < count; i++) {
        slice(events + 32 * i, 32).fill(0);
        view().setBigUint64(events + 32 * i, view().getBigUint64(subscriptions + 48 * i, true), true);
        view().setUint8(events + 32 * i + 10, view().getUint8(subscriptions + 48 * i + 8));
      }
      return total(count, result);
    },
    proc_exit: exit,

    fd_read(fd, list, count, result) {
      if (fd === 0) {
        const targets = buffers(list, count).filter((b) => b.length);
        if (!targets.length) return total(0, result);
        const first = read(targets[0]);
        if (typeof first === 'number') {
          let done = first;
          for (let i = 1; i < targets.length && done && targets[i - 1].length; i++) {
            const more = read(targets[i], true);
            if (typeof more !== 'number' || !more) break;
            done += more;
          }
          return total(done, result);
        }
        return first.then((done) => total(done, result));
      }
      const handle = open.get(fd);
      if (!handle) return BAD_FILE;
      let done = 0;
      for (const target of buffers(list, count)) {
        const piece = handle.file.bytes.subarray(handle.at, handle.at + target.length);
        target.set(piece);
        handle.at += piece.length;
        done += piece.length;
      }
      return total(done, result);
    },
    fd_write(fd, list, count, result) {
      const pieces = buffers(list, count);
      const length = pieces.reduce((sum, p) => sum + p.length, 0);
      if (fd === 1 || fd === 2) for (const piece of pieces) write(fd === 2, piece);
      else if (open.has(fd)) {
        const handle = open.get(fd);
        for (const piece of pieces) handle.at = put(handle, piece);
      } else return BAD_FILE;
      return total(length, result);
    },
    fd_seek(fd, offset, whence, result) {
      const handle = open.get(fd);
      if (!handle) return fd < ROOT ? NOT_SEEKABLE : BAD_FILE;
      handle.at = Math.max(0, Number(offset) + [0, handle.at, handle.file.bytes.length][whence]);
      setU64(result, handle.at);
      return OK;
    },
    fd_tell(fd, result) {
      if (!open.has(fd)) return NOT_SEEKABLE;
      setU64(result, open.get(fd).at);
      return OK;
    },
    fd_close(fd) { return open.delete(fd) || fd <= ROOT ? OK : BAD_FILE; },
    fd_fdstat_get(fd, at) {
      const kind = kindOf(fd);
      if (!kind) return BAD_FILE;
      slice(at, 24).fill(0);
      view().setUint8(at, kind);
      view().setBigUint64(at + 8, 0xffffffffffffffffn, true);
      view().setBigUint64(at + 16, 0xffffffffffffffffn, true);
      return OK;
    },
    fd_fdstat_set_flags: () => OK,
    fd_filestat_get(fd, at) {
      const kind = kindOf(fd);
      return kind ? stat(at, kind, open.get(fd)?.file.bytes.length || 0) : BAD_FILE;
    },
    fd_prestat_get(fd, at) {
      if (fd !== ROOT) return BAD_FILE;
      setU32(at, 0);
      setU32(at + 4, 1);
      return OK;
    },
    fd_prestat_dir_name(fd, at, length) {
      if (fd !== ROOT) return BAD_FILE;
      slice(at, length).set(encoder.encode('/').subarray(0, length));
      return OK;
    },
    path_filestat_get(fd, flags, path, length, at) {
      const name = nameAt(path, length);
      if (!name || name === '.') return stat(at, FOLDER, 0);
      return disk.has(name) ? stat(at, FILE, disk.get(name).bytes.length) : EXISTS_NOT;
    },
    path_open(fd, lookup, path, length, how, rights, inheriting, flags, result) {
      const name = nameAt(path, length);
      if (!disk.has(name) && !(how & CREATE)) return EXISTS_NOT;
      if (!disk.has(name) || how & TRUNCATE) disk.set(name, { bytes: new Uint8Array(0) });
      let next = ROOT + 1;
      while (open.has(next)) next += 1;
      open.set(next, { file: disk.get(name), at: 0 });
      return total(next, result);
    },
  };
}

/** `calls`, and an answer for every other one that the program imports. */
export function importsFor(module, calls) {
  const imports = {};
  for (const { module: from, name } of WebAssembly.Module.imports(module)) {
    imports[from] ??= {};
    imports[from][name] = calls[name] || (() => NOT_THERE);
  }
  return imports;
}
