import { useState } from "react";
import { Trash2 } from "lucide-react";
import { NamedDeleteDialog } from "@/components/shared/NamedDeleteDialog";
import { useContentDeletion } from "@/hooks/useContentDeletion";

export function DeleteProfileButton({ profile }: { profile: { id: string; profile_name: string } }) {
  const [open, setOpen] = useState(false);
  const deleteContent = useContentDeletion();
  return <>
    <button type="button" aria-label={`Delete profile ${profile.profile_name}`} title={`Delete profile ${profile.profile_name}`} onClick={() => setOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
      <Trash2 className="h-4 w-4" aria-hidden="true" />
    </button>
    <NamedDeleteDialog open={open} onOpenChange={setOpen} kind="profile" name={profile.profile_name} onConfirm={name => deleteContent("profile", profile.id, name)} />
  </>;
}
