import fs from 'node:fs';
import path from 'node:path';
import { HEADERS_DIR } from '../runner.js';

const MAX_HEADER_BYTES = 1024 * 1024;
const MAX_NAMES = 200;

/** Whether `file` is below `folder`. On Windows the same folder may be written in capitals or not. */
export function isInside(folder, file, { relative, isAbsolute, sep } = path) {
  const way = relative(folder, file);
  return way !== '' && way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

/** The text of the asked headers, by name. Null for those that are not in the user's folder. */
export function readHeaders({ names = [] }) {
  const files = {};
  for (const name of names.slice(0, MAX_NAMES)) {
    const at = path.resolve(HEADERS_DIR, String(name));
    const inside = isInside(HEADERS_DIR, at) && !String(name).includes('\0');
    const stat = inside ? fs.statSync(at, { throwIfNoEntry: false }) : null;
    files[name] = stat?.isFile() && stat.size <= MAX_HEADER_BYTES ? fs.readFileSync(at, 'utf8') : null;
  }
  return { files };
}

export const bundleRoutes = [{ method: 'POST', path: '/bundle/headers', handle: ({ body }) => readHeaders(body) }];
