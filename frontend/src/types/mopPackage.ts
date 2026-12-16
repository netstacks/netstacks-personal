// MOP Package Export/Import Types

import type { NsoStepFields } from './change';

export interface MopPackageStep extends NsoStepFields {
  /** Exported plan step id — lets an NSO rollback find its target after import. */
  id?: string;
  order: number;
  step_type: string;
  command: string;
  description?: string;
  expected_output?: string;

  // Execution source routing
  execution_source?: 'cli' | 'quick_action' | 'script' | 'nso';
  quick_action_id?: string;
  quick_action_variables?: Record<string, string>;
  script_id?: string;
  script_args?: Record<string, unknown>;
  paired_step_id?: string;
  output_format?: 'text' | 'json';

  // NSO editor state (server and device mapping are never exported)
  nso_path?: string;
  nso_keys?: string[];
  nso_operation?: 'create' | 'replace' | 'delete' | 'merge';
  nso_body?: string;
  nso_body_format?: 'json' | 'xml';

  // Device targeting
  device_scope?: 'all' | 'specific';
  device_ids?: string[];
}

export interface MopPackageDocument {
  name: string;
  content_type: string;
  content: string;
}

export interface MopPackageProcedure {
  name: string;
  description?: string;
  author: string;
  steps: MopPackageStep[];
  document?: MopPackageDocument;
}

export interface MopPackageLineage {
  revision: number;
  parent_id?: string | null;
  forked_from?: string | null;
}

export interface MopPackageReview {
  status?: string | null;
  reviewers: string[];
  approved_by?: string | null;
  comments: string[];
}

export interface MopPackageMetadata {
  tags: string[];
  risk_level?: string | null;
  platform_hints: string[];
  estimated_duration_minutes?: number | null;
  change_ticket?: string | null;
  lineage: MopPackageLineage;
  review: MopPackageReview;
  custom: Record<string, unknown>;
}

export interface MopPackageExecutionDefaults {
  control_mode?: 'manual' | 'auto_run' | 'ai_pilot';
  on_failure?: 'pause' | 'rollback' | 'continue';
  pause_after_pre_checks?: boolean;
  pause_after_changes?: boolean;
  ai_analysis_prompt?: string;
  ai_rollback_policy?: string;
}

export interface MopPackage {
  format: string;
  version: string;
  exported_at: string;
  source: string;
  mop: MopPackageProcedure;
  metadata: MopPackageMetadata;
  execution_defaults?: MopPackageExecutionDefaults;
}

export interface MopImportResult {
  change_id: string;
  name: string;
  steps_imported: number;
  overrides_imported: number;
  document_created: boolean;
  warnings: string[];
}
