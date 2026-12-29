/**
 * Runs everything that knows T3. Loading and decoding take up to half a second at a time, which nobody notices here:
 * the keyboard and the screen live in the other thread.
 */
import * as NodeWorkerThreads from "node:worker_threads";
import { startLive } from "../live.ts";
import type { FromWorker, ToWorker, WorkerInput } from "./protocol.ts";
import { serve } from "./serve.ts";

const port = NodeWorkerThreads.parentPort!;
const post = (message: FromWorker) => port.postMessage(message);
const answer = serve(startLive(NodeWorkerThreads.workerData as WorkerInput, post), post);
port.on("message", (message: ToWorker) => answer(message));
