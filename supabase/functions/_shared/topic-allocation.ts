// A pattern lists required groups, independent of slot order. Candidates are
// already in preference order. Keep as many valid existing slots as possible.
export function allocateTopics<Group extends string>(
  slots: string[],
  eligible: Array<{ topic: string; group: Group }>,
  patterns: Group[][],
): string[] | undefined {
  let best: string[] | undefined;
  let retained = -1;
  for (const pattern of patterns) {
    if (pattern.length !== slots.length) continue;
    const needed = [...pattern], used = new Set<string>();
    const result = slots.map(topic => {
      const candidate = eligible.find(c => c.topic === topic);
      const index = candidate ? needed.indexOf(candidate.group) : -1;
      if (index < 0 || used.has(topic)) return undefined;
      needed.splice(index, 1);
      used.add(topic);
      return topic;
    });
    if (used.size <= retained) continue;
    const kept = used.size;
    for (const group of needed) {
      const candidate = eligible.find(c => c.group === group && !used.has(c.topic));
      if (!candidate) break;
      used.add(candidate.topic);
      result[result.indexOf(undefined)] = candidate.topic;
    }
    if (result.every((value): value is string => value !== undefined)) {
      retained = kept;
      best = result;
    }
  }
  return best;
}

export function matchesAllocation<Group extends string>(groups: Group[], patterns: Group[][]): boolean {
  const actual = [...groups].sort();
  return patterns.some(pattern => pattern.length === groups.length &&
    [...pattern].sort().every((group, i) => group === actual[i]));
}
