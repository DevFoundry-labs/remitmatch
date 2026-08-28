/**
 * Bounded subset-sum over integer (minor-unit) amounts.
 *
 * Real remittances often pay several invoices with one round amount and no line detail, so
 * we must find which set of open invoices sums to the payment. Unbounded subset-sum is
 * NP-hard and a hostile or unusually large input could exhaust CPU/memory, so this search
 * is bounded three ways: max items considered, max DFS nodes explored, and max solutions
 * collected. When a bound is hit the result is flagged `truncated` so callers never present
 * a truncated search as exhaustive.
 */
export interface SubsetItem {
  id: string;
  minor: bigint;
}

export interface SubsetSumResult {
  /** Each solution is a list of item ids whose amounts sum within tolerance of target. */
  solutions: string[][];
  /** True if a resource bound stopped the search before it was exhaustive. */
  truncated: boolean;
  nodesVisited: number;
}

export function boundedSubsetSum(
  items: SubsetItem[],
  target: bigint,
  tolerance: bigint,
  opts: { maxItems: number; maxNodes: number; maxSolutions: number },
): SubsetSumResult {
  // Prune items that cannot participate in a subset near the target on their own.
  const usable = items
    .filter((it) => it.minor > 0n && it.minor <= target + tolerance)
    .sort((a, b) => (a.minor < b.minor ? 1 : a.minor > b.minor ? -1 : a.id < b.id ? -1 : 1));

  let truncated = false;
  let considered = usable;
  if (usable.length > opts.maxItems) {
    considered = usable.slice(0, opts.maxItems);
    truncated = true;
  }

  // Suffix sums for pruning: if remaining possible additions can't reach target, backtrack.
  const suffix: bigint[] = new Array(considered.length + 1).fill(0n);
  for (let i = considered.length - 1; i >= 0; i -= 1) {
    suffix[i] = suffix[i + 1]! + considered[i]!.minor;
  }

  const solutions: string[][] = [];
  let nodes = 0;
  const chosen: string[] = [];

  const withinTolerance = (sum: bigint): boolean => {
    const diff = sum > target ? sum - target : target - sum;
    return diff <= tolerance;
  };

  const dfs = (index: number, sum: bigint): void => {
    if (solutions.length >= opts.maxSolutions) return;
    if (nodes >= opts.maxNodes) {
      truncated = true;
      return;
    }
    nodes += 1;
    if (chosen.length > 0 && withinTolerance(sum)) {
      solutions.push([...chosen]);
      if (solutions.length >= opts.maxSolutions) return;
    }
    if (index >= considered.length) return;
    if (sum > target + tolerance) return; // overshoot, all further items only add
    if (sum + suffix[index]! < target - tolerance) return; // cannot reach target

    for (let i = index; i < considered.length; i += 1) {
      if (solutions.length >= opts.maxSolutions || nodes >= opts.maxNodes) {
        if (nodes >= opts.maxNodes) truncated = true;
        break;
      }
      const item = considered[i]!;
      if (sum + item.minor > target + tolerance) continue; // too big, skip (sorted desc)
      chosen.push(item.id);
      dfs(i + 1, sum + item.minor);
      chosen.pop();
    }
  };

  dfs(0, 0n);
  return { solutions, truncated, nodesVisited: nodes };
}
