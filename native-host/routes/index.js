import { stressRoutes } from './stress.js';
import { vscodeRoutes } from './vscode.js';
import { githubRoutes } from './github.js';
import { bundleRoutes } from './bundle.js';

/**
 * What the features add to the local runner. The server has checked the token and the origin before any of these run.
 *   { method, path, handle({ body, query }) }                          returns an object, sent as JSON with `ok: true` unless it says otherwise
 *   { method: 'POST', path, stream: true, handle(body, emit, controller) }  sends events, one per line, like /run
 */
export const ROUTES = [...stressRoutes, ...vscodeRoutes, ...githubRoutes, ...bundleRoutes];
