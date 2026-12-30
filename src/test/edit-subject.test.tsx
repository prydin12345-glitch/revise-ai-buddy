import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditSubjectModal } from '@/lib/EditSubjectModal';
import { wheelHex } from '@/lib/setup-colours';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ update: (values: unknown) => { update(values); return { eq: async () => ({ error: null }) }; } }) } }));
vi.mock('@/hooks/useUserPreferences', () => ({ useUserPreferences: () => ({ preferences: {} }) }));
vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ theme: 'dark' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const colour = (hue: number) => wheelHex({ hue, strength: 0.85 });
const open = (others = [{ name: 'Mathematics', colour: colour(148) }], own = colour(215)) =>
  render(<EditSubjectModal open onOpenChange={vi.fn()} onSaved={vi.fn()} others={others} subject={{ id: 's1', subject_name: 'Biology', subject_color: own }} />);
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('Edit subject', () => {
  beforeEach(() => update.mockClear());

  it('does not save a new colour that another subject already uses', () => {
    open();
    fireEvent.change(screen.getByLabelText('Colour'), { target: { value: '148' } });
    expect(screen.getByText(/Mathematics already uses a colour like this/)).toBeInTheDocument();
    save();
    expect(update).not.toHaveBeenCalled();
  });

  it('saves the board, colour and picture, and nothing else', async () => {
    open();
    fireEvent.change(screen.getByLabelText('Colour'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    save();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(Object.keys(update.mock.calls[0][0])).toEqual(['exam_board', 'subject_color', 'subject_icon']);
    expect(update.mock.calls[0][0]).toMatchObject({ subject_color: wheelHex({ hue: 300, strength: 0.85 }), exam_board: null });
  });

  it('still lets other details be saved when the clash was there before', async () => {
    open([{ name: 'Mathematics', colour: colour(215) }]);
    save();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  });

  it('can hide the other subjects on the wheel', () => {
    open();
    const eye = screen.getByRole('button', { name: 'Other subjects' });
    expect(screen.getByText('M')).toBeInTheDocument();
    fireEvent.click(eye);
    expect(eye).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('M')).not.toBeInTheDocument();
  });
});
