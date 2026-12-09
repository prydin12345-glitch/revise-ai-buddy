import { clearSubjectGradeGoal } from "@/lib/subject-grade-goals";
import { clearSubjectBuilderAttachments } from "./useBuilderAttachments";
import { clearPendingBuilderJob } from "@/lib/profile-builder-client";
import { refreshDeletedContentCaches } from "@/lib/library-item-cache";
import { useContext } from "react";
import { useMutation, QueryClientContext } from "@tanstack/react-query";
import { useWorkspaceQueryScope } from "./use-workspace-query-client";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export function useContentDeletion() {
  const { client, store } = useWorkspaceQueryScope();
  const appClient = useContext(QueryClientContext) ?? client;
  const mutation = useMutation({
    mutationFn: async ({ kind, id, name }: { kind: "subject" | "profile"; id: string; name: string }) => {
      if (!name) throw new Error("Type the exact name to confirm deletion.");
      await Promise.all([client.cancelQueries(), appClient.cancelQueries()]);
      const { data, error } = await supabase.rpc("delete_subject_or_profile", { p_kind: kind, p_id: id, p_name: name, p_delete_linked: true });
      if (error) throw new Error(error.message);
      if (!data || typeof data !== "object" || Array.isArray(data) || data.deleted !== true) throw new Error("Deletion was not confirmed. Please refresh and try again.");
      return { kind, id };
    },
    onSuccess: async ({ kind, id }) => {
      const removedSubject = kind === "subject" ? client.getQueryData<any[]>(["workspace-subjects"])?.find(row => row.id === id)?.subject_name : null;
      if (kind === "subject") {
        clearSubjectGradeGoal(store.ownerId, id);
        if (removedSubject) {
          clearSubjectBuilderAttachments(store, removedSubject);
          await clearPendingBuilderJob(removedSubject);
        }
      }
      if (kind === "subject") client.setQueryData<any[]>(["workspace-subjects"], rows => rows?.filter(row => row.id !== id));
      client.setQueryData<any>(["workspace-profiles"], previous => previous && ({
        ...previous,
        examProfiles: previous.examProfiles.filter((row: any) => kind === "profile" ? row.id !== id : row.subject_name?.toLowerCase() !== removedSubject?.toLowerCase()),
        masterTopics: kind === "subject" ? previous.masterTopics.filter((row: any) => row.subject_name?.toLowerCase() !== removedSubject?.toLowerCase()) : previous.masterTopics,
      }));
      await refreshDeletedContentCaches(store, appClient);
      // Keep the confirmed subject/profile removals in their summaries; every other
      // active library, score and dashboard query re-reads its surviving source rows.
      const summary = (key: readonly unknown[]) => key[0] === "workspace-subjects" || key[0] === "workspace-profiles";
      await Promise.all([client.invalidateQueries({ predicate: query => summary(query.queryKey), refetchType: "none" }),
        client.invalidateQueries({ predicate: query => !summary(query.queryKey) }),
        appClient !== client ? appClient.invalidateQueries() : Promise.resolve()]);
      toast.success(kind === "subject" ? "Subject and related work deleted" : "Profile and related work deleted");
      const cleanup = await supabase.functions.invoke("cleanup-deleted-content", { body: {} }).catch(() => ({ error: true, data: null }));
      if (cleanup.error || cleanup.data?.pending) toast.warning("Your work is deleted, but some uploaded files still need cleanup.", {
        action: { label: "Retry cleanup", onClick: () => { void supabase.functions.invoke("cleanup-deleted-content", { body: {} }).then(result => {
          if (result.error || result.data?.pending) toast.error("File cleanup is still pending. Try again later.");
          else toast.success("Uploaded files cleaned up");
        }); } }, duration: 10000,
      });
    },
  }, appClient);
  return async (kind: "subject" | "profile", id: string, name: string) => {
    try { await mutation.mutateAsync({ kind, id, name }); return true; }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not delete this item. Please try again."); return false; }
  };
}
