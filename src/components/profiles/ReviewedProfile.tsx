import { useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CreditQuote } from "@/components/CreditQuote";
import { supabase } from "@/integrations/supabase/client";
import { papersFor } from "../../../supabase/functions/_shared/launch-assessments";
import type { BuilderProposal } from "../../../supabase/functions/_shared/profile-builder-service";
import { launchBoards, launchLevels } from "@/lib/launch-options";
import { toast } from "sonner";

export function ReviewedProfile({ subjectName, examBoard, subjectLevel, onOpenChange }: {
  subjectName: string;
  examBoard?: string | null;
  subjectLevel?: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const papers = papersFor(subjectName);
  const board = launchBoards(subjectName).find((b) => b.id === examBoard)?.name;
  const level = launchLevels.find((l) => l.id === subjectLevel)?.label;
  const [id, select] = useState(() =>
    (board || level) &&
      papers.filter((p) =>
          (!board || p.identity.organisation.startsWith(board)) && (!level || p.identity.qualification === level)
        ).length === 1
      ? papers.find((p) =>
        (!board || p.identity.organisation.startsWith(board)) && (!level || p.identity.qualification === level)
      )!.id
      : ""
  );
  const paper = papers.find((p) => p.id === id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, rename] = useState("");
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [proposal, setProposal] = useState<BuilderProposal>();
  async function submit() {
    if (!paper || busy) return;
    setBusy(true);
    setError("");
    try {
      const body = proposal
        ? {
          action: "save",
          proposalId: request,
          template: proposal.template,
          subjectName,
          profileName: name.trim(),
        }
        : {
          action: "propose",
          requestId: request,
          mode: "full_mock",
          identity: paper.identity,
          [paper.kind === "preset" ? "presetId" : "sourceId"]: id,
        };
      const { data, error } = await supabase.functions.invoke("profile-builder", { body });
      if (error || data?.error) throw Error();
      if (proposal) {
        window.dispatchEvent(new Event("examly-profiles-updated"));
        toast.success("Profile saved");
        onOpenChange(false);
      } else if (data?.proposal?.template) {
        setProposal(data.proposal);
        rename(
          [
            paper.identity.organisation,
            paper.identity.qualification,
            paper.identity.component,
            paper.identity.tier === "not_tiered" ? "" : paper.identity.tier,
          ].join(" ").trim(),
        );
      } else throw Error();
    } catch {
      setError(
        proposal
          ? "Could not save this profile. Check the name and try again."
          : "Could not verify this paper. Choose another paper or retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  const t = proposal?.template;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{subjectName} exam profile</DialogTitle>
          <DialogDescription>
            Independent practice for selected UK papers. Check the level, board and tier before saving.
          </DialogDescription>
        </DialogHeader>
        {papers.length
          ? (
            <>
              <label>
                Assessment<select
                  className="block w-full rounded-md border bg-background p-2"
                  disabled={busy}
                  value={id}
                  onChange={(e) => {
                    select(e.target.value);
                    setProposal(undefined);
                    setRequest(crypto.randomUUID());
                    setError("");
                  }}
                >
                  <option value="">Choose a paper</option>
                  {papers.map(({ identity: i, id }) => (
                    <option key={id} value={id}>
                      {i.qualification} · {i.organisation} · {i.component} {i.tier === "not_tiered" ? "" : i.tier}
                    </option>
                  ))}
                </select>
              </label>
              {paper && (
                <p className="text-sm">
                  {paper.kind === "preset"
                    ? "Examly reviewed layout"
                    : "AI layout based on reviewed assessment facts"} · {paper.identity.specificationVersion}
                </p>
              )}
              {paper?.kind === "facts" && !t && <CreditQuote action="profile_creation" busy={busy} />}
              {t && (
                <>
                  <p>
                    {t.marks} marks · {t.durationMinutes} minutes · Calculator {t.calculator.replace(/_/g, " ")}
                  </p>
                  <p className="text-sm">{t.topics.join(" · ")}</p>
                  {proposal?.evidence?.documents.map((d) =>
                    d.url?.startsWith("https://") && (
                      <a className="underline" key={d.id} href={d.url} target="_blank" rel="noreferrer">
                        Source · {d.version}
                      </a>
                    )
                  )}
                  <label>
                    Profile name<input
                      className="block w-full rounded-md border bg-background p-2"
                      value={name}
                      maxLength={120}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                </>
              )}
              {error && <p role="alert">{error}</p>}
              <Button disabled={!paper || busy || (!!t && !name.trim())} onClick={submit}>
                {busy ? "Please wait…" : t ? "Save profile" : "Review profile"}
              </Button>
            </>
          )
          : (
            <p>
              No reviewed mock is available for this subject yet.{" "}
              <Link className="underline" to="/create-practice-questions">Choose a topic quiz</Link>
            </p>
          )}
      </DialogContent>
    </Dialog>
  );
}
