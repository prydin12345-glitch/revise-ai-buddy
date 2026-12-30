import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StudyHoursPanel } from '@/components/dashboard/stats/StudyHoursPanel';
import { StreakPanel } from '@/components/dashboard/stats/StreakPanel';
import { initialStudyPeriod, type StreakData, type StudyPeriod } from '@/lib/dashboard-stats';

const device = vi.hoisted(() => ({ mobile: true }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => device.mobile }));
const now = new Date(2026, 9, 14, 12);
const streak: StreakData = {
  currentStreak: 3, longestStreak: 12, lastActiveDate: '2026-10-14T10:00:00',
  activity: [12, 13, 14].map(day => ({ date: `2026-10-${day}`, exams: 1, quizzes: day === 14 ? 1 : 0, revision: 0 })),
  todayActivity: ['1 exam submitted', '1 quiz completed'],
};
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now); device.mobile = true; Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

function StudyExample({ loading = false } = {}) {
  const [period, setPeriod] = useState<StudyPeriod>(initialStudyPeriod(now));
  return <StudyHoursPanel period={period} onChange={setPeriod} loading={loading} sessions={[
    { id: 'old', date: '2026-09-02', duration: 60, source: 'exam' },
    { id: 'a', date: '2026-10-12', duration: 12, source: 'exam' },
    { id: 'b', date: '2026-10-12', duration: 6, source: 'practice' },
    { id: 'c', date: '2026-10-14', duration: 20, source: 'revision' },
  ]} />;
}

describe('consolidated study chart', () => {
  it('stacks the sources in one chart and keeps a matching four-colour total key', () => {
    render(<StudyExample />);
    expect(screen.getByText('38m')).toBeVisible();
    expect(screen.queryByText('Daily Breakdown')).not.toBeInTheDocument();
    const categories = screen.getByLabelText('Study time by category');
    expect(within(categories).getByText('Exams')).toBeVisible();
    expect(within(categories).getByText('12m')).toBeVisible();
    expect(within(categories).getByText('6m')).toBeVisible();
    expect(within(categories).getByText('20m')).toBeVisible();
    expect(within(categories).getByText('0h 0m')).toBeVisible();
  });
  it('has no redundant daily breakdown and shows one selectable bar per day with honest zero values', () => {
    render(<StudyExample />);
    const chart = screen.getByTestId('study-time-plot');
    expect(within(chart).getAllByRole('button')).toHaveLength(7);
    const monday = within(chart).getByRole('button', { name: /Monday 12 October.*18m/ });
    expect(monday.querySelectorAll('[data-source]')).toHaveLength(2);
    fireEvent.click(monday);
    expect(screen.getByText(/Monday 12 October 2026 · 18m/)).toBeVisible();
    expect(screen.queryByText('Daily Breakdown')).not.toBeInTheDocument();
    expect(screen.getByText(/Feedback review time isn’t tracked yet/)).toBeVisible();
  });
  it('moves to historical months and selects a month directly without enabling future navigation', () => {
    render(<StudyExample />);
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('September 2026')).toBeVisible();
    expect(screen.getAllByText('1h 0m')[0]).toBeVisible();
    expect(within(screen.getByTestId('study-time-plot')).getAllByRole('button')).toHaveLength(30);
    fireEvent.click(screen.getByRole('button', { name: 'Choose study month' }));
    fireEvent.click(screen.getByRole('button', { name: 'August 2026' }));
    expect(screen.getByText('August 2026')).toBeVisible();
    expect(screen.getByText('No study time recorded for these dates.')).toBeVisible();
  });
  it('applies both selected range endpoints only after saving', () => {
    render(<StudyExample />);
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    fireEvent.click(screen.getByRole('gridcell', { name: 'Monday 12 October 2026' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('gridcell', { name: 'Wednesday 14 October 2026' }));
    expect(within(screen.getByTestId('study-time-plot')).getAllByRole('button', { hidden: true })).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('38m')).toBeVisible();
    expect(within(screen.getByTestId('study-time-plot')).getAllByRole('button')).toHaveLength(3);
  });
  it('keeps range controls during loading but does not display false zeros', () => {
    render(<StudyExample loading />);
    expect(screen.getByRole('button', { name: 'Month' })).toBeEnabled();
    expect(screen.queryByText('0h 0m')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Loading study time')).toBeVisible();
  });
});

function StreakExample({ loading = false, activity = streak }: { loading?: boolean; activity?: StreakData } = {}) {
  const [month, setMonth] = useState('2026-10-01');
  return <StreakPanel data={activity} month={month} onMonthChange={setMonth} loading={loading} />;
}

describe('calendar, weekly momentum and history', () => {
  it('keeps the calendar, weekly progress and icon-free History without summary or activity blocks', () => {
    render(<StreakExample />);
    const calendar = screen.getByRole('table');
    expect(within(calendar).getAllByRole('columnheader')).toHaveLength(7);
    expect(within(calendar).getAllByRole('button')).toHaveLength(31);
    const today = within(calendar).getByRole('button', { name: /Wednesday 14 October 2026/ });
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(within(calendar).getByRole('button', { name: /Thursday 15 October/ })).toBeDisabled();
    expect(screen.queryByRole('progressbar', { name: 'Daily goal: complete one activity' })).not.toBeInTheDocument();
    expect(screen.queryByText('Current streak')).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Active days this week' })).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByRole('heading', { name: 'History' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Today’s Activity' })).not.toBeInTheDocument();
    expect(screen.getByText('Best streak').querySelector('svg')).toBeNull();
    expect(screen.getByText('Next milestone').querySelector('svg')).toBeNull();
    expect(screen.getByText('12 days')).toBeVisible();
    expect(screen.getByText('7 days')).toBeVisible();
    expect(screen.queryByText(/XP/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next streak month' })).toBeDisabled();
  });
  it('shows real date details, keeps this week when browsing history and returns to the current month', () => {
    render(<StreakExample />);
    fireEvent.click(screen.getByRole('button', { name: /Tuesday 13 October 2026/ }));
    expect(screen.getByText('13 Oct · 1 exam submitted')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Previous streak month' }));
    expect(screen.getByRole('heading', { name: 'September 2026' })).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Active days this week' })).toHaveAttribute('aria-valuenow', '3');
    fireEvent.click(screen.getByRole('button', { name: 'Back to this month' }));
    expect(screen.getByRole('heading', { name: 'October 2026' })).toBeVisible();
  });
  it('keeps the calendar and weekly empty state without reintroducing a daily goal', () => {
    render(<StreakExample activity={{ currentStreak: 0, longestStreak: 0, activity: [], todayActivity: [] }} />);
    expect(screen.getByText('0 of 7 active days')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Active days this week' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.queryByText('Daily goal')).not.toBeInTheDocument();
    expect(screen.queryByText('One activity')).not.toBeInTheDocument();
  });
  it('does not label an unfetched month inactive or expose stale progress during loading', () => {
    render(<StreakExample loading />);
    expect(screen.getByRole('progressbar', { name: 'Active days this week' })).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByRole('button', { name: /Wednesday 14 October 2026: loading/ })).toBeDisabled();
    expect(screen.queryByText('Done for today')).not.toBeInTheDocument();
  });
});
