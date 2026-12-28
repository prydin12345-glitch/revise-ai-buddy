import '@/index.css';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExamInProgress from '@/pages/ExamInProgress';
import { WorkspaceContext, WorkspaceStore } from '@/hooks/use-workspace-session';
import SelfMarkExam from '@/pages/SelfMarkExam';
import ExamReview from '@/pages/ExamReview';
import TakePracticeQuiz from '@/pages/TakePracticeQuiz';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <WorkspaceContext.Provider value={{ store: new WorkspaceStore('synthetic'), ownerId: 'synthetic', ready: true }}>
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
          <Route path='/exam/:examId/self-mark' element={<SelfMarkExam />} />
          <Route path='/my-exams' element={<p>My exams</p>} />
          <Route path='/exam/:examId/review' element={<ExamReview />} />
          <Route path='/practice/:setId' element={<TakePracticeQuiz />} />
        </Routes>
      </MemoryRouter>
    </WorkspaceContext.Provider>
  </QueryClientProvider>,
);
