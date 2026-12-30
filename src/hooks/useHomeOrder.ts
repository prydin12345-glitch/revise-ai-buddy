import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { SubjectSort } from "@/lib/student-home-model";

type Arrangement = { keys: string[]; sort: SubjectSort };
const key = (id: string) => "examly:home-subject-order:" + id;

export function homeOrder(id: string | null, remote: unknown): Arrangement {
  let value = remote;
  if (id && value == null) {
    try { value = JSON.parse(localStorage.getItem(key(id)) || "null"); } catch { /* optional old cache */ }
  }
  const saved = value as Partial<Arrangement> | null;
  return {
    keys: Array.isArray(saved?.keys) ? saved.keys.filter(item => typeof item === "string") : [],
    sort: (["mine", "az", "recent", "low"] as const).find(sort => sort === saved?.sort) ?? "mine",
  };
}

// Serialize rapid drag/drop writes even when Home is remounted during a save.
const writes = new Map<string, Promise<void>>();
export function saveOrder(id: string, next: Arrangement) {
  const write = (writes.get(id) ?? Promise.resolve()).then(async () => {
    const {error} = await supabase.from("user_preferences")
      .upsert({user_id: id, home_subject_order: next}, {onConflict:"user_id"});
    if (error) throw error;
    try { localStorage.setItem(key(id), JSON.stringify(next)); } catch { /* account copy saved */ }
  }).catch(() => { toast.error("Couldn’t save subject order to your account. Try again."); });
  writes.set(id, write);
  return write.finally(() => { if (writes.get(id) === write) writes.delete(id); });
}

export function useHomeOrder(id: string | null, remote: unknown) {
  const [local, set] = useState<{owner:string|null; value:Arrangement}>();
  const arrange = (value: Arrangement) => {
    set({owner:id, value});
    if (id) void saveOrder(id, value);
  };
  return [local?.owner === id ? local.value : homeOrder(id, remote), arrange] as const;
}
