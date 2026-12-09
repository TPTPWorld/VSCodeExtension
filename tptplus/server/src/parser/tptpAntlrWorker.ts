import { parentPort, workerData } from 'worker_threads';

import { parseTptpDocument } from './tptpAntlrParser';
import { analyzeLiveTptp } from './liveAnalysis';
import type { TptpAntlrWorkerData } from './tptpAntlrWorkerRunner';

if (!parentPort) {
  throw new Error('The ANTLR parser worker must run in a worker thread.');
}

const port = parentPort;
const data = workerData as TptpAntlrWorkerData;
const analysis = data.mode === 'live'
  ? analyzeLiveTptp(data.text)
  : parseTptpDocument(data.text, data.useOptimizedGrammar);
void analysis.then(result => port.postMessage(result));
