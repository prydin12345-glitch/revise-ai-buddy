import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { recoverReports, ReportOutbox } from '@/lib/mark-report-outbox';
import type { MarkReports } from '@/components/review/ReviewBoxes';
import { useWorkspaceSession } from './use-workspace-session';
import { toast } from './use-toast';

type Row = { revision: number; note: string | null; opened: boolean };
export function useMarkReports(exam?: string, version?: string) {
  const { ownerId } = useWorkspaceSession();
  const [current, setCurrent] = useState<{ key: string; reports: MarkReports }>();
  const key = [ownerId, exam, version].join(':');
  useEffect(() => {
    if (!ownerId || !exam || !version) return;
    let disposed = false;
    const batch = { p_exam: exam, p_version: version, p_session: crypto.randomUUID() };
    let rows: Record<string, Row> = {};
    const update = () => {
      if (disposed) return;
      const notes: Record<string, string> = {};
      for (const [id, row] of Object.entries(rows)) if (row.note !== null) notes[id] = row.note;
      setCurrent({
        key,
        reports: {
          notes,
          allowed: (id) => !!rows[id],
          opened: (id) => rows[id]?.opened,
          save: change,
          undo: (id) => change(id),
        },
      });
    };
    function change(id: string, note?: string) {
      const row = rows[id];
      if (!row || row.opened || disposed) return;
      void box.change(id, row.revision++, note);
      row.note = note ?? null;
      update();
    }
    async function load() {
      try {
        const { data, error } = await supabase.rpc('student_mark_reports', { ...batch, p_action: 'list' });
        if (disposed) return;
        if (error || !data) throw error;
        rows = data as Record<string, Row>;
        update();
      } catch {
        if (!disposed) {
          setCurrent(undefined);
          toast({ title: 'Mark reports unavailable', description: 'Reopen the paper to check your reports.' });
        }
      }
    }
    const box = new ReportOutbox(ownerId, batch, [], () => {
      if (!disposed) void load();
    });
    void recoverReports(ownerId).then(() => {
      if (!disposed) void load();
    });
    const timer = window.setInterval(() => box.heartbeat(), 60_000);
    const leave = () => {
      void box.leave();
    };
    // A document restored from the back/forward cache needs fresh grade rights
    // and a new editing session. Its old session has already been sent.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', restored);
    window.addEventListener('pagehide', leave);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [exam, version, ownerId, key]);
  return current?.key === key ? current.reports : undefined;
}
