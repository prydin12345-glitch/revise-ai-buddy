import { useContentDeletion } from "./useContentDeletion";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceQueryScope } from "./use-workspace-query-client";
import { subjectsQuery } from "@/lib/workspace-summary-queries";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { SetStateAction } from "react";

interface UserSubject {
  id: string;
  subject_name: string;
  subject_color: string;
  subject_id?: string | null;
  exam_board?: string | null;
  educational_tier?: string | null;
  previous_names?: string[];
}

export const useUserSubjects = () => {
  const { store, client } = useWorkspaceQueryScope();
  const deleteContent = useContentDeletion();
  const query = useQuery(subjectsQuery(store), client);
  const subjects: UserSubject[] = query.data || [];
  const isLoading = query.isPending;
  const fetchSubjects = () => query.refetch({ cancelRefetch: false });
  const setSubjects = async (next: SetStateAction<UserSubject[]>) => {
    await client.cancelQueries({ queryKey: ["workspace-subjects"] });
    client.setQueryData<UserSubject[]>(["workspace-subjects"], previous => typeof next === "function" ? next(previous || []) : next);
  };

  const getSubjectColor = (subjectName: string): string => {
    const subject = subjects.find(
      (s) => s.subject_name.toLowerCase() === subjectName.toLowerCase()
    );
    return subject?.subject_color || "#3B82F6";
  };

  const getSubjectExamBoard = (subjectName: string): string | null => {
    const subject = subjects.find(
      (s) => s.subject_name.toLowerCase() === subjectName.toLowerCase()
    );
    return subject?.exam_board || null;
  };

  const getAffectedEntityCounts = async (subjectName: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return { exams: 0, goals: 0, tasks: 0 };

      const [examsResult, goalsResult, tasksResult] = await Promise.all([
        supabase
          .from("exams")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .ilike("subject_id", subjectName),
        
        supabase
          .from("revision_goals")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .ilike("subject", subjectName),
        
        supabase
          .from("revision_tasks")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .ilike("subject", subjectName)
      ]);

      return {
        exams: examsResult.count || 0,
        goals: goalsResult.count || 0,
        tasks: tasksResult.count || 0
      };
    } catch (error) {
      console.error("Error fetching affected entity counts:", error);
      return { exams: 0, goals: 0, tasks: 0 };
    }
  };

  const saveOrUpdateSubject = async (subjectName: string, color: string, examBoard?: string | null) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // Look up the subject_id from the subjects table
    const { data: subjectData } = await supabase
      .from("subjects")
      .select("id")
      .ilike("name", subjectName)
      .maybeSingle();

    // Check if subject already exists in user_subjects
    const existingSubject = subjects.find(
      (s) => s.subject_name.toLowerCase() === subjectName.toLowerCase()
    );

    if (existingSubject) {
      // Update existing subject color in user_subjects
      const updatePayload: { subject_color: string; updated_at: string; subject_id: string | null; exam_board?: string | null } = {
        subject_color: color, 
        updated_at: new Date().toISOString(),
        subject_id: subjectData?.id || existingSubject.subject_id || null,
      };
      if (examBoard !== undefined) {
        updatePayload.exam_board = examBoard;
      }

      const { error } = await supabase
        .from("user_subjects")
        .update(updatePayload)
        .eq("id", existingSubject.id);

      if (error) throw error;

      // Cascade update to revision_goals
      const { error: goalsError } = await supabase
        .from("revision_goals")
        .update({ subject_color: color })
        .eq("user_id", user.id)
        .ilike("subject", subjectName);

      if (goalsError) console.error("Error updating goals:", goalsError);

      // Cascade update to revision_tasks
      const { error: tasksError } = await supabase
        .from("revision_tasks")
        .update({ subject_color: color })
        .eq("user_id", user.id)
        .ilike("subject", subjectName);

      if (tasksError) console.error("Error updating tasks:", tasksError);

      // Cascade update to weekly_subject_stats
      const { error: statsError } = await supabase
        .from("weekly_subject_stats")
        .update({ subject_color: color })
        .eq("user_id", user.id)
        .ilike("subject", subjectName);

      if (statsError) console.error("Error updating weekly stats:", statsError);
      
      await setSubjects(previous => previous.map(s =>
        s.id === existingSubject.id
          ? { ...s, subject_color: color, ...(examBoard !== undefined ? { exam_board: examBoard } : {}) }
          : s
      ));
    } else {
      // Insert new subject with proper subject_id reference
      const isCustomSubject = !subjectData?.id;
      
      const { data, error } = await supabase
        .from("user_subjects")
        .insert({
          user_id: user.id,
          subject_name: subjectName,
          subject_color: color,
          subject_id: subjectData?.id || null,
          is_custom: isCustomSubject,
          custom_name: isCustomSubject ? subjectName : null,
          exam_board: examBoard || null,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) await setSubjects(previous => [...previous, data]);
    }
  };

  return {
    subjects,
    deleteSubject: (id: string, name: string) => deleteContent("subject", id, name),
    isLoading,
    error: query.error,
    refetch: fetchSubjects,
    getSubjectColor,
    getSubjectExamBoard,
    saveOrUpdateSubject,
    getAffectedEntityCounts,
  };
};
