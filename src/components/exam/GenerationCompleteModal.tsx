import { CheckCircle, Edit2, Play, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

interface GenerationCompleteModalProps {
  draftId: string;
  totalQuestions: number;
  subjectColor: string;
  examName: string;
  onReview?: () => void;
  onBeginExam: () => void;
  onSaveAndPublish: () => void;
  onDismiss?: () => void;
  publishFailed?: boolean;
  publishing?: boolean;
}

export function GenerationCompleteModal({
  totalQuestions,
  subjectColor,
  onReview,
  onBeginExam,
  onSaveAndPublish,
  onDismiss,
  publishFailed,
  publishing,
}: GenerationCompleteModalProps) {
  const timestamp = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in">
      <Card className="max-w-2xl w-full mx-4 p-8 shadow-2xl border-primary/20 animate-scale-in">
        {/* Success Icon & Message */}
        <div className="text-center mb-6">
          <CheckCircle 
            className="h-16 w-16 mx-auto mb-4 animate-scale-in"
            style={{ color: subjectColor }}
          />
          <h2 
            className="text-3xl font-bold mb-2"
            style={{ color: subjectColor }}
          >
            Your exam has been generated successfully!
          </h2>
          <p className="text-muted-foreground">
            {totalQuestions} questions created • Generated on {timestamp}
          </p>
          {publishFailed && (
            <p role="status" className="mt-3 text-sm text-destructive">
              Publishing did not finish. Choose Begin Exam or Save and Publish to retry with the questions already generated.
            </p>
          )}
        </div>

        <Separator className="my-6" />

        {/* Action Buttons */}
        <div className="space-y-3">
          {onReview && (
            <Button
              onClick={onReview}
              size="lg"
              variant="outline"
              className="w-full h-14 text-lg hover:bg-accent transition-all hover-scale"
            >
              <Edit2 className="h-5 w-5 mr-2" />
              Review Questions
            </Button>
          )}
          
          <Button 
            onClick={onBeginExam} 
            disabled={publishing}
            size="lg" 
            className="w-full h-14 text-lg button-glow"
            style={{ backgroundColor: subjectColor }}
          >
            <Play className="h-5 w-5 mr-2" />
            Begin Exam
          </Button>
          
          <Button 
            onClick={onSaveAndPublish} 
            disabled={publishing}
            size="lg" 
            variant="secondary" 
            className="w-full h-14 text-lg hover:bg-secondary/80 transition-all hover-scale"
          >
            <Save className="h-5 w-5 mr-2" />
            Save and Publish
          </Button>
          {publishFailed && onDismiss && (
            <Button onClick={onDismiss} disabled={publishing} variant="ghost" className="w-full">
              Return to exam setup
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
