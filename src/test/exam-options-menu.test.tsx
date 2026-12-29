import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QuestionOptionsMenu } from '@/components/quiz/QuestionOptionsMenu';

// Which items appear is the point here. Radix menu positioning never settles in
// jsdom, so draw the items without the floating layer.
vi.mock('@/components/ui/dropdown-menu', () => {
  const Box = ({ children }: any) => <div>{children}</div>;
  return {
    DropdownMenu: Box, DropdownMenuTrigger: Box, DropdownMenuContent: Box, DropdownMenuLabel: Box, DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({ children, className, onClick }: any) => <button role="menuitem" className={className} onClick={onClick}>{children}</button>,
  };
});

const items = (extra: object) => {
  const view = render(<QuestionOptionsMenu mode="exam" hideNavigation={false} onToggleNavigation={vi.fn()} isFlagged={false}
    onToggleFlag={vi.fn()} onQuitAndSave={vi.fn()} onSubmitAll={vi.fn()} {...extra} />);
  const found = screen.getAllByRole('menuitem').map(i => [i.textContent, i.className.includes('sm:hidden') ? 'phones only' : 'always']);
  view.unmount();
  return found;
};

it('drops Quit, and keeps Submit for phones only, when the exam top bar has both', () => {
  expect(items({ exitInTopBar: true })).toEqual([['Hide Navigation', 'always'], ['Flag Question', 'always'], ['Submit Exam', 'phones only']]);
});

it('leaves the practice quiz menu as it was', () => {
  expect(items({ mode: 'practice' })).toEqual([['Hide Navigation', 'always'], ['Flag Question', 'always'], ['Quit & Save', 'always'], ['Submit All', 'always']]);
});
