/**
 * prd-consistency-check 权限页面、角色二元组、极性反转与 Design 权限提取核心。
 */

import { classifyPrdRole, splitHumanApplicableRoles } from "../../design/index.ts";
import {
  PAGE_CODE_PREFIX_RE,
  buildPageCollisionKeys,
  collisionMapKey,
  hasConflictingPageCodePrefix,
  isPlainRecord,
  normalizePageMatchKey,
} from "../../lib/index.ts";
import {
  fuzzyPageMatch,
  isWildcardRole,
  type DesignPermFact,
  type PrdPermPair,
} from "./types-core.ts";

export function scopedPermCollidingPairs(perms: readonly DesignPermFact[]): Set<string> {
  const entries: Array<readonly [string, string]> = [];
  for (const p of perms) {
    if (p.source_file_id && p.page) {
      entries.push([p.source_file_id, p.page]);
    }
  }
  if (entries.length === 0) return new Set();
  return buildPageCollisionKeys(entries);
}

export function permPageSourceIds(perms: readonly DesignPermFact[]): Map<string, Set<string>> {
  const mapping = new Map<string, Set<string>>();
  for (const p of perms) {
    if (!p.page || !p.source_file_id) continue;
    const set = mapping.get(p.page) ?? new Set<string>();
    set.add(p.source_file_id);
    mapping.set(p.page, set);
  }
  return mapping;
}

export function pageCodeCompatMatch(
  prdPage: string,
  designPage: string,
  options: {
    readonly designSourceFileId?: string | null;
    readonly collidingPairs?: ReadonlySet<string> | null;
    readonly designSourceFileIds?: ReadonlySet<string> | null;
  } = {},
): boolean {
  if (!prdPage || !designPage) return false;
  if (prdPage === designPage) return true;
  if (hasConflictingPageCodePrefix(prdPage, designPage)) return false;
  if (fuzzyPageMatch(prdPage, { [designPage]: designPage })) return true;
  const pRaw = normalizePageMatchKey(prdPage, false);
  const dRaw = normalizePageMatchKey(designPage, false);
  if (pRaw && pRaw === dRaw) return true;
  const pStripped = normalizePageMatchKey(prdPage, true);
  const dStripped = normalizePageMatchKey(designPage, true);
  if (!pStripped || !dStripped) return false;
  const colliding = options.collidingPairs;
  if (colliding) {
    if (options.designSourceFileId) {
      if (colliding.has(collisionMapKey(options.designSourceFileId, dStripped))) return false;
    } else if (options.designSourceFileIds) {
      for (const sid of options.designSourceFileIds) {
        if (colliding.has(collisionMapKey(sid, dStripped))) return false;
      }
    }
  }
  return pStripped === dStripped;
}

export function permissionPolarity(action: string): "allow" | "deny" | null {
  const text = (action || "").replace(/\s+/g, "");
  if (!text) return null;
  const words = "查看|编辑|新建|创建|提交|撤回|删除|导出|导入|使用|操作|填写|审批|分配";
  const denyRe = new RegExp(
    `无权限|无权(?:${words})?|不可(?:${words})?|不能(?:${words})?|禁止(?:${words})?|不允许(?:${words})?|默认不(?:${words})?|不参与(?:${words})?`,
    "g",
  );
  const hasDeny = denyRe.test(text);
  const remaining = text.replace(denyRe, "");
  const allowRe = new RegExp(`允许|有权限|(?:可|可以|能够|有权)?(?:${words})`);
  const hasAllow = allowRe.test(remaining);
  if (hasDeny && !hasAllow) return "deny";
  if (hasAllow && !hasDeny) return "allow";
  return null;
}

export function comparePermissionPolarity(
  designPerms: readonly DesignPermFact[],
  prdPermPairs: readonly PrdPermPair[],
  collidingPairs?: ReadonlySet<string> | null,
): Array<Record<string, unknown>> {
  const inversions: Array<Record<string, unknown>> = [];
  const effectiveColliding = collidingPairs ?? scopedPermCollidingPairs(designPerms);
  for (const d of designPerms) {
    const dPolarity = permissionPolarity(d.action ?? "");
    if (!d.page || !d.role || dPolarity === null) continue;
    const exactMatches = prdPermPairs.filter(
      (p) => p.role === d.role && p.source === "page" && p.page === d.page,
    );
    const candidates =
      exactMatches.length > 0 && exactMatches[0]
        ? [exactMatches[0]]
        : prdPermPairs.filter(
            (p) =>
              p.role === d.role &&
              p.source === "page" &&
              pageCodeCompatMatch(p.page, d.page, {
                designSourceFileId: d.source_file_id || null,
                collidingPairs: effectiveColliding,
              }),
          );
    for (const p of candidates) {
      const pPolarity = permissionPolarity(p.action);
      if (pPolarity && pPolarity !== dPolarity) {
        inversions.push({
          page: d.page,
          role: d.role,
          design_action: d.action ?? "",
          prd_action: p.action,
          design_polarity: dPolarity,
          prd_polarity: pPolarity,
        });
      }
    }
  }
  return inversions;
}

