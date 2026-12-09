import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NamedDeleteDialog } from '@/components/shared/NamedDeleteDialog';
afterEach(cleanup);
it.each(['subject','profile'] as const)('requires the exact %s name and prevents accidental deletion', kind => {
  const confirm = vi.fn();
  render(<NamedDeleteDialog open onOpenChange={vi.fn()} name="Physics" kind={kind} onConfirm={confirm} />);
  const button = screen.getByRole('button', {name:kind==='subject'?'Delete subject':'Delete exam profile'});
  expect(button).toBeDisabled();
  const input = screen.getByLabelText(`Type the exact ${kind==='subject'?'subject':'exam profile'} name to confirm`);
  fireEvent.change(input,{target:{value:'physics'}}); expect(button).toBeDisabled();
  fireEvent.change(input,{target:{value:'Physics '}}); expect(button).toBeDisabled();
  fireEvent.change(input,{target:{value:'Physics'}}); expect(button).toBeEnabled(); expect(confirm).not.toHaveBeenCalled();
});
it('keeps the name and popup after a failed deletion, allowing a deliberate retry', async () => {
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true); const change = vi.fn();
  render(<NamedDeleteDialog open onOpenChange={change} name="Paper 2" kind="profile" onConfirm={confirm} />);
  const input = screen.getByLabelText('Type the exact exam profile name to confirm');
  fireEvent.change(input,{target:{value:'Paper 2'}}); fireEvent.click(screen.getByRole('button',{name:'Delete exam profile'}));
  await screen.findByRole('alert'); expect(input).toHaveValue('Paper 2'); expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Delete exam profile'}));
  await waitFor(()=>expect(change).toHaveBeenCalledWith(false)); expect(confirm).toHaveBeenNthCalledWith(2,'Paper 2');
});
it('Cancel does not start deletion', () => { const confirm=vi.fn(); render(<NamedDeleteDialog open onOpenChange={vi.fn()} name="Paper 2" kind="profile" onConfirm={confirm} />); fireEvent.click(screen.getByRole('button',{name:'Cancel'})); expect(confirm).not.toHaveBeenCalled(); });
