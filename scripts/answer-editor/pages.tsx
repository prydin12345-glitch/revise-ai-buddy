import '@/index.css';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExamInProgress from '@/pages/ExamInProgress';
import ExamReview from '@/pages/ExamReview';
import TakePracticeQuiz from '@/pages/TakePracticeQuiz';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter
      initialEntries={[
        location.hash === '#practice'
          ? '/practice/set'
          : location.hash === '#review'
          ? '/exam/test/review'
          : '/exam/test',
      ]}
    >
      <Routes>
        <Route path='/exam/:examId' element={<ExamInProgress />} />
        <Route path='/exam/:examId/review' element={<ExamReview />} />
        <Route path='/practice/:setId' element={<TakePracticeQuiz />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
