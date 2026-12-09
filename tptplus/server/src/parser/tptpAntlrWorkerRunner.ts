import * as path from 'path';
import { clearTimeout, setTimeout } from 'node:timers';
import { Worker } from 'worker_threads';
import {
  CancellationToken,
  Disposable,
  LSPErrorCodes,
  ResponseError,
} from 'vscode-languageserver/node';

import type { TptpAntlrParseResult } from './tptpAntlrParser';
import type { LiveAnalysis } from '../../../protocol/liveCheck';

export type TptpAntlrWorkerData =
  | { text: string; useOptimizedGrammar: boolean; mode: 'parse' }
  | { text: string; mode: 'live' };

function cancelled(): ResponseError<void> {
  return new ResponseError(LSPErrorCodes.RequestCancelled, 'ANTLR parse cancelled.');
}

/** Runs CPU-bound parsing off the server thread, with cancellation and no deadline. */
export function parseTptpDocumentInWorker(
  text: string,
  token: CancellationToken,
  useOptimizedGrammar = true
): Promise<TptpAntlrParseResult> {
  return runWorker({ text, useOptimizedGrammar, mode: 'parse' }, token);
}

export function analyzeLiveTptpInWorker(text: string, token: CancellationToken): Promise<LiveAnalysis> {
  return runWorker({ text, mode: 'live' }, token);
}

function runWorker<Result>(data: TptpAntlrWorkerData, token: CancellationToken): Promise<Result> {
  if (token.isCancellationRequested) {
    return Promise.reject(cancelled());
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'tptpAntlrWorker.js'), {
      workerData: data,
      resourceLimits: data.mode === 'live' ? { maxOldGenerationSizeMb: 128 } : undefined,
    });
    let settled = false;
    let cancellation: Disposable | undefined;
    let deadline: NodeJS.Timeout | undefined;

    const finish = (complete: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(deadline);
      cancellation?.dispose();
      // Termination interrupts synchronous ANTLR work; a message to the worker
      // could only be handled after parsing finishes. Wait for it to exit before
      // settling the request, including on success and failure.
      void worker.terminate().then(complete, reject);
    };

    worker.once('message', (result: Result) => {
      if (token.isCancellationRequested) {
        finish(() => reject(cancelled()));
      } else {
        finish(() => resolve(result));
      }
    });
    worker.once('error', error => finish(() => reject(error)));
    worker.once('exit', code => {
      finish(() => reject(new Error(
        `ANTLR parser worker exited without returning a result (code ${code}).`
      )));
    });
    if (data.mode === 'live') {
      deadline = setTimeout(() => finish(() => reject(new Error('The live check ran out of time.'))), 2500);
    }
    cancellation = token.onCancellationRequested(() => finish(() => reject(cancelled())));
    if (token.isCancellationRequested) {
      finish(() => reject(cancelled()));
    }
  });
}
