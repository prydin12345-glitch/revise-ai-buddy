import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useWorkspaceSession } from '@/hooks/use-workspace-session';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';

interface Summary {
  id: string;
  opened: boolean;
}
interface Detail {
  note: string;
  exam: string;
  student: string;
  number: string;
  question: string;
  score: number;
  worth: number;
  feedback: string;
  answer: string;
  scheme: string;
}

// Keep previews separate from ordinary notifications. Mark all read, exporting
// and polling the bell must never disclose the note or lock the student's draft.
export function useMarkReportInbox() {
  const { ownerId } = useWorkspaceSession();
  const [detail, setDetail] = useState<{ owner: string; item: Detail }>();
  const inbox = useQuery({
    queryKey: ['mark-report-inbox', ownerId],
    enabled: !!ownerId,
    refetchInterval: 60_000,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('mark_report_inbox', {});
      if (error) throw error;
      return data as unknown as Summary[];
    },
  });
  const items = inbox.data ?? [];
  const report = detail?.owner === ownerId ? detail?.item : undefined;
  async function open(id: string) {
    if (!ownerId) return;
    const { data, error } = await supabase.rpc('mark_report_inbox', { p_open: id });
    if (error || !data) {
      toast({
        title: 'Report unavailable',
        description: 'The student may have withdrawn it, or the grade may have changed.',
      });
    } else setDetail({ owner: ownerId, item: data as unknown as Detail });
    void inbox.refetch();
  }
  return {
    count: items.length,
    unread: items.filter((item) => !item.opened).length,
    rows: items.map((item, i) => (
      <DropdownMenuItem key={item.id} onSelect={() => void open(item.id)}>
        {item.opened ? 'Mark report' : 'New mark report'} · {i + 1}
      </DropdownMenuItem>
    )),
    dialog: report && (
      <Dialog
        open
        onOpenChange={(value) => {
          if (!value) setDetail(undefined);
        }}
      >
        <DialogContent className='max-h-[85dvh] overflow-y-auto break-words'>
          <DialogHeader>
            <DialogTitle>{report.exam} · Question {report.number}</DialogTitle>
            <DialogDescription>
              {report.score} of {report.worth} marks · Student {report.student}
            </DialogDescription>
          </DialogHeader>
          {[
            ['Student note', report.note || 'No note provided'],
            ['Question', report.question],
            ['Answer', report.answer],
            ['Mark scheme', report.scheme],
            ['Feedback', report.feedback],
          ].map(([name, text]) =>
            text && (
              <div key={name}>
                <strong>{name}</strong>
                <p className='whitespace-pre-wrap'>{text}</p>
              </div>
            )
          )}
        </DialogContent>
      </Dialog>
    ),
  };
}
