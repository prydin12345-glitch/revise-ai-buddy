import {
  PUBLIC_DOMAIN_WORKS,
  COPYRIGHTED_WORKS,
  getWorkCopyrightStatus,
  getMaxExcerptWords,
} from '@/data/publicDomainWorks';

export const detectLiteraryText = (
  subjectName: string,
  topics: string[]
): string | null => {
  const allText = [subjectName, ...topics].join(' ').toLowerCase();

  const allWorks = [
    ...PUBLIC_DOMAIN_WORKS.map(w => ({ title: w.title, author: w.author })),
    ...COPYRIGHTED_WORKS.map(w => ({ title: w.title, author: w.author })),
  ];

  for (const work of allWorks) {
    if (
      allText.includes(work.title.toLowerCase()) ||
      allText.includes(work.author.toLowerCase().split(' ').pop()!)
    ) {
      return work.title;
    }
  }

  const literaryKeywords = [
    'novel', 'play', 'poem', 'poetry', 'prose',
    'chapter', 'act', 'scene', 'author', 'extract', 'passage',
  ];
  if (literaryKeywords.some(k => allText.includes(k))) {
    return 'unknown_literary_work';
  }

  return null;
};

export { buildLiteraryTextInstructions, buildExtractSafetyInstruction } from "../../supabase/functions/_shared/copyright-rules";
export { getWorkCopyrightStatus, getMaxExcerptWords };
