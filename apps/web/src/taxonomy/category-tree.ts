import type { CategoryNode } from '../api';

export interface FlatCategoryOption {
  node: CategoryNode;
  depth: number;
}

export function flattenCategoryTree(categories: CategoryNode[], depth = 0): FlatCategoryOption[] {
  return categories.flatMap((node) => [
    { node, depth },
    ...flattenCategoryTree(node.children, depth + 1),
  ]);
}

export function collectCategoryIds(node: CategoryNode): string[] {
  return [node.id, ...node.children.flatMap((child) => collectCategoryIds(child))];
}

export function collectDescendantIds(node: CategoryNode): string[] {
  return node.children.flatMap((child) => collectCategoryIds(child));
}

export function findCategoryNode(categories: CategoryNode[], id: string): CategoryNode | null {
  for (const node of categories) {
    if (node.id === id) {
      return node;
    }

    const found = findCategoryNode(node.children, id);

    if (found) {
      return found;
    }
  }

  return null;
}

export function countCategoryNodes(categories: CategoryNode[]): number {
  return categories.reduce((total, node) => total + 1 + countCategoryNodes(node.children), 0);
}

export function buildCategoryParentOptions(
  categories: CategoryNode[],
  excludeCategoryId?: string | null,
): FlatCategoryOption[] {
  const excludedIds = new Set<string>();

  if (excludeCategoryId) {
    const excludedNode = findCategoryNode(categories, excludeCategoryId);

    if (excludedNode) {
      for (const id of collectCategoryIds(excludedNode)) {
        excludedIds.add(id);
      }
    }
  }

  return flattenCategoryTree(categories).filter(({ node }) => !excludedIds.has(node.id));
}
