/**
 * 设计集清单（output/design/设计集清单.json）强类型加载与边界校验。
 */

import { existsSync } from "node:fs";
import { DESIGN_FILE_TYPES, type DesignFileType, type Result } from "../ir/ir-v2.ts";
import { isPlainRecord, readJsonFile } from "./fs-safe.ts";
import { resolveWithinRoot } from "./paths.ts";

export const DESIGN_MANIFEST_REL_POSIX = "output/design/设计集清单.json" as const;
export const DESIGN_ROOT_REL_POSIX = "output/design" as const;

export type ManifestErrorCode =
  | "manifest_missing"
  | "manifest_unreadable"
  | "manifest_invalid_json"
  | "manifest_invalid_shape"
  | "manifest_path_error";

export const DESIGN_FILE_STATUSES = ["active", "planned"] as const;
export type DesignFileStatus = (typeof DESIGN_FILE_STATUSES)[number];

export interface DesignManifestEntry {
  readonly id: string;
  readonly type: DesignFileType;
  readonly path: string;
  readonly module?: string | null;
  readonly title?: string | null;
  readonly depends_on?: readonly string[];
  readonly sha256?: string | null;
  readonly status?: DesignFileStatus;
  readonly wave?: string;
  readonly planned_note?: string;
}

export interface DesignManifest {
  readonly schema_version?: string;
  readonly files: readonly DesignManifestEntry[];
  readonly raw: Readonly<Record<string, unknown>>;
}

const DESIGN_FILE_TYPE_SET: ReadonlySet<string> = new Set(DESIGN_FILE_TYPES);

export function isDesignFileType(value: unknown): value is DesignFileType {
  return typeof value === "string" && DESIGN_FILE_TYPE_SET.has(value);
}

export function isDesignManifestEntry(value: unknown): value is DesignManifestEntry {
  if (!isPlainRecord(value)) {
    return false;
  }
  if (typeof value["id"] !== "string" || !value["id"].trim()) {
    return false;
  }
  if (!isDesignFileType(value["type"])) {
    return false;
  }
  if (typeof value["path"] !== "string" || !value["path"].trim()) {
    return false;
  }
  if (value["module"] !== undefined && value["module"] !== null && typeof value["module"] !== "string") {
    return false;
  }
  if (value["title"] !== undefined && value["title"] !== null && typeof value["title"] !== "string") {
    return false;
  }
  if (
    value["depends_on"] !== undefined &&
    (!Array.isArray(value["depends_on"]) ||
      !value["depends_on"].every((item) => typeof item === "string"))
  ) {
    return false;
  }
  const status = value["status"];
  if (status !== undefined && status !== "active" && status !== "planned") {
    return false;
  }
  if (status === "planned") {
    if (value["sha256"] !== undefined && value["sha256"] !== null && typeof value["sha256"] !== "string") {
      return false;
    }
  } else if (value["sha256"] !== undefined && typeof value["sha256"] !== "string") {
    return false;
  }
  if (value["wave"] !== undefined && typeof value["wave"] !== "string") {
    return false;
  }
  if (value["planned_note"] !== undefined && typeof value["planned_note"] !== "string") {
    return false;
  }
  return true;
}

/**
 * 严格只读加载并校验设计集清单。
 *
 * Fail-Closed：文件缺失、非法 UTF-8、损坏 JSON、非对象或 `files` 为空/含非法条目时返回错误。
 */
export function loadDesignManifest(
  projectRoot: string,
): Result<DesignManifest, ManifestErrorCode> {
  const pathCheck = resolveWithinRoot(projectRoot, DESIGN_MANIFEST_REL_POSIX);
  if (!pathCheck.ok) {
    return {
      ok: false,
      code: "manifest_path_error",
      message: `设计集清单路径异常：${pathCheck.message}`,
    };
  }
  const manifestPath = pathCheck.data.absolute;
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      code: "manifest_missing",
      message: `设计集清单不存在：${manifestPath}`,
    };
  }
  const jsonRes = readJsonFile(manifestPath);
  if (!jsonRes.ok) {
    return {
      ok: false,
      code: jsonRes.code === "invalid_json" ? "manifest_invalid_json" : "manifest_unreadable",
      message: `设计集清单无法解析：${jsonRes.message}`,
    };
  }
  if (!isPlainRecord(jsonRes.data)) {
    return {
      ok: false,
      code: "manifest_invalid_shape",
      message: `设计集清单根节点必须为 JSON 对象：${manifestPath}`,
    };
  }
  const filesRaw = jsonRes.data["files"];
  if (!Array.isArray(filesRaw) || filesRaw.length === 0) {
    return {
      ok: false,
      code: "manifest_invalid_shape",
      message: `设计集清单缺少有效的非空 files 数组：${manifestPath}`,
    };
  }
  const designRootCheck = resolveWithinRoot(projectRoot, DESIGN_ROOT_REL_POSIX);
  if (!designRootCheck.ok) {
    return {
      ok: false,
      code: "manifest_path_error",
      message: `设计目录路径异常：${designRootCheck.message}`,
    };
  }
  const entries: DesignManifestEntry[] = [];
  for (let i = 0; i < filesRaw.length; i += 1) {
    const item = filesRaw[i];
    if (!isDesignManifestEntry(item)) {
      return {
        ok: false,
        code: "manifest_invalid_shape",
        message: `设计集清单 files[${i}] 条目结构无效（需要非空 id、合法 type 与非空 path）`,
      };
    }
    const entryPathCheck = resolveWithinRoot(designRootCheck.data.absolute, item.path);
    if (!entryPathCheck.ok) {
      return {
        ok: false,
        code: "manifest_path_error",
        message: `设计集清单 files[${i}] 路径越界或非法：${entryPathCheck.message}`,
      };
    }
    entries.push(item);
  }
  const schemaVersion = jsonRes.data["schema_version"];
  return {
    ok: true,
    data: {
      schema_version: typeof schemaVersion === "string" ? schemaVersion : undefined,
      files: entries,
      raw: jsonRes.data,
    },
  };
}