export function comparePermissionRolePairs(
  designPerms: readonly DesignPermFact[],
  prdPermPairs: readonly PrdPermPair[],
  collidingPairs?: ReadonlySet<string> | null,
): {
  missing: Array<{ page: string; role: string }>;
  hallucinated: Array<{ page: string; role: string }>;
  matched_count: number;
  not_evaluated?: boolean;
} {
  const pairKey = (p: string, r: string): string => `${p}\u0000${r}`;
  const designPairs = new Map<string, readonly [string, string]>();
  for (const p of designPerms) {
    if (p.page && p.role) designPairs.set(pairKey(p.page, p.role), [p.page, p.role]);
  }
  const prdPairs = new Map<string, readonly [string, string]>();
  for (const p of prdPermPairs) {
    if (p.page && p.role) prdPairs.set(pairKey(p.page, p.role), [p.page, p.role]);
  }
  const designPages = [...new Set([...designPairs.values()].map(([p]) => p))].sort();
  const effectiveColliding = collidingPairs ?? scopedPermCollidingPairs(designPerms);
  const pageSids = permPageSourceIds(designPerms);

  const matchedDesign = new Set<string>();
  const matchedPrd = new Set<string>();
  const sortedPrd = [...prdPairs.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  for (const [pk, [prdPage, prdRole]] of sortedPrd) {
    const prdHasPrefix = PAGE_CODE_PREFIX_RE.test(prdPage.trim());
    if (designPairs.has(pk)) {
      matchedDesign.add(pk);
      matchedPrd.add(pk);
      if (prdHasPrefix) continue;
    }
    if (isWildcardRole(prdRole)) {
      const samePage = [...designPairs.entries()].filter(([, [dp]]) => dp === prdPage);
      if (samePage.length > 0) {
        for (const [dk] of samePage) matchedDesign.add(dk);
        matchedPrd.add(pk);
        if (prdHasPrefix) continue;
      }
    }
    const wildcardDesign = [...designPairs.entries()].filter(
      ([, [dp, dr]]) => dp === prdPage && isWildcardRole(dr),
    );
    if (wildcardDesign.length > 0) {
      for (const [dk] of wildcardDesign) matchedDesign.add(dk);
      matchedPrd.add(pk);
      if (prdHasPrefix) continue;
    }
    for (const dp of designPages) {
      if (dp === prdPage) continue;
      if (
        !pageCodeCompatMatch(prdPage, dp, {
          collidingPairs: effectiveColliding,
          designSourceFileIds: pageSids.get(dp),
        })
      ) {
        continue;
      }
      if (isWildcardRole(prdRole)) {
        const sameDp = [...designPairs.entries()].filter(([, [p]]) => p === dp);
        if (sameDp.length > 0) {
          for (const [dk] of sameDp) matchedDesign.add(dk);
          matchedPrd.add(pk);
        }
        continue;
      }
      const exactDpKey = pairKey(dp, prdRole);
      if (designPairs.has(exactDpKey)) {
        matchedDesign.add(exactDpKey);
        matchedPrd.add(pk);
      }
      const wildDp = [...designPairs.entries()].filter(
        ([, [p, r]]) => p === dp && isWildcardRole(r),
      );
      if (wildDp.length > 0) {
        for (const [dk] of wildDp) matchedDesign.add(dk);
        matchedPrd.add(pk);
      }
    }
  }

  const matchedDesignPages = new Set(
    [...matchedDesign].map((k) => designPairs.get(k)?.[0]).filter((p): p is string => Boolean(p)),
  );
  for (const [dk, [p, r]] of designPairs) {
    if (isWildcardRole(r) && matchedDesignPages.has(p)) matchedDesign.add(dk);
  }
  const matchedPrdPages = new Set(
    [...matchedPrd].map((k) => prdPairs.get(k)?.[0]).filter((p): p is string => Boolean(p)),
  );
  for (const [pk, [p, r]] of prdPairs) {
    if (isWildcardRole(r) && matchedPrdPages.has(p)) matchedPrd.add(pk);
  }

  const missing = [...designPairs.entries()]
    .filter(([k]) => !matchedDesign.has(k))
    .map(([, [page, role]]) => ({ page, role }))
    .sort((a, b) => a.page.localeCompare(b.page) || a.role.localeCompare(b.role));
  const hallucinated = [...prdPairs.entries()]
    .filter(([k]) => !matchedPrd.has(k))
    .map(([, [page, role]]) => ({ page, role }))
    .sort((a, b) => a.page.localeCompare(b.page) || a.role.localeCompare(b.role));

  return { missing, hallucinated, matched_count: matchedDesign.size };
}

export function comparePermissionPages(
  designPerms: readonly DesignPermFact[],
  prdPermPages: readonly string[],
  collidingPairs?: ReadonlySet<string> | null,
): {
  missing: string[];
  hallucinated: string[];
  matched_count: number;
  not_evaluated?: boolean;
} {
  const designPagesWithPerms = [...new Set(designPerms.map((p) => p.page).filter(Boolean))].sort();
  const designPagesSet = new Set(designPagesWithPerms);
  const effectiveColliding = collidingPairs ?? scopedPermCollidingPairs(designPerms);
  const pageSids = permPageSourceIds(designPerms);
  const prdSet = [...new Set(prdPermPages)].sort();

  const matchedDesign = new Set<string>();
  const matchedPrd = new Set<string>();
  for (const prdPage of prdSet) {
    const prdHasPrefix = PAGE_CODE_PREFIX_RE.test(prdPage.trim());
    if (designPagesSet.has(prdPage)) {
      matchedDesign.add(prdPage);
      matchedPrd.add(prdPage);
      if (prdHasPrefix) continue;
    }
    for (const dp of designPagesWithPerms) {
      if (dp === prdPage) continue;
      if (
        pageCodeCompatMatch(prdPage, dp, {
          collidingPairs: effectiveColliding,
          designSourceFileIds: pageSids.get(dp),
        })
      ) {
        matchedDesign.add(dp);
        matchedPrd.add(prdPage);
      }
    }
  }
  return {
    missing: designPagesWithPerms.filter((p) => !matchedDesign.has(p)).sort(),
    hallucinated: prdSet.filter((p) => !matchedPrd.has(p)).sort(),
    matched_count: matchedDesign.size,
  };
}

export function designPermissionsFromIndex(index: Readonly<Record<string, unknown>>): {
  readonly page: DesignPermFact[];
  readonly operation_only: DesignPermFact[];
} {
  const pages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const ops = Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : [];
  const pagesById = new Map<string, Record<string, unknown>>();
  for (const p of pages) {
    if (typeof p["id"] === "string") pagesById.set(p["id"], p);
  }
  const pageFacts: DesignPermFact[] = [];
  const opFacts: DesignPermFact[] = [];
  const pageSeen = new Set<string>();
  const opSeen = new Set<string>();

  const add = (
    target: DesignPermFact[],
    seen: Set<string>,
    pageName: unknown,
    raw: unknown,
    source: string,
    sourceFileId: string,
  ): void => {
    const pName = typeof pageName === "string" ? pageName : "";
    if (!pName) return;
    for (const role of splitHumanApplicableRoles(raw)) {
      const key = `${pName}\u0000${role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      target.push({
        page: pName,
        role,
        source,
        role_kind: classifyPrdRole(role),
        source_file_id: sourceFileId,
      });
    }
  };

  for (const page of pages) {
    const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
    add(pageFacts, pageSeen, page["name"], attrs["roles"], "page", String(page["source_file_id"] ?? ""));
  }
  for (const op of ops) {
    const owner = pagesById.get(String(op["page_id"] ?? "")) ?? {};
    const attrs = isPlainRecord(op["attributes"]) ? op["attributes"] : {};
    add(
      opFacts,
      opSeen,
      owner["name"],
      attrs["roles"],
      "operation",
      String(op["source_file_id"] ?? owner["source_file_id"] ?? ""),
    );
  }
  const operationOnly = opFacts.filter((item) => !pageSeen.has(`${item.page}\u0000${item.role}`));
  return { page: pageFacts, operation_only: operationOnly };
}

export function designPermissionSourceStats(index: Readonly<Record<string, unknown>>): Record<string, number> {
  const pages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const ops = Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : [];
  return {
    pages_total: pages.length,
    pages_with_roles: pages.filter((p) => isPlainRecord(p["attributes"]) && Boolean(p["attributes"]["roles"])).length,
    operations_total: ops.length,
    operations_with_roles: ops.filter((o) => isPlainRecord(o["attributes"]) && Boolean(o["attributes"]["roles"])).length,
  };
}
