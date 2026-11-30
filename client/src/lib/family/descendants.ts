import type { Person } from "./data";

export interface DescendantEntry {
  /** The original record, including every recorded parent and all metadata. */
  person: Person;
  /** Shortest recorded parent-to-child distance from the selected person. */
  generation: number;
  /** Unique, linked direct children in the complete loaded dataset. */
  childCount: number;
}

export interface DescendantGeneration {
  generation: number;
  entries: DescendantEntry[];
}

export interface DescendantResult {
  root: Person | undefined;
  byId: Map<string, Person>;
  descendants: DescendantEntry[];
  generations: DescendantGeneration[];
  totalCount: number;
  generationCount: number;
  rootChildCount: number;
}

/**
 * All recorded descendants, excluding the root itself and unrelated relatives.
 * Breadth-first discovery assigns the shortest generation when paths converge.
 * A visited-ID set stops cycles and pedigree collapse; records are never changed.
 *
 * The adjacency index and head-indexed queue take O(people + parent references)
 * time and space. In particular, neither recursion nor Array.shift is used, and
 * indexing wide generations does not repeatedly scan an existing child list.
 * Unknown parent references remain on the original Person but cannot be traversed
 * without a corresponding record. Stable CSV order breaks ties within a level.
 */
export function collectDescendants(
  people: Person[],
  personId: string
): DescendantResult {
  const byId = new Map(people.map(person => [person.id, person]));
  const children = new Map<string, Person[]>();
  for (const person of byId.values()) {
    for (const parentId of new Set(person.parentIds)) {
      if (!byId.has(parentId)) continue;
      const siblings = children.get(parentId);
      if (siblings) siblings.push(person);
      else children.set(parentId, [person]);
    }
  }

  const root = byId.get(personId);
  const descendants: DescendantEntry[] = [];
  const generations: DescendantGeneration[] = [];
  if (root) {
    const visited = new Set([root.id]);
    const queue: { id: string; generation: number }[] = [
      { id: root.id, generation: 0 },
    ];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      for (const child of children.get(current.id) ?? []) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const generation = current.generation + 1;
        const entry: DescendantEntry = {
          person: child,
          generation,
          childCount: (children.get(child.id) ?? []).filter(
            record => record.id !== child.id
          ).length,
        };
        descendants.push(entry);
        const group = generations[generation - 1];
        if (group) group.entries.push(entry);
        else generations.push({ generation, entries: [entry] });
        queue.push({ id: child.id, generation });
      }
    }
  }

  return {
    root,
    byId,
    descendants,
    generations,
    totalCount: descendants.length,
    generationCount: generations.length,
    rootChildCount: root
      ? (children.get(root.id) ?? []).filter(child => child.id !== root.id)
          .length
      : 0,
  };
}
