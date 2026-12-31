import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { supabaseRest } from "../push/supabase-rest";

const clients = new AsyncLocalStorage<string>();
export const capacityEnabled = () => process.env.MURATTAB_CAPACITY_ENABLED === "true";
export const withIntelligenceClient = <T>(client: string, operation: () => T): T => clients.run(client, operation);
export class CapacityError extends Error {
  constructor(public readonly code: "QUEUE_FULL" | "DAILY_BUDGET" | "CLIENT_BUDGET") { super(code); }
}

/** Only anonymous hashes, token counters and short-lived tickets enter the database. */
export async function acquireCapacity(signal: AbortSignal, pool: "shared" | "groq" = "shared") {
  const ticket = randomUUID();
  const client = clients.getStore() || createHash("sha256").update("internal-intelligence-job").digest("hex");
  let reserved = 0;
  let charged = 0;
  const call = (action: string, tokens = 0, currentSignal = signal) => supabaseRest<number>(pool === "groq" ? "rpc/groq_capacity" : "rpc/intelligence_capacity", {
    method: "POST", body: JSON.stringify({ p_action: action, p_ticket: ticket, p_client: client, p_tokens: tokens }),
    signal: AbortSignal.any([currentSignal, AbortSignal.timeout(4000)])
  });
  const release = async () => {
    // A failed/unknown provider response is conservatively charged its reservation.
    await call("release", Math.max(0, reserved - charged), AbortSignal.timeout(4000));
  };
  try {
    while (true) {
      signal.throwIfAborted();
      const state = await call("acquire");
      if (state === 0) break;
      if (pool === "groq") throw new CapacityError("QUEUE_FULL");
      if (state !== 1) throw new CapacityError("QUEUE_FULL");
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => signal.removeEventListener("abort", abort);
        const timer = setTimeout(() => { cleanup(); resolve(); }, 2500);
        const abort = () => { clearTimeout(timer); cleanup(); reject(signal.reason); };
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    }
    return {
      async reserve(tokens: number) {
        const state = await call("reserve", tokens);
        if (state !== 0) throw new CapacityError(state === 4 ? "CLIENT_BUDGET" : "DAILY_BUDGET");
        reserved += tokens;
        charged += tokens;
      },
      async reconcile(reservation: number, actual: number) {
        // No extra credit if usage exceeds the conservative estimate.
        if (Number.isSafeInteger(actual) && actual >= 0) {
          if (actual > reservation) {
            await call("record", actual - reservation);
            reserved += actual - reservation;
            charged += actual - reservation;
          } else charged -= reservation - actual;
        }
      },
      release
    };
  } catch (error) {
    await release().catch(() => undefined); // Expiring leases recover disconnected workers.
    throw error;
  }
}
