import { stress } from './stress.js';
import { judge } from './judge.js';
import { debugMode } from './debug.js';
import { splitSamples } from './split.js';
import { contestBar } from './contestBar.js';
import { submitGuard } from './submitGuard.js';
import { codeHistory } from './history.js';
import { verdictNotifications } from './notify.js';
import { ocdReports } from './ocd.js';
import { vscode } from './vscode.js';
import { githubSync } from './github.js';
import { headerBundling } from './bundle.js';
import { insight } from './insight.js';
import { editorial } from './editorial.js';
import { notes } from './notes.js';
import { revisit } from './revisit.js';
import { tour } from './tour.js';

/** The order is the order of menu entries, and of `beforeSubmit` and `transformSubmit`. What the hooks mean is in registry.js. */
export const FEATURES = [
  stress,
  judge,
  debugMode,
  splitSamples,
  contestBar,
  submitGuard,
  codeHistory,
  verdictNotifications,
  ocdReports,
  vscode,
  githubSync,
  headerBundling,
  insight,
  editorial,
  notes,
  revisit,
  tour,
];
