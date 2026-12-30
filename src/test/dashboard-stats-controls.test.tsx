import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudyDateControls } from '@/components/dashboard/stats/StudyDateControls';
import { initialStudyPeriod, type StudyPeriod } from '@/lib/dashboard-stats';

const device = vi.hoisted(() => ({ mobile: true }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => device.mobile }));
const now = new Date(2026, 9, 14, 12);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now); device.mobile = true;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
function mountDates(initial = initialStudyPeriod(now)) {
  const change = vi.fn();
  function Example() {
    const [period, setPeriod] = useState<StudyPeriod>(initial);
    return <StudyDateControls period={period} onChange={next => { change(next); setPeriod(next); }} />;
  }
  render(<Example />);
  return change;
}
const day = (label: string) => screen.getByRole('gridcell', { name: label });
function chooseCalendarMonth(month: string, previousYears = 0) {
  fireEvent.click(screen.getByRole('button', { name: 'Choose calendar month and year' }));
  for (let i = 0; i < previousYears; i++) fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
  fireEvent.click(screen.getByRole('button', { name: month }));
}

describe('study date pickers', () => {
  it('browses years in the twelve-month picker without applying until a month is chosen', () => {
    const change = mountDates({ ...initialStudyPeriod(now), mode: 'month' });
    fireEvent.click(screen.getByRole('button', { name: 'Choose study month' }));
    expect(within(screen.getByRole('group', { name: 'Months in 2026' })).getAllByRole('button')).toHaveLength(12);
    expect(screen.getByRole('button', { name: 'October 2026' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'November 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'December 2025' }));
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'month', anchor: '2025-12-01' }));
    expect(screen.queryByRole('group', { name: 'Months in 2025' })).not.toBeInTheDocument();
    expect(screen.getByText('December 2025')).toBeVisible();
  });
  it('uses a start/end selection and saves a chronological range even when tapped backwards', () => {
    const change = mountDates();
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    fireEvent.click(day('Wednesday 14 October 2026'));
    expect(day('Wednesday 14 October 2026')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(day('Monday 12 October 2026'));
    expect(day('Tuesday 13 October 2026')).toHaveAttribute('aria-selected', 'true');
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'custom', from: '2026-10-12', to: '2026-10-14' }));
    expect(screen.getByRole('button', { name: /Select date/ })).toBeVisible();
    expect(screen.queryByLabelText('Study range start')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Study range end')).not.toBeInTheDocument();
  });
  it('cancels a partial range without changing the period, then reopens the saved dates', () => {
    const initial: StudyPeriod = { ...initialStudyPeriod(now), mode: 'custom', from: '2026-09-01', to: '2026-09-04' };
    const change = mountDates(initial);
    fireEvent.click(screen.getByRole('button', { name: /Select date/ }));
    fireEvent.click(day('Wednesday 2 September 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText('1 Sep 2026 – 4 Sep 2026')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Select date/ }));
    expect(day('Tuesday 1 September 2026')).toHaveAttribute('aria-selected', 'true');
    expect(day('Friday 4 September 2026')).toHaveAttribute('aria-selected', 'true');
  });
  it('supports single-day ranges, keeps today selectable and disables future dates', () => {
    const change = mountDates();
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    expect(day('Thursday 15 October 2026')).toBeDisabled();
    expect(day('Wednesday 14 October 2026')).toHaveAttribute('aria-current', 'date');
    expect(screen.getByRole('button', { name: 'Next calendar month' })).toBeDisabled();
    fireEvent.click(day('Wednesday 14 October 2026'));
    fireEvent.click(day('Wednesday 14 October 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ from: '2026-10-14', to: '2026-10-14' }));
  });
  it('closes on Escape without applying and returns keyboard focus to the opening control', async () => {
    const change = mountDates();
    const trigger = screen.getByRole('button', { name: 'Custom range' });
    fireEvent.click(trigger);
    fireEvent.click(day('Monday 12 October 2026'));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Select date' }), { key: 'Escape' });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(change).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('retains a start date when navigating across years and only commits on Save', () => {
    const change = mountDates();
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    chooseCalendarMonth('December 2025', 1);
    fireEvent.click(day('Wednesday 31 December 2025'));
    fireEvent.click(screen.getByRole('button', { name: 'Next calendar month' }));
    fireEvent.click(day('Friday 2 January 2026'));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ from: '2025-12-31', to: '2026-01-02' }));
  });
  it('blocks ranges exceeding 366 days, without losing the current chart period', () => {
    const change = mountDates();
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    chooseCalendarMonth('September 2025', 1);
    fireEvent.click(day('Monday 1 September 2025'));
    fireEvent.click(screen.getByRole('button', { name: 'Choose calendar month and year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
    fireEvent.click(screen.getByRole('button', { name: 'October 2026' }));
    fireEvent.click(day('Wednesday 14 October 2026'));
    expect(screen.getByRole('alert')).toHaveTextContent('up to 366 days');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(change).not.toHaveBeenCalled();
  });
  it('keeps the keyboard calendar navigation and normal selection behaviour', () => {
    mountDates();
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    const start = day('Monday 12 October 2026');
    act(() => start.focus());
    fireEvent.keyDown(start, { key: 'ArrowRight' });
    expect(day('Tuesday 13 October 2026')).toHaveFocus();
    fireEvent.click(day('Tuesday 13 October 2026'));
    expect(screen.getByText('13 Oct 2026 – choose end date')).toBeVisible();
  });
});
