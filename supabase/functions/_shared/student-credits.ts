// This ledger models a student's price per logical action. Provider calls,
// rate limits and the technical budgets are accounted for separately.
type Action = "exam_generation" | "practice_generation" | "exam_marking" | "practice_marking" | "profile_creation" | "tutoring";
type Status = "reserved" | "charged" | "refunded";
type Client = { rpc(name: string, args: Record<string, string>): PromiseLike<{error: unknown}> };

/** Fingerprint only. Never put prompts, student answers or source material in billing history. */
export async function creditKey(...parts: unknown[]) {
  const input = new TextEncoder().encode(JSON.stringify(parts));
  const bytes = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export class StudentCredits {
  private started?: Promise<void>;
  private settled?: Promise<void>;
  constructor(
    private db: Client,
    private user: string,
    private action: Action,
    private key: string,
    private attempt: string = globalThis.crypto?.randomUUID?.() ?? String(Date.now()),
  ) {}

  // Reserve lazily at the paid branch. Cache hits, deterministic questions,
  // already-graded receipts and rate-limit rejections need no ledger entry.
  reserve() {
    return this.started ??= this.record("reserved");
  }

  async finish(success: boolean) {
    if (!this.started) return;
    await this.started;
    return this.settled ??= this.record(success ? "charged" : "refunded");
  }

  private async record(status: Status) {
    // Simulation must not make an exam unavailable, including during rollout.
    // One idempotent retry handles a lost RPC acknowledgement.
    for (let i = 0; i < 2; i++) {
      try {
        const { error } = await this.db.rpc("examly_credit_action", {
          p_user: this.user, p_key: this.key, p_attempt: this.attempt,
          p_action: this.action, p_status: status,
        });
        if (!error) return;
      } catch { /* Network interruption. Reuse every identifier. */ }
    }
    console.error("Simulated credit update unavailable", this.action, status);
  }
}
