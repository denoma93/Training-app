export type SupersetPair = [string, string];

export function isSupersetPair(pairs: SupersetPair[] | undefined, first: string, second: string): boolean {
  return !!pairs?.some(([a, b]) => a === first && b === second);
}

export function toggleSupersetPair(
  pairs: SupersetPair[] | undefined,
  first: string,
  second: string,
): SupersetPair[] {
  if (isSupersetPair(pairs, first, second)) {
    return (pairs ?? []).filter(([a, b]) => a !== first || b !== second);
  }
  return [...(pairs ?? []), [first, second]];
}

export function supersetBlocks(exerciseIds: string[], pairs: SupersetPair[] | undefined): string[][] {
  const blocks: string[][] = [];
  let block: string[] = [];
  for (const [index, exerciseId] of exerciseIds.entries()) {
    block.push(exerciseId);
    if (!isSupersetPair(pairs, exerciseId, exerciseIds[index + 1] ?? '')) {
      blocks.push(block);
      block = [];
    }
  }
  return blocks;
}

export function supersetLabel(
  exerciseIds: string[],
  pairs: SupersetPair[] | undefined,
  exerciseId: string,
): string | undefined {
  const groups = supersetBlocks(exerciseIds, pairs).filter((block) => block.length > 1);
  const groupIndex = groups.findIndex((block) => block.includes(exerciseId));
  if (groupIndex < 0) return undefined;
  const group = groups[groupIndex];
  return `Superset ${groupIndex + 1} · ${group.indexOf(exerciseId) + 1}/${group.length}`;
}

export function moveSupersetBlock(
  exerciseIds: string[],
  pairs: SupersetPair[] | undefined,
  exerciseId: string,
  offset: -1 | 1,
): string[] {
  const blocks = supersetBlocks(exerciseIds, pairs);
  const index = blocks.findIndex((block) => block.includes(exerciseId));
  const target = index + offset;
  if (index < 0 || target < 0 || target >= blocks.length) return exerciseIds;
  [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
  return blocks.flat();
}

export function validSupersetPairs(
  exerciseIds: string[],
  pairs: SupersetPair[],
): boolean {
  const seen = new Set<string>();
  const positions = new Map(exerciseIds.map((id, index) => [id, index]));
  return pairs.every(([first, second]) => {
    const pairKey = `${first}\u0000${second}`;
    const firstIndex = positions.get(first);
    const secondIndex = positions.get(second);
    if (seen.has(pairKey) || firstIndex == null || secondIndex !== firstIndex + 1) return false;
    seen.add(pairKey);
    return true;
  });
}
