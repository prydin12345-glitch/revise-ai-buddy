import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MyWorkTabBar } from '@/components/shared/MyWorkTabBar';
import { MemoryRouter, useLocation } from 'react-router-dom';

afterEach(cleanup);

describe('Practice library switcher', () => {
  it.each([false, true])('opens both libraries under the shared destination (tutor=%s)', tutor => {
    function Path() { return <output aria-label="path">{useLocation().pathname}</output>; }
    render(<MemoryRouter initialEntries={[tutor ? '/tutor/exams' : '/my-exams']}><MyWorkTabBar tutor={tutor} /><Path /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Practice libraries' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Quizzes' }));
    expect(screen.getByLabelText('path')).toHaveTextContent(tutor ? '/tutor/practice' : '/quizzes');
    expect(within(nav).getByRole('button', { name: 'Quizzes' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(within(nav).getByRole('button', { name: 'Exams' }));
    expect(screen.getByLabelText('path')).toHaveTextContent(tutor ? '/tutor/exams' : '/my-exams');
  });
});
