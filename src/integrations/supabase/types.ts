export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      ai_request_reservations: {
        Row: {
          created_at: string
          feature: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          feature: string
          id?: never
          user_id: string
        }
        Update: {
          created_at?: string
          feature?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      ai_request_settings: {
        Row: {
          enabled: boolean
          global_daily_limit: number
          id: boolean
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          global_daily_limit?: number
          id?: boolean
        }
        Update: {
          enabled?: boolean
          global_daily_limit?: number
          id?: boolean
        }
        Relationships: []
      }
      ai_tutor_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          role: string
          session_id?: string | null
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          session_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ai_tutor_rate_limits: {
        Row: {
          date: string
          message_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          date?: string
          message_count?: number
          user_id: string
        }
        Update: {
          date?: string
          message_count?: number
          user_id?: string
        }
        Relationships: []
      }
      ai_tutor_sessions: {
        Row: {
          created_at: string
          id: string
          message_count: number | null
          preview: string | null
          selected_exam_id: string | null
          selected_set_id: string | null
          selected_title: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_count?: number | null
          preview?: string | null
          selected_exam_id?: string | null
          selected_set_id?: string | null
          selected_title?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_count?: number | null
          preview?: string | null
          selected_exam_id?: string | null
          selected_set_id?: string | null
          selected_title?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_usage_tracking: {
        Row: {
          cache_hit: boolean | null
          cost_credits: number | null
          created_at: string | null
          duration_ms: number | null
          feature_name: string
          id: string
          input_tokens: number | null
          model: string | null
          output_tokens: number | null
          subject: string | null
          tokens_used: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cache_hit?: boolean | null
          cost_credits?: number | null
          created_at?: string | null
          duration_ms?: number | null
          feature_name: string
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          subject?: string | null
          tokens_used?: number | null
          user_id: string
        }
        Update: {
          cache_hit?: boolean | null
          cost_credits?: number | null
          created_at?: string | null
          duration_ms?: number | null
          feature_name?: string
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          subject?: string | null
          tokens_used?: number | null
          user_id?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          created_at: string
          id: string
          ip_address: unknown
          new_values: Json | null
          old_values: Json | null
          resource_id: string | null
          resource_type: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: string
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      class_assignments: {
        Row: {
          academic_year: string | null
          class_name: string
          created_at: string
          id: string
          is_active: boolean
          school_id: string
          student_id: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year?: string | null
          class_name: string
          created_at?: string
          id?: string
          is_active?: boolean
          school_id: string
          student_id: string
          teacher_id: string
        }
        Update: {
          academic_year?: string | null
          class_name?: string
          created_at?: string
          id?: string
          is_active?: boolean
          school_id?: string
          student_id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_goals: {
        Row: {
          blocks_completed: number
          completed_minutes: number
          created_at: string | null
          date: string
          id: string
          longest_focus_block: number | null
          target_minutes: number
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocks_completed?: number
          completed_minutes?: number
          created_at?: string | null
          date: string
          id?: string
          longest_focus_block?: number | null
          target_minutes?: number
          updated_at?: string | null
          user_id: string
        }
        Update: {
          blocks_completed?: number
          completed_minutes?: number
          created_at?: string | null
          date?: string
          id?: string
          longest_focus_block?: number | null
          target_minutes?: number
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      exam_assignments: {
        Row: {
          assigned_by: string
          assignment_type: string
          class_name: string | null
          created_at: string
          deadline: string | null
          exam_id: string
          id: string
          is_active: boolean
          is_grades_released: boolean
          marks_release_date: string | null
          marks_visibility: string | null
          metadata: Json | null
          release_date: string | null
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_by: string
          assignment_type: string
          class_name?: string | null
          created_at?: string
          deadline?: string | null
          exam_id: string
          id?: string
          is_active?: boolean
          is_grades_released?: boolean
          marks_release_date?: string | null
          marks_visibility?: string | null
          metadata?: Json | null
          release_date?: string | null
          target_id?: string | null
        }
        Update: {
          assigned_by?: string
          assignment_type?: string
          class_name?: string | null
          created_at?: string
          deadline?: string | null
          exam_id?: string
          id?: string
          is_active?: boolean
          is_grades_released?: boolean
          marks_release_date?: string | null
          marks_visibility?: string | null
          metadata?: Json | null
          release_date?: string | null
          target_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_assignments_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_assignments_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_format: {
        Row: {
          calculator_policy: string | null
          difficulty_calibration: string | null
          difficulty_progression: string | null
          exam_id: string
          extended_marks: number | null
          id: string
          include_diagrams: boolean | null
          include_extended: boolean | null
          include_graphs: boolean | null
          include_tables: boolean | null
          long_form_count: number | null
          long_form_marks_each: number | null
          mark_distribution: Json | null
          mcq_count: number | null
          mcq_marks_each: number | null
          mcq_position: string | null
          profile_metadata: NonNullable<Json>
          question_structure: string | null
          short_answer_count: number | null
          short_answer_marks_each: number | null
          use_original_structure: boolean | null
        }
        ComputedFields: never
        Insert: {
          calculator_policy?: string | null
          difficulty_calibration?: string | null
          difficulty_progression?: string | null
          exam_id: string
          extended_marks?: number | null
          id?: string
          include_diagrams?: boolean | null
          include_extended?: boolean | null
          include_graphs?: boolean | null
          include_tables?: boolean | null
          long_form_count?: number | null
          long_form_marks_each?: number | null
          mark_distribution?: Json | null
          mcq_count?: number | null
          mcq_marks_each?: number | null
          mcq_position?: string | null
          profile_metadata?: NonNullable<Json>
          question_structure?: string | null
          short_answer_count?: number | null
          short_answer_marks_each?: number | null
          use_original_structure?: boolean | null
        }
        Update: {
          calculator_policy?: string | null
          difficulty_calibration?: string | null
          difficulty_progression?: string | null
          exam_id?: string
          extended_marks?: number | null
          id?: string
          include_diagrams?: boolean | null
          include_extended?: boolean | null
          include_graphs?: boolean | null
          include_tables?: boolean | null
          long_form_count?: number | null
          long_form_marks_each?: number | null
          mark_distribution?: Json | null
          mcq_count?: number | null
          mcq_marks_each?: number | null
          mcq_position?: string | null
          profile_metadata?: NonNullable<Json>
          question_structure?: string | null
          short_answer_count?: number | null
          short_answer_marks_each?: number | null
          use_original_structure?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_format_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_format_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_generation_checkpoints: {
        Row: {
          continuations: number
          exam_id: string
          plan_key: string
          rows: NonNullable<Json>
          stimulus: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          continuations?: number
          exam_id: string
          plan_key: string
          rows?: NonNullable<Json>
          stimulus?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          continuations?: number
          exam_id?: string
          plan_key?: string
          rows?: NonNullable<Json>
          stimulus?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_generation_checkpoints_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_generation_checkpoints_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_language_results: {
        Row: {
          feedback: string
          language_marks: number
          language_score: number
          raw_score: number
          submission_id: string
          weighted_score: number
        }
        ComputedFields: never
        Insert: {
          feedback: string
          language_marks: number
          language_score: number
          raw_score: number
          submission_id: string
          weighted_score: number
        }
        Update: {
          feedback?: string
          language_marks?: number
          language_score?: number
          raw_score?: number
          submission_id?: string
          weighted_score?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_language_results_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: true
            referencedRelation: "exam_submission_metadata"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_language_results_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: true
            referencedRelation: "exam_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_question_drafts: {
        Row: {
          circuit_description: string | null
          circuit_type: string | null
          command_verb: string | null
          correct_answer: string | null
          created_at: string | null
          data_type: string | null
          diagram_config: Json | null
          diagram_type: string | null
          difficulty_level: string | null
          equation_complexity: string | null
          exam_id: string
          extraction_confidence: number | null
          figure_urls: string[] | null
          flag_reason: string | null
          generated_diagram_url: string | null
          generation_status: string | null
          graph_description: string | null
          has_figures: boolean | null
          has_math: boolean | null
          has_tables: boolean | null
          id: string
          image_handling_strategy: string | null
          is_flagged: boolean | null
          marks: number
          needs_diagram: boolean | null
          numerical_answer: string | null
          options: Json | null
          original_page_number: number | null
          original_question_text: string | null
          parent_question_number: string | null
          question_latex: string | null
          question_number: string
          question_text: string
          question_type: string
          root_question_number: string | null
          scenario_context: string | null
          table_data: string | null
          topic_tag: string | null
        }
        ComputedFields: never
        Insert: {
          circuit_description?: string | null
          circuit_type?: string | null
          command_verb?: string | null
          correct_answer?: string | null
          created_at?: string | null
          data_type?: string | null
          diagram_config?: Json | null
          diagram_type?: string | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          exam_id: string
          extraction_confidence?: number | null
          figure_urls?: string[] | null
          flag_reason?: string | null
          generated_diagram_url?: string | null
          generation_status?: string | null
          graph_description?: string | null
          has_figures?: boolean | null
          has_math?: boolean | null
          has_tables?: boolean | null
          id?: string
          image_handling_strategy?: string | null
          is_flagged?: boolean | null
          marks: number
          needs_diagram?: boolean | null
          numerical_answer?: string | null
          options?: Json | null
          original_page_number?: number | null
          original_question_text?: string | null
          parent_question_number?: string | null
          question_latex?: string | null
          question_number: string
          question_text: string
          question_type: string
          root_question_number?: string | null
          scenario_context?: string | null
          table_data?: string | null
          topic_tag?: string | null
        }
        Update: {
          circuit_description?: string | null
          circuit_type?: string | null
          command_verb?: string | null
          correct_answer?: string | null
          created_at?: string | null
          data_type?: string | null
          diagram_config?: Json | null
          diagram_type?: string | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          exam_id?: string
          extraction_confidence?: number | null
          figure_urls?: string[] | null
          flag_reason?: string | null
          generated_diagram_url?: string | null
          generation_status?: string | null
          graph_description?: string | null
          has_figures?: boolean | null
          has_math?: boolean | null
          has_tables?: boolean | null
          id?: string
          image_handling_strategy?: string | null
          is_flagged?: boolean | null
          marks?: number
          needs_diagram?: boolean | null
          numerical_answer?: string | null
          options?: Json | null
          original_page_number?: number | null
          original_question_text?: string | null
          parent_question_number?: string | null
          question_latex?: string | null
          question_number?: string
          question_text?: string
          question_type?: string
          root_question_number?: string | null
          scenario_context?: string | null
          table_data?: string | null
          topic_tag?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_question_drafts_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_question_drafts_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_questions: {
        Row: {
          circuit_description: string | null
          circuit_type: string | null
          command_verb: string | null
          correct_answer: string | null
          created_at: string
          data_type: string | null
          diagram_config: Json | null
          diagram_type: string | null
          difficulty_level: string | null
          equation_complexity: string | null
          exam_id: string
          extraction_confidence: number | null
          figure_urls: string[] | null
          generated_diagram_url: string | null
          graph_description: string | null
          has_figures: boolean | null
          has_math: boolean | null
          has_tables: boolean | null
          id: string
          is_verified: boolean | null
          marks: number
          needs_diagram: boolean | null
          numerical_answer: string | null
          options: Json | null
          original_page_number: number | null
          parent_question_number: string | null
          profile_id: string | null
          question_latex: string | null
          question_number: string
          question_text: string
          question_type: string
          rationale: string | null
          root_question_number: string | null
          scenario_context: string | null
          table_data: string | null
          topic_tag: string | null
        }
        ComputedFields: never
        Insert: {
          circuit_description?: string | null
          circuit_type?: string | null
          command_verb?: string | null
          correct_answer?: string | null
          created_at?: string
          data_type?: string | null
          diagram_config?: Json | null
          diagram_type?: string | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          exam_id: string
          extraction_confidence?: number | null
          figure_urls?: string[] | null
          generated_diagram_url?: string | null
          graph_description?: string | null
          has_figures?: boolean | null
          has_math?: boolean | null
          has_tables?: boolean | null
          id?: string
          is_verified?: boolean | null
          marks: number
          needs_diagram?: boolean | null
          numerical_answer?: string | null
          options?: Json | null
          original_page_number?: number | null
          parent_question_number?: string | null
          profile_id?: string | null
          question_latex?: string | null
          question_number: string
          question_text: string
          question_type: string
          rationale?: string | null
          root_question_number?: string | null
          scenario_context?: string | null
          table_data?: string | null
          topic_tag?: string | null
        }
        Update: {
          circuit_description?: string | null
          circuit_type?: string | null
          command_verb?: string | null
          correct_answer?: string | null
          created_at?: string
          data_type?: string | null
          diagram_config?: Json | null
          diagram_type?: string | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          exam_id?: string
          extraction_confidence?: number | null
          figure_urls?: string[] | null
          generated_diagram_url?: string | null
          graph_description?: string | null
          has_figures?: boolean | null
          has_math?: boolean | null
          has_tables?: boolean | null
          id?: string
          is_verified?: boolean | null
          marks?: number
          needs_diagram?: boolean | null
          numerical_answer?: string | null
          options?: Json | null
          original_page_number?: number | null
          parent_question_number?: string | null
          profile_id?: string | null
          question_latex?: string | null
          question_number?: string
          question_text?: string
          question_type?: string
          rationale?: string | null
          root_question_number?: string | null
          scenario_context?: string | null
          table_data?: string | null
          topic_tag?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
          {
            foreignKeyName: "exam_questions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "subject_exam_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_specifications: {
        Row: {
          assessment_objectives: string[] | null
          created_at: string | null
          exam_id: string
          id: string
          page_numbers: number[] | null
          topic_name: string
        }
        ComputedFields: never
        Insert: {
          assessment_objectives?: string[] | null
          created_at?: string | null
          exam_id: string
          id?: string
          page_numbers?: number[] | null
          topic_name: string
        }
        Update: {
          assessment_objectives?: string[] | null
          created_at?: string | null
          exam_id?: string
          id?: string
          page_numbers?: number[] | null
          topic_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_specifications_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_specifications_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_submissions: {
        Row: {
          created_at: string | null
          exam_choice_marking: Json | null
          exam_choice_revision: number
          exam_choice_selection: string[] | null
          exam_id: string
          exam_started_at: string | null
          id: string
          is_late: boolean | null
          last_accessed_at: string | null
          marking_error: string | null
          marking_method: string | null
          marking_started_at: string | null
          marking_token: string | null
          review_version: string | null
          self_mark_revision: number
          self_marks: NonNullable<Json>
          status: string | null
          student_id: string
          submitted_at: string | null
          time_remaining_seconds: number | null
          time_taken_seconds: number | null
          total_marks: number | null
          total_score: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          exam_choice_marking?: Json | null
          exam_choice_revision?: number
          exam_choice_selection?: string[] | null
          exam_id: string
          exam_started_at?: string | null
          id?: string
          is_late?: boolean | null
          last_accessed_at?: string | null
          marking_error?: string | null
          marking_method?: string | null
          marking_started_at?: string | null
          marking_token?: string | null
          review_version?: string | null
          self_mark_revision?: number
          self_marks?: NonNullable<Json>
          status?: string | null
          student_id: string
          submitted_at?: string | null
          time_remaining_seconds?: number | null
          time_taken_seconds?: number | null
          total_marks?: number | null
          total_score?: number | null
        }
        Update: {
          created_at?: string | null
          exam_choice_marking?: Json | null
          exam_choice_revision?: number
          exam_choice_selection?: string[] | null
          exam_id?: string
          exam_started_at?: string | null
          id?: string
          is_late?: boolean | null
          last_accessed_at?: string | null
          marking_error?: string | null
          marking_method?: string | null
          marking_started_at?: string | null
          marking_token?: string | null
          review_version?: string | null
          self_mark_revision?: number
          self_marks?: NonNullable<Json>
          status?: string | null
          student_id?: string
          submitted_at?: string | null
          time_remaining_seconds?: number | null
          time_taken_seconds?: number | null
          total_marks?: number | null
          total_score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_submissions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_submissions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_timer: {
        Row: {
          duration_minutes: number | null
          enabled: boolean | null
          exam_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          duration_minutes?: number | null
          enabled?: boolean | null
          exam_id: string
          id?: string
        }
        Update: {
          duration_minutes?: number | null
          enabled?: boolean | null
          exam_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_timer_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_timer_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: true
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_topics: {
        Row: {
          confidence_score: number | null
          exam_id: string
          id: string
          topic_name: string
        }
        ComputedFields: never
        Insert: {
          confidence_score?: number | null
          exam_id: string
          id?: string
          topic_name: string
        }
        Update: {
          confidence_score?: number | null
          exam_id?: string
          id?: string
          topic_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_topics_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_topics_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      examly_credit_actions: {
        Row: {
          action: string
          action_key: string
          amount: number
          charged_at: string | null
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          action_key: string
          amount: number
          charged_at?: string | null
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          action?: string
          action_key?: string
          amount?: number
          charged_at?: string | null
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      examly_credit_attempts: {
        Row: {
          action_id: number
          attempt_key: string
          expires_at: string
          refunded_at: string | null
        }
        ComputedFields: never
        Insert: {
          action_id: number
          attempt_key: string
          expires_at: string
          refunded_at?: string | null
        }
        Update: {
          action_id?: number
          attempt_key?: string
          expires_at?: string
          refunded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "examly_credit_attempts_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "examly_credit_actions"
            referencedColumns: ["id"]
          },
        ]
      }
      examly_credit_settings: {
        Row: {
          allowance: number
          exam_generation: number
          exam_marking: number
          id: boolean
          practice_generation: number
          practice_marking: number
          profile_creation: number
          tutoring: number
        }
        ComputedFields: never
        Insert: {
          allowance?: number
          exam_generation?: number
          exam_marking?: number
          id?: boolean
          practice_generation?: number
          practice_marking?: number
          profile_creation?: number
          tutoring?: number
        }
        Update: {
          allowance?: number
          exam_generation?: number
          exam_marking?: number
          id?: boolean
          practice_generation?: number
          practice_marking?: number
          profile_creation?: number
          tutoring?: number
        }
        Relationships: []
      }
      exams: {
        Row: {
          allow_retakes: boolean | null
          assigned_by: string | null
          created_at: string
          detected_subject: string | null
          display_order: number | null
          exam_board: string | null
          extraction_error: string | null
          extraction_status: string | null
          file_processed_at: string | null
          file_url: string | null
          generation_context: Json | null
          generation_method: string | null
          grade_released: boolean | null
          id: string
          insert_figures: Json | null
          is_template: boolean | null
          paper_blueprint: Json | null
          profile_id: string | null
          qualification_level: string | null
          questions_filtered_count: number | null
          resource_pack_id: string | null
          show_feedback_per_question: boolean | null
          shuffle_questions: boolean | null
          source_pdf_name: string | null
          specification_file_url: string | null
          status: Database["public"]["Enums"]["exam_status"]
          subject_confidence: number | null
          subject_id: string
          subject_mismatch: boolean | null
          time_limit_per_question: number | null
          title: string
          total_questions_extracted: number | null
          type: Database["public"]["Enums"]["exam_type"]
          updated_at: string
          user_id: string
          visibility: string | null
        }
        ComputedFields: never
        Insert: {
          allow_retakes?: boolean | null
          assigned_by?: string | null
          created_at?: string
          detected_subject?: string | null
          display_order?: number | null
          exam_board?: string | null
          extraction_error?: string | null
          extraction_status?: string | null
          file_processed_at?: string | null
          file_url?: string | null
          generation_context?: Json | null
          generation_method?: string | null
          grade_released?: boolean | null
          id?: string
          insert_figures?: Json | null
          is_template?: boolean | null
          paper_blueprint?: Json | null
          profile_id?: string | null
          qualification_level?: string | null
          questions_filtered_count?: number | null
          resource_pack_id?: string | null
          show_feedback_per_question?: boolean | null
          shuffle_questions?: boolean | null
          source_pdf_name?: string | null
          specification_file_url?: string | null
          status?: Database["public"]["Enums"]["exam_status"]
          subject_confidence?: number | null
          subject_id: string
          subject_mismatch?: boolean | null
          time_limit_per_question?: number | null
          title: string
          total_questions_extracted?: number | null
          type?: Database["public"]["Enums"]["exam_type"]
          updated_at?: string
          user_id: string
          visibility?: string | null
        }
        Update: {
          allow_retakes?: boolean | null
          assigned_by?: string | null
          created_at?: string
          detected_subject?: string | null
          display_order?: number | null
          exam_board?: string | null
          extraction_error?: string | null
          extraction_status?: string | null
          file_processed_at?: string | null
          file_url?: string | null
          generation_context?: Json | null
          generation_method?: string | null
          grade_released?: boolean | null
          id?: string
          insert_figures?: Json | null
          is_template?: boolean | null
          paper_blueprint?: Json | null
          profile_id?: string | null
          qualification_level?: string | null
          questions_filtered_count?: number | null
          resource_pack_id?: string | null
          show_feedback_per_question?: boolean | null
          shuffle_questions?: boolean | null
          source_pdf_name?: string | null
          specification_file_url?: string | null
          status?: Database["public"]["Enums"]["exam_status"]
          subject_confidence?: number | null
          subject_id?: string
          subject_mismatch?: boolean | null
          time_limit_per_question?: number | null
          title?: string
          total_questions_extracted?: number | null
          type?: Database["public"]["Enums"]["exam_type"]
          updated_at?: string
          user_id?: string
          visibility?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exams_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "subject_exam_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exams_resource_pack_id_fkey"
            columns: ["resource_pack_id"]
            isOneToOne: false
            referencedRelation: "resource_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      favourite_exams: {
        Row: {
          created_at: string
          exam_id: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_id: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          exam_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favourite_exams_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favourite_exams_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      favourite_practice_sets: {
        Row: {
          created_at: string | null
          id: string
          set_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          set_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          set_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favourite_practice_sets_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "practice_question_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_tags: {
        Row: {
          created_at: string
          created_by: string
          id: string
          tag: string
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          tag: string
          thread_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          tag?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_tags_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "question_feedback_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      group_announcements: {
        Row: {
          attachment_url: string | null
          created_at: string
          group_id: string
          id: string
          message: string
          title: string
          tutor_id: string
        }
        ComputedFields: never
        Insert: {
          attachment_url?: string | null
          created_at?: string
          group_id: string
          id?: string
          message: string
          title: string
          tutor_id: string
        }
        Update: {
          attachment_url?: string | null
          created_at?: string
          group_id?: string
          id?: string
          message?: string
          title?: string
          tutor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_announcements_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "student_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          group_id: string
          id: string
          is_active: boolean
          joined_at: string
          role: string | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          id?: string
          is_active?: boolean
          joined_at?: string
          role?: string | null
          student_id: string
        }
        Update: {
          group_id?: string
          id?: string
          is_active?: boolean
          joined_at?: string
          role?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "student_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student_profiles_safe"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mark_report_owner: {
        Row: {
          singleton: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          singleton?: boolean
          user_id: string
        }
        Update: {
          singleton?: boolean
          user_id?: string
        }
        Relationships: []
      }
      mark_reports: {
        Row: {
          deliver_at: string
          exam_id: string
          id: string
          last_request: string
          note: string | null
          opened_at: string | null
          question_id: string
          revision: number
          session_id: string
          submission_id: string
          teacher_id: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          deliver_at: string
          exam_id: string
          id?: string
          last_request: string
          note?: string | null
          opened_at?: string | null
          question_id: string
          revision?: number
          session_id: string
          submission_id: string
          teacher_id?: string | null
          version: string
        }
        Update: {
          deliver_at?: string
          exam_id?: string
          id?: string
          last_request?: string
          note?: string | null
          opened_at?: string | null
          question_id?: string
          revision?: number
          session_id?: string
          submission_id?: string
          teacher_id?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "mark_reports_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_reports_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
          {
            foreignKeyName: "mark_reports_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "exam_question_metadata"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_reports_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "exam_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_reports_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "exam_submission_metadata"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_reports_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "exam_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          action_data: Json | null
          body: string | null
          created_at: string
          id: string
          is_pinned: boolean | null
          is_read: boolean
          link_url: string | null
          metadata: Json | null
          read_at: string | null
          recipient_role: string | null
          snoozed_until: string | null
          source_role: string | null
          source_user_id: string | null
          title: string
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_data?: Json | null
          body?: string | null
          created_at?: string
          id?: string
          is_pinned?: boolean | null
          is_read?: boolean
          link_url?: string | null
          metadata?: Json | null
          read_at?: string | null
          recipient_role?: string | null
          snoozed_until?: string | null
          source_role?: string | null
          source_user_id?: string | null
          title: string
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          action_data?: Json | null
          body?: string | null
          created_at?: string
          id?: string
          is_pinned?: boolean | null
          is_read?: boolean
          link_url?: string | null
          metadata?: Json | null
          read_at?: string | null
          recipient_role?: string | null
          snoozed_until?: string | null
          source_role?: string | null
          source_user_id?: string | null
          title?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pending_content_file_deletions: {
        Row: {
          created_at: string
          file_url: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_url: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          file_url?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      pending_google_signups: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      practice_question_answers: {
        Row: {
          accuracy_marks: number | null
          answer_latex: string | null
          answer_text: string | null
          created_at: string | null
          feedback: string | null
          id: string
          is_correct: boolean | null
          method_marks: number | null
          question_id: string
          score: number | null
          set_id: string
          submitted_at: string | null
          updated_at: string | null
          user_id: string
          working_out: string | null
        }
        ComputedFields: never
        Insert: {
          accuracy_marks?: number | null
          answer_latex?: string | null
          answer_text?: string | null
          created_at?: string | null
          feedback?: string | null
          id?: string
          is_correct?: boolean | null
          method_marks?: number | null
          question_id: string
          score?: number | null
          set_id: string
          submitted_at?: string | null
          updated_at?: string | null
          user_id: string
          working_out?: string | null
        }
        Update: {
          accuracy_marks?: number | null
          answer_latex?: string | null
          answer_text?: string | null
          created_at?: string | null
          feedback?: string | null
          id?: string
          is_correct?: boolean | null
          method_marks?: number | null
          question_id?: string
          score?: number | null
          set_id?: string
          submitted_at?: string | null
          updated_at?: string | null
          user_id?: string
          working_out?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_question_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "practice_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_question_answers_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "practice_question_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_question_sets: {
        Row: {
          created_at: string | null
          difficulty_level: string | null
          difficulty_mode: string | null
          educational_tier: string | null
          exam_board: string | null
          example_questions_file_url: string | null
          extraction_error: string | null
          extraction_status: string | null
          generation_context: Json | null
          id: string
          include_graphs: boolean | null
          include_tables: boolean | null
          insert_figures: Json | null
          mcq_count: number | null
          notes: string | null
          profile_id: string | null
          question_count: number
          question_format: string | null
          resource_mode: string | null
          resource_pack_id: string | null
          set_name: string
          specification_file_url: string | null
          status: string | null
          subject_id: string
          subtopics: string[]
          total_questions_generated: number | null
          updated_at: string | null
          user_id: string
          written_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          difficulty_level?: string | null
          difficulty_mode?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          example_questions_file_url?: string | null
          extraction_error?: string | null
          extraction_status?: string | null
          generation_context?: Json | null
          id?: string
          include_graphs?: boolean | null
          include_tables?: boolean | null
          insert_figures?: Json | null
          mcq_count?: number | null
          notes?: string | null
          profile_id?: string | null
          question_count: number
          question_format?: string | null
          resource_mode?: string | null
          resource_pack_id?: string | null
          set_name: string
          specification_file_url?: string | null
          status?: string | null
          subject_id: string
          subtopics: string[]
          total_questions_generated?: number | null
          updated_at?: string | null
          user_id: string
          written_count?: number | null
        }
        Update: {
          created_at?: string | null
          difficulty_level?: string | null
          difficulty_mode?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          example_questions_file_url?: string | null
          extraction_error?: string | null
          extraction_status?: string | null
          generation_context?: Json | null
          id?: string
          include_graphs?: boolean | null
          include_tables?: boolean | null
          insert_figures?: Json | null
          mcq_count?: number | null
          notes?: string | null
          profile_id?: string | null
          question_count?: number
          question_format?: string | null
          resource_mode?: string | null
          resource_pack_id?: string | null
          set_name?: string
          specification_file_url?: string | null
          status?: string | null
          subject_id?: string
          subtopics?: string[]
          total_questions_generated?: number | null
          updated_at?: string | null
          user_id?: string
          written_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_question_sets_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "subject_exam_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_question_sets_resource_pack_id_fkey"
            columns: ["resource_pack_id"]
            isOneToOne: false
            referencedRelation: "resource_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_questions: {
        Row: {
          correct_answer: string | null
          created_at: string | null
          diagram_config: Json | null
          difficulty_level: string | null
          equation_complexity: string | null
          has_math: boolean | null
          id: string
          marks: number
          options: Json | null
          profile_id: string | null
          question_latex: string | null
          question_number: string
          question_number_int: number | null
          question_text: string
          question_type: string
          rationale: string | null
          resource_item_ids: string[] | null
          resource_references: string[] | null
          set_id: string | null
          subtopic: string
          worked_solution: string | null
        }
        ComputedFields: never
        Insert: {
          correct_answer?: string | null
          created_at?: string | null
          diagram_config?: Json | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          has_math?: boolean | null
          id?: string
          marks: number
          options?: Json | null
          profile_id?: string | null
          question_latex?: string | null
          question_number: string
          question_number_int?: number | null
          question_text: string
          question_type: string
          rationale?: string | null
          resource_item_ids?: string[] | null
          resource_references?: string[] | null
          set_id?: string | null
          subtopic: string
          worked_solution?: string | null
        }
        Update: {
          correct_answer?: string | null
          created_at?: string | null
          diagram_config?: Json | null
          difficulty_level?: string | null
          equation_complexity?: string | null
          has_math?: boolean | null
          id?: string
          marks?: number
          options?: Json | null
          profile_id?: string | null
          question_latex?: string | null
          question_number?: string
          question_number_int?: number | null
          question_text?: string
          question_type?: string
          rationale?: string | null
          resource_item_ids?: string[] | null
          resource_references?: string[] | null
          set_id?: string | null
          subtopic?: string
          worked_solution?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_questions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "subject_exam_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_questions_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "practice_question_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_set_progress: {
        Row: {
          completed_at: string | null
          created_at: string | null
          current_question_index: number | null
          flagged_question_ids: string[] | null
          id: string
          last_accessed_at: string | null
          questions_attempted: number | null
          questions_correct: number | null
          session_data: Json | null
          set_id: string
          time_spent_seconds: number | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          current_question_index?: number | null
          flagged_question_ids?: string[] | null
          id?: string
          last_accessed_at?: string | null
          questions_attempted?: number | null
          questions_correct?: number | null
          session_data?: Json | null
          set_id: string
          time_spent_seconds?: number | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          current_question_index?: number | null
          flagged_question_ids?: string[] | null
          id?: string
          last_accessed_at?: string | null
          questions_attempted?: number | null
          questions_correct?: number | null
          session_data?: Json | null
          set_id?: string
          time_spent_seconds?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_set_progress_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "practice_question_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_builder_jobs: {
        Row: {
          active_ms: number
          call_started: boolean
          checkpoint: NonNullable<Json>
          created_at: string
          expires_at: string
          lease_token: string | null
          lease_until: string | null
          quota_reserved: boolean
          request_id: string
          revision: number
          source_key: string
          stage: string
          user_id: string
          profile_builder_job_json: Json | null
        }
        ComputedFields: "profile_builder_job_json"
        Insert: {
          active_ms?: number
          call_started?: boolean
          checkpoint: NonNullable<Json>
          created_at?: string
          expires_at?: string
          lease_token?: string | null
          lease_until?: string | null
          quota_reserved?: boolean
          request_id: string
          revision?: number
          source_key: string
          stage: string
          user_id: string
        }
        Update: {
          active_ms?: number
          call_started?: boolean
          checkpoint?: NonNullable<Json>
          created_at?: string
          expires_at?: string
          lease_token?: string | null
          lease_until?: string | null
          quota_reserved?: boolean
          request_id?: string
          revision?: number
          source_key?: string
          stage?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_builder_jobs_user_id_request_id_fkey"
            columns: ["user_id", "request_id"]
            isOneToOne: true
            referencedRelation: "profile_builder_requests"
            referencedColumns: ["user_id", "request_id"]
          },
        ]
      }
      profile_builder_requests: {
        Row: {
          call_intents: number
          created_at: string
          finished_at: string | null
          payload_hash: string
          provider_usage: NonNullable<Json>
          request_id: string
          result: Json | null
          saved_profile_id: string | null
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          call_intents?: number
          created_at?: string
          finished_at?: string | null
          payload_hash: string
          provider_usage?: NonNullable<Json>
          request_id: string
          result?: Json | null
          saved_profile_id?: string | null
          state?: string
          user_id: string
        }
        Update: {
          call_intents?: number
          created_at?: string
          finished_at?: string | null
          payload_hash?: string
          provider_usage?: NonNullable<Json>
          request_id?: string
          result?: Json | null
          saved_profile_id?: string | null
          state?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_builder_requests_saved_profile_id_fkey"
            columns: ["saved_profile_id"]
            isOneToOne: false
            referencedRelation: "subject_exam_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_builder_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "student_profiles_safe"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_builder_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_call_usage: {
        Row: {
          attempt: number | null
          cached_input_tokens: number | null
          call_index: number
          cost_unit: string | null
          created_at: string
          duration_ms: number
          feature: string
          http_status: number | null
          id: string
          input_tokens: number | null
          operation_id: string | null
          outcome: string
          output_tokens: number | null
          purpose: string | null
          reported_cost: number | null
          requested_model: string | null
          run_id: string
          served_model: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt?: number | null
          cached_input_tokens?: number | null
          call_index: number
          cost_unit?: string | null
          created_at?: string
          duration_ms: number
          feature: string
          http_status?: number | null
          id?: string
          input_tokens?: number | null
          operation_id?: string | null
          outcome: string
          output_tokens?: number | null
          purpose?: string | null
          reported_cost?: number | null
          requested_model?: string | null
          run_id: string
          served_model?: string | null
          user_id?: string | null
        }
        Update: {
          attempt?: number | null
          cached_input_tokens?: number | null
          call_index?: number
          cost_unit?: string | null
          created_at?: string
          duration_ms?: number
          feature?: string
          http_status?: number | null
          id?: string
          input_tokens?: number | null
          operation_id?: string | null
          outcome?: string
          output_tokens?: number | null
          purpose?: string | null
          reported_cost?: number | null
          requested_model?: string | null
          run_id?: string
          served_model?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      question_feedback_threads: {
        Row: {
          created_at: string
          exam_id: string
          id: string
          notify_on_reply: boolean | null
          notify_on_resolve: boolean | null
          question_id: string
          resolved_at: string | null
          resolved_by: string | null
          responded_at: string | null
          status: string
          student_comment: string
          student_id: string
          tutor_id: string | null
          tutor_response: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_id: string
          id?: string
          notify_on_reply?: boolean | null
          notify_on_resolve?: boolean | null
          question_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          responded_at?: string | null
          status?: string
          student_comment: string
          student_id: string
          tutor_id?: string | null
          tutor_response?: string | null
        }
        Update: {
          created_at?: string
          exam_id?: string
          id?: string
          notify_on_reply?: boolean | null
          notify_on_resolve?: boolean | null
          question_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          responded_at?: string | null
          status?: string
          student_comment?: string
          student_id?: string
          tutor_id?: string | null
          tutor_response?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "question_feedback_threads_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_feedback_threads_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      question_generation_cache: {
        Row: {
          cache_key: string
          created_at: string | null
          difficulty: string | null
          educational_level: string | null
          exam_board: string | null
          expires_at: string | null
          hit_count: number | null
          id: string
          question_count: number | null
          question_format: string | null
          questions: NonNullable<Json>
          subject: string
          topics: string[] | null
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string | null
          difficulty?: string | null
          educational_level?: string | null
          exam_board?: string | null
          expires_at?: string | null
          hit_count?: number | null
          id?: string
          question_count?: number | null
          question_format?: string | null
          questions: NonNullable<Json>
          subject: string
          topics?: string[] | null
        }
        Update: {
          cache_key?: string
          created_at?: string | null
          difficulty?: string | null
          educational_level?: string | null
          exam_board?: string | null
          expires_at?: string | null
          hit_count?: number | null
          id?: string
          question_count?: number | null
          question_format?: string | null
          questions?: NonNullable<Json>
          subject?: string
          topics?: string[] | null
        }
        Relationships: []
      }
      question_response_contracts: {
        Row: {
          created_at: string
          definition: NonNullable<Json>
          exam_question_id: string | null
          id: string
          marking_key: NonNullable<Json>
          practice_question_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          definition: NonNullable<Json>
          exam_question_id?: string | null
          id?: string
          marking_key: NonNullable<Json>
          practice_question_id?: string | null
        }
        Update: {
          created_at?: string
          definition?: NonNullable<Json>
          exam_question_id?: string | null
          id?: string
          marking_key?: NonNullable<Json>
          practice_question_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "question_response_contracts_exam_question_id_fkey"
            columns: ["exam_question_id"]
            isOneToOne: true
            referencedRelation: "exam_question_metadata"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_response_contracts_exam_question_id_fkey"
            columns: ["exam_question_id"]
            isOneToOne: true
            referencedRelation: "exam_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_response_contracts_practice_question_id_fkey"
            columns: ["practice_question_id"]
            isOneToOne: true
            referencedRelation: "practice_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      question_response_drafts: {
        Row: {
          contract_id: string
          last_request_id: string
          response: NonNullable<Json>
          revision: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          last_request_id: string
          response: NonNullable<Json>
          revision: number
          updated_at?: string
          user_id: string
        }
        Update: {
          contract_id?: string
          last_request_id?: string
          response?: NonNullable<Json>
          revision?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_response_drafts_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "question_response_contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      question_response_generation_drafts: {
        Row: {
          carrier: NonNullable<Json>
          created_at: string
          draft_id: string
          source_snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          carrier: NonNullable<Json>
          created_at?: string
          draft_id: string
          source_snapshot: NonNullable<Json>
        }
        Update: {
          carrier?: NonNullable<Json>
          created_at?: string
          draft_id?: string
          source_snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "question_response_generation_drafts_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: true
            referencedRelation: "exam_question_drafts"
            referencedColumns: ["id"]
          },
        ]
      }
      question_response_results: {
        Row: {
          contract_id: string
          draft_revision: number
          marking_started_at: string | null
          marking_token: string | null
          response: Json | null
          result: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          draft_revision?: number
          marking_started_at?: string | null
          marking_token?: string | null
          response?: Json | null
          result?: Json | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          contract_id?: string
          draft_revision?: number
          marking_started_at?: string | null
          marking_token?: string | null
          response?: Json | null
          result?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_response_results_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "question_response_contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_items: {
        Row: {
          attribution: string | null
          content_html: string | null
          content_json: Json | null
          content_text: string | null
          content_url: string | null
          created_at: string | null
          difficulty_contribution: string | null
          display_order: number | null
          id: string
          pack_id: string
          resource_type: string
          source_label: string
          word_count: number | null
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          content_html?: string | null
          content_json?: Json | null
          content_text?: string | null
          content_url?: string | null
          created_at?: string | null
          difficulty_contribution?: string | null
          display_order?: number | null
          id?: string
          pack_id: string
          resource_type: string
          source_label: string
          word_count?: number | null
        }
        Update: {
          attribution?: string | null
          content_html?: string | null
          content_json?: Json | null
          content_text?: string | null
          content_url?: string | null
          created_at?: string | null
          difficulty_contribution?: string | null
          display_order?: number | null
          id?: string
          pack_id?: string
          resource_type?: string
          source_label?: string
          word_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "resource_items_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "resource_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_packs: {
        Row: {
          created_at: string | null
          educational_tier: string | null
          exam_board: string | null
          example_paper_url: string | null
          file_processed_at: string | null
          id: string
          learned_patterns: Json | null
          pack_type: string
          processing_error: string | null
          source_file_url: string | null
          status: string | null
          subject_id: string
          title: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          example_paper_url?: string | null
          file_processed_at?: string | null
          id?: string
          learned_patterns?: Json | null
          pack_type: string
          processing_error?: string | null
          source_file_url?: string | null
          status?: string | null
          subject_id: string
          title: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          example_paper_url?: string | null
          file_processed_at?: string | null
          id?: string
          learned_patterns?: Json | null
          pack_type?: string
          processing_error?: string | null
          source_file_url?: string | null
          status?: string | null
          subject_id?: string
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      revision_goals: {
        Row: {
          auto_schedule: boolean | null
          confidence_level: number | null
          created_at: string
          current_percentage: number | null
          custom_goal_text: string | null
          deadline: string | null
          effort_estimate: number | null
          goal_type: string
          id: string
          schedule_status: string | null
          scheduled_tasks_count: number | null
          subject: string
          subject_color: string | null
          subject_id: string | null
          target_exams: number
          target_metric: Json | null
          target_percentage: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_schedule?: boolean | null
          confidence_level?: number | null
          created_at?: string
          current_percentage?: number | null
          custom_goal_text?: string | null
          deadline?: string | null
          effort_estimate?: number | null
          goal_type: string
          id?: string
          schedule_status?: string | null
          scheduled_tasks_count?: number | null
          subject: string
          subject_color?: string | null
          subject_id?: string | null
          target_exams?: number
          target_metric?: Json | null
          target_percentage?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_schedule?: boolean | null
          confidence_level?: number | null
          created_at?: string
          current_percentage?: number | null
          custom_goal_text?: string | null
          deadline?: string | null
          effort_estimate?: number | null
          goal_type?: string
          id?: string
          schedule_status?: string | null
          scheduled_tasks_count?: number | null
          subject?: string
          subject_color?: string | null
          subject_id?: string | null
          target_exams?: number
          target_metric?: Json | null
          target_percentage?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "revision_goals_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      revision_tasks: {
        Row: {
          archived_at: string | null
          assigned_to: string | null
          auto_rescheduled: boolean | null
          confidence_after: number | null
          confidence_before: number | null
          created_at: string
          created_by: string | null
          date: string
          day: string
          due_date: string | null
          duration: number | null
          exam_id: string | null
          exam_title: string | null
          focus_session_duration: number | null
          focus_session_started_at: string | null
          focus_topic: string | null
          generated_from_goal_id: string | null
          id: string
          idle_since: string | null
          is_auto_scheduled: boolean | null
          is_completed: boolean
          is_private: boolean | null
          is_teacher_assigned: boolean | null
          last_modified_at: string | null
          linked_practice_set_id: string | null
          missed_count: number | null
          next_review_date: string | null
          parent_task_id: string | null
          priority: string | null
          progress_percentage: number | null
          reminder_days_before: number | null
          spaced_profile: Json | null
          status: string | null
          subject: string
          subject_color: string
          target_score: number | null
          time: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          assigned_to?: string | null
          auto_rescheduled?: boolean | null
          confidence_after?: number | null
          confidence_before?: number | null
          created_at?: string
          created_by?: string | null
          date: string
          day: string
          due_date?: string | null
          duration?: number | null
          exam_id?: string | null
          exam_title?: string | null
          focus_session_duration?: number | null
          focus_session_started_at?: string | null
          focus_topic?: string | null
          generated_from_goal_id?: string | null
          id?: string
          idle_since?: string | null
          is_auto_scheduled?: boolean | null
          is_completed?: boolean
          is_private?: boolean | null
          is_teacher_assigned?: boolean | null
          last_modified_at?: string | null
          linked_practice_set_id?: string | null
          missed_count?: number | null
          next_review_date?: string | null
          parent_task_id?: string | null
          priority?: string | null
          progress_percentage?: number | null
          reminder_days_before?: number | null
          spaced_profile?: Json | null
          status?: string | null
          subject: string
          subject_color?: string
          target_score?: number | null
          time: string
          updated_at?: string
          user_id: string
        }
        Update: {
          archived_at?: string | null
          assigned_to?: string | null
          auto_rescheduled?: boolean | null
          confidence_after?: number | null
          confidence_before?: number | null
          created_at?: string
          created_by?: string | null
          date?: string
          day?: string
          due_date?: string | null
          duration?: number | null
          exam_id?: string | null
          exam_title?: string | null
          focus_session_duration?: number | null
          focus_session_started_at?: string | null
          focus_topic?: string | null
          generated_from_goal_id?: string | null
          id?: string
          idle_since?: string | null
          is_auto_scheduled?: boolean | null
          is_completed?: boolean
          is_private?: boolean | null
          is_teacher_assigned?: boolean | null
          last_modified_at?: string | null
          linked_practice_set_id?: string | null
          missed_count?: number | null
          next_review_date?: string | null
          parent_task_id?: string | null
          priority?: string | null
          progress_percentage?: number | null
          reminder_days_before?: number | null
          spaced_profile?: Json | null
          status?: string | null
          subject?: string
          subject_color?: string
          target_score?: number | null
          time?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "revision_tasks_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_tasks_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
          {
            foreignKeyName: "revision_tasks_generated_from_goal_id_fkey"
            columns: ["generated_from_goal_id"]
            isOneToOne: false
            referencedRelation: "revision_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_tasks_linked_practice_set_id_fkey"
            columns: ["linked_practice_set_id"]
            isOneToOne: false
            referencedRelation: "practice_question_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_tasks_parent_task_id_fkey"
            columns: ["parent_task_id"]
            isOneToOne: false
            referencedRelation: "revision_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      schools: {
        Row: {
          country: string | null
          created_at: string
          domain: string | null
          id: string
          is_active: boolean
          license_end_date: string | null
          license_start_date: string | null
          license_type: string | null
          max_students: number | null
          max_teachers: number | null
          name: string
          region: string | null
          settings: Json | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          domain?: string | null
          id?: string
          is_active?: boolean
          license_end_date?: string | null
          license_start_date?: string | null
          license_type?: string | null
          max_students?: number | null
          max_teachers?: number | null
          name: string
          region?: string | null
          settings?: Json | null
          updated_at?: string
        }
        Update: {
          country?: string | null
          created_at?: string
          domain?: string | null
          id?: string
          is_active?: boolean
          license_end_date?: string | null
          license_start_date?: string | null
          license_type?: string | null
          max_students?: number | null
          max_teachers?: number | null
          name?: string
          region?: string | null
          settings?: Json | null
          updated_at?: string
        }
        Relationships: []
      }
      session_feedback: {
        Row: {
          confidence_rating: number
          created_at: string | null
          id: string
          notes: string | null
          task_id: string
          understood: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confidence_rating: number
          created_at?: string | null
          id?: string
          notes?: string | null
          task_id: string
          understood?: boolean
          user_id: string
        }
        Update: {
          confidence_rating?: number
          created_at?: string | null
          id?: string
          notes?: string | null
          task_id?: string
          understood?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_feedback_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "revision_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      student_answers: {
        Row: {
          answer_format: string | null
          answer_latex: string | null
          answer_text: string | null
          exam_id: string
          feedback: string | null
          flagged_at: string | null
          id: string
          is_correct: boolean | null
          is_flagged: boolean | null
          mark_points: Json | null
          question_id: string
          score: number | null
          self_assessed: boolean | null
          student_id: string
          submitted_at: string
          table_answers: Json | null
        }
        ComputedFields: never
        Insert: {
          answer_format?: string | null
          answer_latex?: string | null
          answer_text?: string | null
          exam_id: string
          feedback?: string | null
          flagged_at?: string | null
          id?: string
          is_correct?: boolean | null
          is_flagged?: boolean | null
          mark_points?: Json | null
          question_id: string
          score?: number | null
          self_assessed?: boolean | null
          student_id: string
          submitted_at?: string
          table_answers?: Json | null
        }
        Update: {
          answer_format?: string | null
          answer_latex?: string | null
          answer_text?: string | null
          exam_id?: string
          feedback?: string | null
          flagged_at?: string | null
          id?: string
          is_correct?: boolean | null
          is_flagged?: boolean | null
          mark_points?: Json | null
          question_id?: string
          score?: number | null
          self_assessed?: boolean | null
          student_id?: string
          submitted_at?: string
          table_answers?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "student_answers_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_answers_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
          {
            foreignKeyName: "student_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "exam_question_metadata"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "exam_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      student_cache_slots: {
        Row: {
          base_cache_key: string
          id: string
          last_slot_used: number | null
          slots_exhausted: boolean | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          base_cache_key: string
          id?: string
          last_slot_used?: number | null
          slots_exhausted?: boolean | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          base_cache_key?: string
          id?: string
          last_slot_used?: number | null
          slots_exhausted?: boolean | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      student_groups: {
        Row: {
          capacity: number | null
          created_at: string
          description: string | null
          id: string
          invite_code: string | null
          is_active: boolean
          is_suggested: boolean | null
          name: string
          settings: Json | null
          subjects_covered: Json | null
          tutor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capacity?: number | null
          created_at?: string
          description?: string | null
          id?: string
          invite_code?: string | null
          is_active?: boolean
          is_suggested?: boolean | null
          name: string
          settings?: Json | null
          subjects_covered?: Json | null
          tutor_id: string
          updated_at?: string
        }
        Update: {
          capacity?: number | null
          created_at?: string
          description?: string | null
          id?: string
          invite_code?: string | null
          is_active?: boolean
          is_suggested?: boolean | null
          name?: string
          settings?: Json | null
          subjects_covered?: Json | null
          tutor_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      subject_exam_profiles: {
        Row: {
          assessment_tier: string | null
          calculator_policy: string | null
          created_at: string
          difficulty_progression: string | null
          educational_tier: string | null
          exam_board: string | null
          extended_marks: number | null
          id: string
          include_extended: boolean | null
          include_graphs: boolean
          include_tables: boolean
          mark_distribution: Json | null
          max_parts_per_question: number | null
          mcq_count: number | null
          mcq_options_count: number
          mcq_position: string | null
          paper_blueprint: Json | null
          parent_question_count: number | null
          profile_name: string
          profile_template: Json | null
          question_count: number
          question_structure: string | null
          structure_preset: string | null
          studied_texts: Json | null
          subject_name: string
          time_limit_minutes: number | null
          topics: string[]
          updated_at: string
          user_id: string
          written_question_count: number | null
        }
        ComputedFields: never
        Insert: {
          assessment_tier?: string | null
          calculator_policy?: string | null
          created_at?: string
          difficulty_progression?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          extended_marks?: number | null
          id?: string
          include_extended?: boolean | null
          include_graphs?: boolean
          include_tables?: boolean
          mark_distribution?: Json | null
          max_parts_per_question?: number | null
          mcq_count?: number | null
          mcq_options_count?: number
          mcq_position?: string | null
          paper_blueprint?: Json | null
          parent_question_count?: number | null
          profile_name: string
          profile_template?: Json | null
          question_count?: number
          question_structure?: string | null
          structure_preset?: string | null
          studied_texts?: Json | null
          subject_name: string
          time_limit_minutes?: number | null
          topics?: string[]
          updated_at?: string
          user_id: string
          written_question_count?: number | null
        }
        Update: {
          assessment_tier?: string | null
          calculator_policy?: string | null
          created_at?: string
          difficulty_progression?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          extended_marks?: number | null
          id?: string
          include_extended?: boolean | null
          include_graphs?: boolean
          include_tables?: boolean
          mark_distribution?: Json | null
          max_parts_per_question?: number | null
          mcq_count?: number | null
          mcq_options_count?: number
          mcq_position?: string | null
          paper_blueprint?: Json | null
          parent_question_count?: number | null
          profile_name?: string
          profile_template?: Json | null
          question_count?: number
          question_structure?: string | null
          structure_preset?: string | null
          studied_texts?: Json | null
          subject_name?: string
          time_limit_minutes?: number | null
          topics?: string[]
          updated_at?: string
          user_id?: string
          written_question_count?: number | null
        }
        Relationships: []
      }
      subject_master_topics: {
        Row: {
          created_at: string
          id: string
          subject_name: string
          topic: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          subject_name: string
          topic: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          subject_name?: string
          topic?: string
          user_id?: string
        }
        Relationships: []
      }
      subject_subtopics: {
        Row: {
          created_at: string | null
          educational_tier: string | null
          exam_board: string | null
          id: string
          is_user_added: boolean | null
          subject: string
          subtopic: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          id?: string
          is_user_added?: boolean | null
          subject: string
          subtopic: string
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          id?: string
          is_user_added?: boolean | null
          subject?: string
          subtopic?: string
          user_id?: string | null
        }
        Relationships: []
      }
      subjects: {
        Row: {
          category: string
          common_topics: Json | null
          created_at: string | null
          default_exam_types: Json | null
          default_spaced_profile: Json | null
          icon_name: string | null
          id: string
          is_active: boolean | null
          name: string
          slug: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          common_topics?: Json | null
          created_at?: string | null
          default_exam_types?: Json | null
          default_spaced_profile?: Json | null
          icon_name?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          slug: string
          updated_at?: string | null
        }
        Update: {
          category?: string
          common_topics?: Json | null
          created_at?: string | null
          default_exam_types?: Json | null
          default_spaced_profile?: Json | null
          icon_name?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          slug?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      teacher_verifications: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          rejection_reason: string | null
          school_id: string
          status: string
          teacher_id: string
          updated_at: string
          verification_method: string | null
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          rejection_reason?: string | null
          school_id: string
          status?: string
          teacher_id: string
          updated_at?: string
          verification_method?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          rejection_reason?: string | null
          school_id?: string
          status?: string
          teacher_id?: string
          updated_at?: string
          verification_method?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "teacher_verifications_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_aliases: {
        Row: {
          alias: string
          canonical_topic: string
          created_at: string | null
          id: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          canonical_topic: string
          created_at?: string | null
          id?: string
          subject?: string | null
        }
        Update: {
          alias?: string
          canonical_topic?: string
          created_at?: string | null
          id?: string
          subject?: string | null
        }
        Relationships: []
      }
      tutor_manual_exams: {
        Row: {
          created_at: string
          educational_tier: string | null
          estimated_minutes: number | null
          id: string
          marking_preference: string
          question_ids: string[]
          status: string
          subject_color: string | null
          subject_name: string
          title: string
          total_marks: number | null
          tutor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          educational_tier?: string | null
          estimated_minutes?: number | null
          id?: string
          marking_preference?: string
          question_ids?: string[]
          status?: string
          subject_color?: string | null
          subject_name: string
          title: string
          total_marks?: number | null
          tutor_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          educational_tier?: string | null
          estimated_minutes?: number | null
          id?: string
          marking_preference?: string
          question_ids?: string[]
          status?: string
          subject_color?: string | null
          subject_name?: string
          title?: string
          total_marks?: number | null
          tutor_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      tutor_profiles: {
        Row: {
          availability: Json | null
          bio: string | null
          boards_taught: string[] | null
          created_at: string | null
          custom_region: string | null
          id: string
          levels_taught: string[] | null
          onboarding_completed: boolean | null
          preferred_group_size: number | null
          student_count_estimate: number | null
          subjects_taught: Json | null
          teaching_mode: string | null
          teaching_region: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          availability?: Json | null
          bio?: string | null
          boards_taught?: string[] | null
          created_at?: string | null
          custom_region?: string | null
          id?: string
          levels_taught?: string[] | null
          onboarding_completed?: boolean | null
          preferred_group_size?: number | null
          student_count_estimate?: number | null
          subjects_taught?: Json | null
          teaching_mode?: string | null
          teaching_region?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          availability?: Json | null
          bio?: string | null
          boards_taught?: string[] | null
          created_at?: string | null
          custom_region?: string | null
          id?: string
          levels_taught?: string[] | null
          onboarding_completed?: boolean | null
          preferred_group_size?: number | null
          student_count_estimate?: number | null
          subjects_taught?: Json | null
          teaching_mode?: string | null
          teaching_region?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      tutor_question_bank: {
        Row: {
          created_at: string
          estimated_minutes: number | null
          expected_answer: string | null
          id: string
          marking_preference: string
          max_marks: number
          metadata: Json | null
          options: Json | null
          question_text: string
          question_type: string
          subject_name: string
          topic_tag: string | null
          tutor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          estimated_minutes?: number | null
          expected_answer?: string | null
          id?: string
          marking_preference?: string
          max_marks?: number
          metadata?: Json | null
          options?: Json | null
          question_text: string
          question_type?: string
          subject_name: string
          topic_tag?: string | null
          tutor_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          estimated_minutes?: number | null
          expected_answer?: string | null
          id?: string
          marking_preference?: string
          max_marks?: number
          metadata?: Json | null
          options?: Json | null
          question_text?: string
          question_type?: string
          subject_name?: string
          topic_tag?: string | null
          tutor_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_custom_topics: {
        Row: {
          created_at: string
          subject_name: string
          topic: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          subject_name: string
          topic: string
          user_id: string
        }
        Update: {
          created_at?: string
          subject_name?: string
          topic?: string
          user_id?: string
        }
        Relationships: []
      }
      user_onboarding_status: {
        Row: {
          completed_at: string | null
          created_at: string | null
          goals_completed: boolean | null
          id: string
          last_step: string | null
          profile_completed: boolean | null
          role: string
          subjects_completed: boolean | null
          tutor_profile_completed: boolean | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          goals_completed?: boolean | null
          id?: string
          last_step?: string | null
          profile_completed?: boolean | null
          role: string
          subjects_completed?: boolean | null
          tutor_profile_completed?: boolean | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          goals_completed?: boolean | null
          id?: string
          last_step?: string | null
          profile_completed?: boolean | null
          role?: string
          subjects_completed?: boolean | null
          tutor_profile_completed?: boolean | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_preferences: {
        Row: {
          accent_color: string | null
          ai_feedback_detail: string | null
          beta_features_enabled: boolean | null
          confirm_resolve_feedback: boolean | null
          created_at: string | null
          curriculum_region: string | null
          display_name: string | null
          email_notifications: boolean | null
          enable_ai_suggestions: boolean | null
          font_size: string | null
          high_contrast_mode: boolean | null
          home_subject_order: Json | null
          id: string
          in_app_notifications: boolean | null
          language: string | null
          preferred_educational_level: string | null
          preferred_exam_board: string | null
          push_notifications: boolean | null
          save_revision_history: boolean | null
          theme_mode: string | null
          timezone: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          ai_feedback_detail?: string | null
          beta_features_enabled?: boolean | null
          confirm_resolve_feedback?: boolean | null
          created_at?: string | null
          curriculum_region?: string | null
          display_name?: string | null
          email_notifications?: boolean | null
          enable_ai_suggestions?: boolean | null
          font_size?: string | null
          high_contrast_mode?: boolean | null
          home_subject_order?: Json | null
          id?: string
          in_app_notifications?: boolean | null
          language?: string | null
          preferred_educational_level?: string | null
          preferred_exam_board?: string | null
          push_notifications?: boolean | null
          save_revision_history?: boolean | null
          theme_mode?: string | null
          timezone?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          accent_color?: string | null
          ai_feedback_detail?: string | null
          beta_features_enabled?: boolean | null
          confirm_resolve_feedback?: boolean | null
          created_at?: string | null
          curriculum_region?: string | null
          display_name?: string | null
          email_notifications?: boolean | null
          enable_ai_suggestions?: boolean | null
          font_size?: string | null
          high_contrast_mode?: boolean | null
          home_subject_order?: Json | null
          id?: string
          in_app_notifications?: boolean | null
          language?: string | null
          preferred_educational_level?: string | null
          preferred_exam_board?: string | null
          push_notifications?: boolean | null
          save_revision_history?: boolean | null
          theme_mode?: string | null
          timezone?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          avatar_url: string | null
          country: string | null
          created_at: string
          date_of_birth: string | null
          display_name: string | null
          first_name: string | null
          id: string
          last_name: string | null
          phone_number: string | null
          student_code: string | null
          timezone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          display_name?: string | null
          first_name?: string | null
          id: string
          last_name?: string | null
          phone_number?: string | null
          student_code?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          display_name?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          phone_number?: string | null
          student_code?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          metadata: Json | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          metadata?: Json | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          metadata?: Json | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_sessions: {
        Row: {
          created_at: string | null
          device_name: string | null
          device_type: string | null
          id: string
          ip_address: unknown
          last_active: string | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          ip_address?: unknown
          last_active?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          ip_address?: unknown
          last_active?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_streaks: {
        Row: {
          created_at: string | null
          current_streak: number
          id: string
          last_exam_submitted_at: string | null
          longest_streak: number
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          current_streak?: number
          id?: string
          last_exam_submitted_at?: string | null
          longest_streak?: number
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          current_streak?: number
          id?: string
          last_exam_submitted_at?: string | null
          longest_streak?: number
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_subjects: {
        Row: {
          created_at: string
          curriculum_tag: string | null
          custom_name: string | null
          educational_tier: string | null
          exam_board: string | null
          id: string
          is_custom: boolean | null
          previous_names: string[]
          proficiency_estimate: number | null
          setup_pending: boolean
          subject_category: string | null
          subject_color: string
          subject_icon: string | null
          subject_id: string | null
          subject_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          curriculum_tag?: string | null
          custom_name?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          id?: string
          is_custom?: boolean | null
          previous_names?: string[]
          proficiency_estimate?: number | null
          setup_pending?: boolean
          subject_category?: string | null
          subject_color?: string
          subject_icon?: string | null
          subject_id?: string | null
          subject_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          curriculum_tag?: string | null
          custom_name?: string | null
          educational_tier?: string | null
          exam_board?: string | null
          id?: string
          is_custom?: boolean | null
          previous_names?: string[]
          proficiency_estimate?: number | null
          setup_pending?: boolean
          subject_category?: string | null
          subject_color?: string
          subject_icon?: string | null
          subject_id?: string | null
          subject_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_subjects_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_subject_stats: {
        Row: {
          blocks_count: number
          created_at: string | null
          id: string
          subject: string
          subject_color: string
          total_minutes: number
          updated_at: string | null
          user_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          blocks_count?: number
          created_at?: string | null
          id?: string
          subject: string
          subject_color?: string
          total_minutes?: number
          updated_at?: string | null
          user_id: string
          week_start: string
        }
        Update: {
          blocks_count?: number
          created_at?: string | null
          id?: string
          subject?: string
          subject_color?: string
          total_minutes?: number
          updated_at?: string | null
          user_id?: string
          week_start?: string
        }
        Relationships: []
      }
    }
    Views: {
      ai_usage_summary: {
        Row: {
          cache_hit_rate_pct: number | null
          cache_hits: number | null
          call_count: number | null
          feature_name: string | null
          month: string | null
          total_tokens: number | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      exam_question_metadata: {
        Row: {
          exam_id: string | null
          id: string | null
          marks: number | null
          question_number: string | null
        }
        ComputedFields: never
        Insert: {
          exam_id?: string | null
          id?: string | null
          marks?: number | null
          question_number?: string | null
        }
        Update: {
          exam_id?: string | null
          id?: string | null
          marks?: number | null
          question_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      exam_submission_metadata: {
        Row: {
          exam_id: string | null
          exam_started_at: string | null
          id: string | null
          last_accessed_at: string | null
          marking_method: string | null
          status: string | null
          student_id: string | null
          submitted_at: string | null
          time_remaining_seconds: number | null
          time_taken_seconds: number | null
          total_marks: number | null
          total_score: number | null
        }
        ComputedFields: never
        Insert: {
          exam_id?: string | null
          exam_started_at?: string | null
          id?: string | null
          last_accessed_at?: string | null
          marking_method?: string | null
          status?: string | null
          student_id?: string | null
          submitted_at?: string | null
          time_remaining_seconds?: number | null
          time_taken_seconds?: number | null
          total_marks?: never
          total_score?: never
        }
        Update: {
          exam_id?: string | null
          exam_started_at?: string | null
          id?: string | null
          last_accessed_at?: string | null
          marking_method?: string | null
          status?: string | null
          student_id?: string | null
          submitted_at?: string | null
          time_remaining_seconds?: number | null
          time_taken_seconds?: number | null
          total_marks?: never
          total_score?: never
        }
        Relationships: [
          {
            foreignKeyName: "exam_submissions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_submissions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "student_exam_progress"
            referencedColumns: ["exam_id"]
          },
        ]
      }
      student_exam_progress: {
        Row: {
          answered_count: number | null
          exam_id: string | null
          question_count: number | null
          student_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      student_profiles_safe: {
        Row: {
          avatar_url: string | null
          created_at: string | null
          display_name: string | null
          first_name: string | null
          id: string | null
          last_name: string | null
          student_code: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string | null
          display_name?: string | null
          first_name?: string | null
          id?: string | null
          last_name?: string | null
          student_code?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string | null
          display_name?: string | null
          first_name?: string | null
          id?: string | null
          last_name?: string | null
          student_code?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      acquire_profile_builder_job: {
        Args: { p_owner: string; p_request: string }
        Returns: Json
      }
      begin_exam_submission: {
        Args: {
          p_exam_id: string
          p_expected_choice_revision: number
          p_method: string
          p_time_taken: number
          p_user_id: string
        }
        Returns: Json
      }
      begin_flagged_exam_submission: {
        Args: {
          p_exam_id: string
          p_expected_choice_revision: number
          p_flags: string[]
          p_method: string
          p_time_taken: number
          p_user_id: string
        }
        Returns: Json
      }
      begin_profile_builder_job_call: {
        Args: {
          p_owner: string
          p_request: string
          p_revision: number
          p_token: string
        }
        Returns: undefined
      }
      cached_profile_builder_source: {
        Args: { p_owner: string; p_source_key: string }
        Returns: Json
      }
      can_read_exam_solutions: { Args: { p_exam_id: string }; Returns: boolean }
      claim_exam_marking: {
        Args: { p_exam_id: string; p_time_taken: number; p_user_id: string }
        Returns: Json
      }
      claim_exam_responses:
        | {
            Args: { p_exam_id: string; p_time_taken: number; p_user_id: string }
            Returns: Json
          }
        | {
            Args: {
              p_exam_id: string
              p_expected_choice_revision: number
              p_time_taken: number
              p_user_id: string
            }
            Returns: Json
          }
      claim_practice_response: {
        Args: {
          p_contract_id: string
          p_expected_revision: number
          p_user_id: string
        }
        Returns: Json
      }
      claim_profile_builder_request: {
        Args: { p_hash: string; p_owner: string; p_request: string }
        Returns: Json
      }
      commit_generated_responses: {
        Args: {
          p_context: Json
          p_parent_id: string
          p_rows: Json
          p_source: string
          p_user_id: string
        }
        Returns: Json
      }
      commit_profile_builder_job: {
        Args: {
          p_checkpoint: Json
          p_elapsed_ms: number
          p_owner: string
          p_proposal?: Json
          p_request: string
          p_revision: number
          p_stage: string
          p_token: string
        }
        Returns: Json
      }
      complete_exam_submission: {
        Args: {
          p_exam_id: string
          p_is_late: boolean
          p_language_feedback: string
          p_language_score: number
          p_results: Json
          p_self_revision: number
          p_token: string
          p_user_id: string
        }
        Returns: Json
      }
      create_deadline_change_notifications: {
        Args: {
          p_exam_id: string
          p_exam_title: string
          p_new_deadline: string
        }
        Returns: string[]
      }
      create_group_announcement_notifications: {
        Args: {
          p_action_data?: Json
          p_body: string
          p_group_id: string
          p_title: string
          p_type: string
        }
        Returns: string[]
      }
      create_notification: {
        Args: {
          p_body: string
          p_link_url?: string
          p_metadata?: Json
          p_recipient_role?: string
          p_source_role?: string
          p_source_user_id?: string
          p_title: string
          p_type: string
          p_user_id: string
        }
        Returns: string
      }
      create_profile_builder_job: {
        Args: {
          p_checkpoint: Json
          p_elapsed_ms: number
          p_hash: string
          p_owner: string
          p_request: string
          p_source_key: string
          p_stage: string
        }
        Returns: Json
      }
      create_student_notification: {
        Args: {
          p_action_data?: Json
          p_body: string
          p_student_id: string
          p_title: string
          p_type: string
        }
        Returns: string
      }
      delete_subject_or_profile: {
        Args: {
          p_delete_linked?: boolean
          p_id: string
          p_kind: string
          p_name: string
        }
        Returns: Json
      }
      ensure_school: {
        Args: { p_domain?: string; p_name: string }
        Returns: string
      }
      exam_access_info: {
        Args: { p_exam_id: string; p_user_id?: string }
        Returns: Json
      }
      exam_choice_snapshot: {
        Args: { p_exam_id: string; p_selected_parent_ids: string[] }
        Returns: Json
      }
      examly_credit_action: {
        Args: {
          p_action: string
          p_attempt: string
          p_key: string
          p_status: string
          p_user: string
        }
        Returns: undefined
      }
      examly_credit_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      examly_qa_enabled: { Args: { capability: string }; Returns: boolean }
      fail_exam_marking: {
        Args: { p_exam_id: string; p_token: string; p_user_id: string }
        Returns: undefined
      }
      fail_practice_response: {
        Args: { p_contract_id: string; p_token: string; p_user_id: string }
        Returns: undefined
      }
      finish_exam_marking: {
        Args: {
          p_exam_id: string
          p_is_late: boolean
          p_results: Json
          p_token: string
          p_user_id: string
        }
        Returns: Json
      }
      finish_exam_responses: {
        Args: {
          p_exam_id: string
          p_is_late: boolean
          p_results: Json
          p_token: string
          p_user_id: string
        }
        Returns: Json
      }
      finish_google_signup: { Args: { p_role: string }; Returns: boolean }
      finish_language_assessment: {
        Args: {
          p_exam_id: string
          p_is_late: boolean
          p_language_feedback: string
          p_language_score: number
          p_results: Json
          p_token: string
          p_user_id: string
        }
        Returns: Json
      }
      finish_practice_response: {
        Args: {
          p_contract_id: string
          p_result: Json
          p_token: string
          p_user_id: string
        }
        Returns: Json
      }
      finish_profile_builder_job_call: {
        Args: {
          p_checkpoint: Json
          p_elapsed_ms: number
          p_owner: string
          p_proposal?: Json
          p_request: string
          p_revision: number
          p_stage: string
          p_token: string
          p_usage: Json
        }
        Returns: Json
      }
      generate_student_code: {
        Args: { p_first_name: string; p_last_name: string }
        Returns: string
      }
      get_user_roles: {
        Args: { _user_id: string }
        Returns: {
          is_primary: boolean
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      has_practice_response_contract: {
        Args: { p_question_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_group_member: {
        Args: { _group_id: string; _student_id: string }
        Returns: boolean
      }
      is_group_tutor: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      mark_report_inbox: { Args: { p_open?: string }; Returns: Json }
      mark_report_scope: {
        Args: { p_submission: string; p_version: string }
        Returns: {
          exam: string
          student: string
          teacher: string
        }[]
      }
      profile_builder_job_json: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["profile_builder_jobs"]["Row"],
            Database["public"]["Tables"]["profile_builder_jobs"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      publish_exam_question_choices: {
        Args: {
          p_context: Json
          p_exam_id: string
          p_insert_figures: Json
          p_rows: Json
          p_user_id: string
        }
        Returns: Json
      }
      read_profile_builder_job: {
        Args: { p_owner: string; p_request: string }
        Returns: Json
      }
      record_profile_builder_call: {
        Args: { p_owner: string; p_request: string }
        Returns: undefined
      }
      record_profile_builder_usage: {
        Args: { p_owner: string; p_request: string; p_usage: Json }
        Returns: undefined
      }
      rename_home_subject: {
        Args: {
          p_board: string
          p_colour: string
          p_icon: string
          p_id: string
          p_name: string
          p_old: string
        }
        Returns: undefined
      }
      reportable_questions: {
        Args: { p_submission: string }
        Returns: string[]
      }
      reserve_ai_request: {
        Args: {
          p_burst_limit: number
          p_burst_minutes: number
          p_daily_limit: number
          p_feature: string
          p_user_id: string
        }
        Returns: Json
      }
      reserve_profile_builder_job: {
        Args: {
          p_owner: string
          p_request: string
          p_revision: number
          p_token: string
        }
        Returns: undefined
      }
      review_assignments: {
        Args: { p_exam_id: string; p_user_id: string }
        Returns: {
          assigned_by: string
          assignment_type: string
          class_name: string | null
          created_at: string
          deadline: string | null
          exam_id: string
          id: string
          is_active: boolean
          is_grades_released: boolean
          marks_release_date: string | null
          marks_visibility: string | null
          metadata: Json | null
          release_date: string | null
          target_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "exam_assignments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      save_builder_profile: {
        Args: {
          p_context: Json
          p_name: string
          p_owner: string
          p_profile: string
          p_proposal?: string
          p_settings: Json
        }
        Returns: Json
      }
      save_curriculum_change: {
        Args: { p_clear: Json; p_values: Json }
        Returns: undefined
      }
      save_exam_flag: {
        Args: { p_exam_id: string; p_flag: boolean; p_question_id: string }
        Returns: undefined
      }
      save_exam_progress_secure: {
        Args: { p_exam_id: string; p_remaining?: number; p_user_id: string }
        Returns: undefined
      }
      save_exam_question_choices: {
        Args: {
          p_exam_id: string
          p_expected_revision: number
          p_selected_parent_ids: string[]
          p_user_id: string
        }
        Returns: Json
      }
      save_question_response_draft: {
        Args: {
          p_contract_id: string
          p_expected_revision: number
          p_request_id: string
          p_response: Json
          p_user_id: string
        }
        Returns: Json
      }
      save_self_marks: {
        Args: {
          p_exam_id: string
          p_marks: Json
          p_revision: number
          p_user_id: string
        }
        Returns: Json
      }
      save_setup_subjects: {
        Args: { p_finish: boolean; p_role: string; p_subjects: Json }
        Returns: undefined
      }
      student_mark_reports: {
        Args: {
          p_action: string
          p_exam: string
          p_note?: string
          p_question?: string
          p_request?: string
          p_revision?: number
          p_session: string
          p_version: string
        }
        Returns: Json
      }
      user_owns_exam: {
        Args: { _exam_id: string; _user_id: string }
        Returns: boolean
      }
      validate_invite_code: {
        Args: { p_code: string }
        Returns: {
          capacity: number
          description: string
          group_id: string
          group_name: string
          member_count: number
          settings: Json
          subjects_covered: Json
          tutor_display_name: string
          tutor_id: string
        }[]
      }
    }
    Enums: {
      app_role: "student" | "teacher" | "tutor" | "admin"
      exam_status:
        | "draft"
        | "analyzing"
        | "ready"
        | "published"
        | "in-progress"
        | "completed"
        | "archived"
      exam_type: "uploaded" | "generated"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["student", "teacher", "tutor", "admin"],
      exam_status: [
        "draft",
        "analyzing",
        "ready",
        "published",
        "in-progress",
        "completed",
        "archived",
      ],
      exam_type: ["uploaded", "generated"],
    },
  },
} as const
