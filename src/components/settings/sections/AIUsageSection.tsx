import { CreditHistory } from "@/components/CreditQuote";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useUserPreferences } from "@/hooks/useUserPreferences";
import { Loader2 } from "lucide-react";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { SettingRow } from "@/components/settings/SettingRow";
import { cn } from "@/lib/utils";

export const AIUsageSection = () => {
  const { preferences, loading: prefsLoading, updatePreference } = useUserPreferences();
  if (prefsLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <CreditHistory />
      <SettingsCard
        title="Feedback detail"
        description="Choose how detailed AI responses should be."
      >
        <SettingRow
          label="Detail level"
          description="Applies to AI-generated feedback, marking notes and rationales."
          fullWidth
        >
          <RadioGroup
            value={preferences?.ai_feedback_detail}
            onValueChange={(value: "concise" | "detailed") =>
              updatePreference({ ai_feedback_detail: value })
            }
            className="w-full space-y-2"
          >
            {[
              { value: "concise", label: "Concise", hint: "Quick, to-the-point feedback." },
              { value: "detailed", label: "Detailed", hint: "Comprehensive explanations and guidance." },
            ].map((opt) => {
              const selected = preferences?.ai_feedback_detail === opt.value;
              return (
                <label
                  key={opt.value}
                  htmlFor={`fb-${opt.value}`}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer transition-colors min-h-[56px]",
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border/60 hover:bg-muted/40",
                  )}
                >
                  <RadioGroupItem value={opt.value} id={`fb-${opt.value}`} className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{opt.label}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{opt.hint}</p>
                  </div>
                </label>
              );
            })}
          </RadioGroup>
        </SettingRow>
      </SettingsCard>
    </div>
  );
};
