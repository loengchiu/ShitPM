/**
 * 状态机有向图强连通分量与最短环算法（自 state-paths-core.ts 拆分）。
 */

export function tarjanScc(nodes: readonly string[], adj: ReadonlyMap<string, readonly string[]>): string[][] {
  let indexCounter = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const sccs: string[][] = [];

  const strongconnect = (v: string): void => {
    indices.set(v, indexCounter);
    lowlinks.set(v, indexCounter);
    indexCounter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongconnect(w);
        lowlinks.set(v, Math.min(lowlinks.get(v) ?? 0, lowlinks.get(w) ?? 0));
      } else if (onStack.has(w)) {
        lowlinks.set(v, Math.min(lowlinks.get(v) ?? 0, indices.get(w) ?? 0));
      }
    }
    if (lowlinks.get(v) === indices.get(v)) {
      const comp: string[] = [];
      while (stack.length > 0) {
        const w = stack.pop();
        if (w === undefined) break;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      comp.reverse();
      sccs.push(comp);
    }
  };

  for (const node of nodes) {
    if (!indices.has(node)) strongconnect(node);
  }
  return sccs;
}

export function findPathToTarget(
  starts: readonly string[],
  targetSet: ReadonlySet<string>,
  adj: ReadonlyMap<string, readonly string[]>,
): string[] {
  const queue: string[][] = [];
  const visited = new Set<string>();
  for (const st of starts) {
    if (targetSet.has(st)) return [st];
    visited.add(st);
    queue.push([st]);
  }
  let head = 0;
  while (head < queue.length) {
    const path = queue[head++];
    const cur = path?.[path.length - 1];
    if (!path || cur === undefined) break;
    for (const nxt of adj.get(cur) ?? []) {
      if (targetSet.has(nxt)) return [...path, nxt];
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push([...path, nxt]);
      }
    }
  }
  return [];
}

export function findCycleInScc(comp: readonly string[], adj: ReadonlyMap<string, readonly string[]>): string[] {
  const start = comp[0];
  if (start === undefined) return [];
  const compSet = new Set(comp);
  if ((adj.get(start) ?? []).includes(start)) return [start, start];
  const queue: string[][] = [[start]];
  const visited = new Set<string>();
  let head = 0;
  while (head < queue.length) {
    const path = queue[head++];
    const cur = path?.[path.length - 1];
    if (!path || cur === undefined) break;
    for (const nxt of adj.get(cur) ?? []) {
      if (!compSet.has(nxt)) continue;
      if (nxt === start) return [...path, start];
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push([...path, nxt]);
      }
    }
  }
  return [...comp, start];
}
