import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

type Operation = {
  p_action: 'save' | 'undo' | 'leave';
  p_question?: string;
  p_note?: string;
  p_revision?: number;
  p_request?: string;
};
type Batch = { p_exam: string; p_version: string; p_session: string };
const prefix = (owner: string) => 'examly:reports:' + owner + ':';
const active = new Map<string, ReportOutbox>();

// Only explicit Report / Save / Undo actions go into the queue. Never send
// unsaved text typed into a box that the student dismissed.
export class ReportOutbox {
  readonly key: string;
  private draining?: Promise<void>;
  private warned = false;
  private left = false;
  private used = false;
  constructor(
    readonly owner: string,
    readonly batch: Batch,
    private pending: Operation[] = [],
    private onConflict?: () => void,
  ) {
    this.key = prefix(owner) + batch.p_session;
    active.set(this.key, this);
  }
  private persist() {
    try {
      if (this.pending.length) {
        localStorage.setItem(this.key, JSON.stringify({ batch: this.batch, pending: this.pending }));
      } else localStorage.removeItem(this.key);
    } catch {
      if (this.pending.length) {
        toast({
          title: 'Offline storage unavailable',
          description: 'Keep the page open while your report saves.',
        });
      }
    }
  }
  private async drain() {
    while (this.pending.length) {
      const op = this.pending[0];
      try {
        const { error } = await supabase.rpc('student_mark_reports', { ...this.batch, ...op });
        if (error) {
          if (['42501', 'P0001', '22023', '22P02'].includes(error.code)) {
            // A reviewer might have opened just one of several reports while
            // the device was offline. Keep the independent writes and leave event.
            if (op.p_question) this.pending = this.pending.filter((p) => p.p_question !== op.p_question);
            else this.pending.shift();
            this.persist();
            toast({
              title: 'Report could not be changed',
              description: 'The mark or report is no longer editable. Check the latest result.',
              variant: 'destructive',
            });
            this.onConflict?.();
            continue;
          }
          throw error;
        }
        this.pending.shift();
        this.persist();
        this.warned = false;
      } catch {
        if (!this.warned) {
          toast({ title: 'Report waiting to sync', description: 'Examly will retry when you reconnect.' });
        }
        this.warned = true;
        return;
      }
    }
    if (this.left) active.delete(this.key);
  }
  flush() {
    if (!this.pending.length) return Promise.resolve();
    return this.draining ??= this.drain().finally(() => {
      this.draining = undefined;
    });
  }
  change(question: string, revision: number, note?: string) {
    this.used = true;
    this.pending.push({
      p_question: question,
      p_revision: revision,
      p_note: note,
      p_action: note === undefined ? 'undo' : 'save',
      p_request: crypto.randomUUID(),
    });
    this.persist();
    return this.flush();
  }
  heartbeat() {
    if (this.pending.length) void this.flush();
    if (this.used && !this.left) {
      void Promise.resolve(supabase.rpc('student_mark_reports', { ...this.batch, p_action: 'active' })).catch(
        () => {},
      );
    }
  }
  recover() {
    // Another tab may still be editing this batch. Replay only recorded actions.
    // If the browser crashed before recording leave, the server deadline applies.
    this.left = true;
    return this.flush();
  }
  leave() {
    if (this.left) return;
    this.left = true;
    if (!this.used && !this.pending.length) {
      active.delete(this.key);
      return;
    }
    if (this.pending.at(-1)?.p_action !== 'leave') this.pending.push({ p_action: 'leave' });
    this.persist();
    return this.flush();
  }
}

export async function recoverReports(owner: string) {
  const jobs: Promise<void>[] = [];
  for (const box of active.values()) if (box.owner === owner) jobs.push(box.flush());
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix(owner)) || active.has(key)) continue;
      const { batch, pending } = JSON.parse(localStorage.getItem(key) ?? '{}');
      if (!batch || prefix(owner) + batch.p_session !== key || !Array.isArray(pending) || !pending.length) {
        continue;
      }
      // A failed exit may have saved only part of the queue. Server request IDs
      // and per-question revisions also protect concurrent tabs.
      const box = new ReportOutbox(owner, batch, pending);
      jobs.push(box.recover());
    }
  } catch { /* Storage disabled. In-memory writes still retry. */ }
  await Promise.all(jobs);
}
