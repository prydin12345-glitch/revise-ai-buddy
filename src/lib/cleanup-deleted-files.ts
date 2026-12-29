import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// A storage failure should offer a retry without repeating the confirmed deletion.
export async function cleanupDeletedFiles() {
  const cleanup = await supabase.functions.invoke("cleanup-deleted-content", { body: {} }).catch(() => ({ error: true, data: null }));
  if (cleanup.error || cleanup.data?.pending) toast.warning("Your work is deleted, but some uploaded files still need cleanup.", {
    action: { label: "Retry cleanup", onClick: () => { void supabase.functions.invoke("cleanup-deleted-content", { body: {} }).then(result => {
      if (result.error || result.data?.pending) toast.error("File cleanup is still pending. Try again later.");
      else toast.success("Uploaded files cleaned up");
    }); } }, duration: 10000,
  });
}
