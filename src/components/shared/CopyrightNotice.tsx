
import { detectLiteraryText } from '@/utils/literaryTextRules';

interface CopyrightNoticeProps {
  subjectName: string;
  topics: string[];
}

export const CopyrightNotice = ({ subjectName, topics }: CopyrightNoticeProps) => {
  const detectedText = detectLiteraryText(subjectName, topics);
  if (!detectedText || detectedText === 'unknown_literary_work') return null;

  return <p className="text-sm text-muted-foreground">Use your own copy of {detectedText} for literary analysis.</p>;
};
export const LiteraryDisclaimer = () => <p className="text-xs text-muted-foreground">Use your own edition for references to studied works. Report suspected copying to hello@examly.app with the paper and question number.</p>;
