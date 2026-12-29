import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import LandingPage from '@/components/LandingPage';
import { ExamExamples } from '@/components/landing/ExamExamples';
import { EXAM_EXAMPLES } from '@/components/landing/exam-examples';

const motionPreference = vi.hoisted(() => ({ reduced: false }));
vi.mock('framer-motion', async original => ({
  ...(await original<typeof import('framer-motion')>()),
  useReducedMotion: () => motionPreference.reduced,
}));

// The real menu's positioning never settles in jsdom, so its items are shown in place.
vi.mock('@/components/ui/dropdown-menu', () => {
  const Show = ({ children }: any) => <div>{children}</div>;
  return {
    DropdownMenu: Show, DropdownMenuContent: Show, DropdownMenuLabel: Show, DropdownMenuSeparator: () => <hr />,
    DropdownMenuTrigger: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    DropdownMenuItem: ({ children, onSelect }: any) => <div role="menuitem" onClick={onSelect}>{children}</div>,
  };
});

const Where = () => { const { pathname, search } = useLocation(); return <output data-testid="where">{pathname + search}</output>; };
const open = () => render(<MemoryRouter><LandingPage /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => { motionPreference.reduced = false; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('home page', () => {
  it.each([
    ['Create account', '/auth?mode=signup'],
    ['Log in', '/auth?mode=login'],
    ['Create a teacher account', '/auth?mode=signup'],
  ])('opens %s from the account menu', (item, route) => {
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
    expect(where()).toBe(route);
  });

  it.each([
    ['Create a class', '/auth?mode=signup'],
    ['Choose Free', '/auth?mode=signup'],
    ['Choose Pro', '/auth?mode=signup'],
    ['More about pricing', '/pricing'],
    ['Privacy', '/privacy'],
    ['Terms', '/terms'],
  ])('sends %s to %s', (name, route) => {
    open();
    fireEvent.click(screen.getByRole('button', { name }));
    expect(where()).toBe(route);
  });

  it('promises free credits and says the prices can change', () => {
    open();
    expect(screen.getByText(/Every new account starts with free credits/)).toBeInTheDocument();
    expect(screen.getByText('Prices are not final yet.')).toBeInTheDocument();
  });

  it('does not tie Examly to one country or exam board', () => {
    const { container } = open();
    expect(container.textContent + JSON.stringify(EXAM_EXAMPLES)).not.toMatch(/GCSE|A-level|AQA|Edexcel|OCR|\bUK\b/i);
  });
});

describe('exam examples', () => {
  const current = () => screen.getAllByRole('button', { current: true })[0].getAttribute('aria-label');
  const run = (ms: number) => { for (let t = 0; t < ms; t += 100) act(() => { vi.advanceTimersByTime(100); }); };
  const [first, second] = EXAM_EXAMPLES.map(e => `Show the ${e.subject} example`);

  it('moves to the next example by itself', () => {
    vi.useFakeTimers();
    render(<ExamExamples />);
    expect(current()).toBe(first);
    run(6700);
    expect(current()).toBe(second);
  });

  it('stays put while paused, and still lets you choose one', () => {
    vi.useFakeTimers();
    render(<ExamExamples />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    run(20000);
    expect(current()).toBe(first);
    fireEvent.click(screen.getAllByRole('button', { name: second }).pop()!);
    expect(current()).toBe(second);
    run(20000);
    expect(current()).toBe(second);
  });

  it('does not move for people who ask for less motion', () => {
    motionPreference.reduced = true;
    vi.useFakeTimers();
    render(<ExamExamples />);
    run(20000);
    expect(current()).toBe(first);
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  });
});
