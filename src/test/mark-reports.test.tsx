import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { recoverReports, ReportOutbox } from '@/lib/mark-report-outbox';
import { useMarkReportInbox } from '@/components/dashboard/MarkReportInbox';
import { useMarkReports } from '@/hooks/use-mark-reports';

const mock = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mock.rpc } }));
vi.mock('@/hooks/use-toast', () => ({ toast: mock.toast }));
vi.mock('@/hooks/use-workspace-session', () => ({ useWorkspaceSession: () => ({ ownerId: 'recipient' }) }));
const batch = { p_exam: 'paper', p_version: 'v1', p_session: 'session' };
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

it('retries a disconnected save and leave in order under the same account and request ID', async () => {
  mock.rpc.mockRejectedValue(Error('offline'));
  const box = new ReportOutbox('alice', batch);
  await box.change('q', 0, 'Check my calculation');
  await box.leave();
  const first = mock.rpc.mock.calls[0][1];
  expect(JSON.parse(localStorage.getItem(box.key)!).pending.map((p) => p.p_action)).toEqual(['save', 'leave']);
  mock.rpc.mockReset().mockResolvedValue({ data: {} });
  await recoverReports('bob');
  expect(mock.rpc).not.toHaveBeenCalled();
  await recoverReports('alice');
  expect(mock.rpc.mock.calls.map((c) => c[1])).toEqual([first, { ...batch, p_action: 'leave' }]);
  expect(localStorage.getItem(box.key)).toBeNull();
});

it('recovers a browser-closed draft even when pagehide was never observed', async () => {
  const op = { p_action: 'save', p_question: 'q', p_revision: 0, p_request: 'receipt', p_note: 'test' };
  localStorage.setItem('examly:reports:alice:session', JSON.stringify({ batch, pending: [op] }));
  mock.rpc.mockResolvedValue({ data: {} });
  await recoverReports('alice');
  expect(mock.rpc.mock.calls.map((c) => c[1])).toEqual([{ ...batch, ...op }]);
});

it('keeps changes ordered across a late save, pagehide and unmount', async () => {
  let release!: () => void;
  mock.rpc.mockResolvedValueOnce({ data: { q: { revision: 0, note: null, opened: false } } })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ data: { revision: 1 } });
      }),
    )
    .mockResolvedValue({ data: {} });
  const { result, unmount } = renderHook(() => useMarkReports('paper', 'v1'));
  await waitFor(() => expect(result.current).toBeTruthy());
  act(() => {
    result.current!.save('q', 'first');
    result.current!.save('q', 'second');
    window.dispatchEvent(new Event('pagehide'));
  });
  unmount();
  expect(mock.rpc.mock.calls.map((c) => c[1].p_action)).toEqual(['list', 'save']);
  release();
  await waitFor(() =>
    expect(mock.rpc.mock.calls.map((c) => c[1].p_action)).toEqual(['list', 'save', 'save', 'leave'])
  );
  expect(mock.rpc.mock.calls[2][1]).toMatchObject({ p_note: 'second', p_revision: 1 });
});

it('loads only summaries in the recipient bell until one item is explicitly opened', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mock.rpc.mockResolvedValueOnce({ data: [{ id: 'one', opened: false }] })
    .mockResolvedValueOnce({ data: { note: 'secret', number: '1', exam: 'Example' } })
    .mockResolvedValue({ data: [{ id: 'one', opened: true }] });
  const { result, unmount } = renderHook(() => useMarkReportInbox(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.unread).toBe(1));
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith('mark_report_inbox', {});
  expect(result.current.dialog).toBeFalsy();
  act(() => result.current.rows[0].props.onSelect());
  await waitFor(() => expect(result.current.unread).toBe(0));
  expect(mock.rpc.mock.calls[1]).toEqual(['mark_report_inbox', { p_open: 'one' }]);
  expect(result.current.dialog).toBeTruthy();
  unmount();
  client.clear();
});
