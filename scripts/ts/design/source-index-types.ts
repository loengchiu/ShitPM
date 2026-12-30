/**
 * 材料资产索引共享类型叶模块（单向被 core / render 导入，杜绝循环依赖）。
 */

export interface SourceSegment {
  readonly title: string;
  readonly topic: string;
  readonly line_start: number;
  readonly line_end: number;
  readonly heading_level: number | null;
  readonly keywords: readonly string[];
  readonly characters: number;
  readonly tokens: number;
}

export interface SourceRecord {
  readonly source_id: string;
  readonly path: string;
  readonly absolute_path: string;
  readonly sha256: string;
  readonly characters: number;
  readonly lines: number;
  readonly tokens: number;
  readonly segments: readonly SourceSegment[];
}

export interface SourceManifest {
  readonly version: 1;
  readonly kind: "project-materials";
  readonly generated_at: string;
  readonly project_root: string;
  readonly material_revision: string;
  readonly source_count: number;
  readonly sources: readonly Omit<SourceRecord, "segments">[];
}

export interface SourceIndex {
  readonly version: 2;
  readonly kind: "project-material-index";
  readonly generated_at: string;
  readonly project_root: string;
  readonly material_revision: string;
  readonly file_count: number;
  readonly files: readonly SourceRecord[];
}

export interface SourceChangeSummary {
  readonly reused_sources: readonly string[];
  readonly changed_sources: readonly string[];
  readonly added_sources: readonly string[];
  readonly removed_sources: readonly string[];
  readonly material_changed: boolean;
  readonly unchanged: boolean;
}

export interface SourceRunResult extends SourceChangeSummary {
  readonly materials_dir: string;
  readonly manifest: string;
  readonly index: string;
  readonly run: string;
  readonly version: 1;
  readonly run_id: string;
  readonly kind: "project-material-preparation";
  readonly generated_at: string;
  readonly material_revision: string;
  readonly status: "reused" | "updated" | "created";
  readonly assets_reused: boolean;
  readonly duration_ms: number;
}
