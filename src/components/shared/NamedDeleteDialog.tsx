import { useEffect, useRef, useState } from "react";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NamedDeleteDialog({ open, onOpenChange, name, kind, onConfirm, onDeleted }: {
  open: boolean; onOpenChange: (open: boolean) => void; name: string; kind: "subject" | "profile";
  onConfirm: (name: string) => Promise<boolean>; onDeleted?: () => void;
}) {
  const deleted = useRef(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (open) { setConfirmation(""); setError(""); } }, [open, name]);
  const label = kind === "subject" ? "subject" : "exam profile";
  return <AlertDialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}>
    <AlertDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-lg" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onCloseAutoFocus={event => {
      if (deleted.current) { event.preventDefault(); deleted.current = false; onDeleted?.(); }
    }}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete {label} “{name}”?</AlertDialogTitle>
        <AlertDialogDescription>
          {kind === "subject" ? "This permanently deletes this subject, all its exam profiles, and all your exams and practice quizzes for it." : "This permanently deletes this exam profile and all your exams and practice quizzes made from it."}
          {" "}Their answers, results, linked revision work and statistics will also be removed. This cannot be undone. Other users’ subjects and owned work will not be deleted.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-2">
        <Label htmlFor={`confirm-delete-${kind}`}>Type the exact {label} name to confirm</Label>
        <p className="break-words text-sm font-medium">{name}</p>
        <Input id={`confirm-delete-${kind}`} autoComplete="off" value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <Button type="button" variant="destructive" disabled={busy || !name || confirmation !== name} onClick={async () => {
          setBusy(true); setError("");
          try {
            if (await onConfirm(confirmation)) { deleted.current = true; onOpenChange(false); }
            else setError("Deletion did not finish. Your confirmation is kept; please try again.");
          } catch { setError("Could not delete this item. Please try again."); }
          finally { setBusy(false); }
        }}>{busy ? "Deleting…" : `Delete ${label}`}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
