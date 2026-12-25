import { describe, expect, it } from 'vitest';

import type { CategoryNode } from '../api';
import {
  buildCategoryParentOptions,
  collectCategoryIds,
  collectDescendantIds,
  countCategoryNodes,
  findCategoryNode,
  flattenCategoryTree,
} from './category-tree';

function category(
  id: string,
  name: string,
  parentId: string | null,
  children: CategoryNode[] = [],
): CategoryNode {
  return {
    id,
    parentId,
    name,
    slug: name.toLowerCase(),
    description: null,
    sortOrder: 0,
    children,
  };
}

const a11 = category('a11', 'A11', 'a1');
const a1 = category('a1', 'A1', 'a', [a11]);
const a2 = category('a2', 'A2', 'a');
const a = category('a', 'A', null, [a1, a2]);
const b = category('b', 'B', null);
const tree = [a, b];

describe('flattenCategoryTree', () => {
  it('returns roots and descendants in display order with their depth', () => {
    expect(flattenCategoryTree(tree).map(({ node, depth }) => [node.id, depth])).toEqual([
      ['a', 0],
      ['a1', 1],
      ['a11', 2],
      ['a2', 1],
      ['b', 0],
    ]);
  });

  it('returns an empty list for an empty tree', () => {
    expect(flattenCategoryTree([])).toEqual([]);
  });
});

describe('category id helpers', () => {
  it('collects the node itself together with all descendants', () => {
    expect(collectCategoryIds(a)).toEqual(['a', 'a1', 'a11', 'a2']);
  });

  it('collects only descendants without the node itself', () => {
    expect(collectDescendantIds(a)).toEqual(['a1', 'a11', 'a2']);
    expect(collectDescendantIds(a11)).toEqual([]);
  });

  it('finds nested nodes and returns null for unknown ids', () => {
    expect(findCategoryNode(tree, 'a11')?.name).toBe('A11');
    expect(findCategoryNode(tree, 'missing')).toBeNull();
  });

  it('counts every node in the tree', () => {
    expect(countCategoryNodes(tree)).toBe(5);
    expect(countCategoryNodes([])).toBe(0);
  });
});

describe('buildCategoryParentOptions', () => {
  it('returns every category when no node is excluded', () => {
    expect(buildCategoryParentOptions(tree).map(({ node }) => node.id)).toEqual([
      'a',
      'a1',
      'a11',
      'a2',
      'b',
    ]);
    expect(buildCategoryParentOptions(tree, null)).toHaveLength(5);
  });

  it('excludes the edited category and its whole subtree', () => {
    expect(
      buildCategoryParentOptions(tree, 'a').map(({ node, depth }) => [node.id, depth]),
    ).toEqual([['b', 0]]);
    expect(
      buildCategoryParentOptions(tree, 'a1').map(({ node, depth }) => [node.id, depth]),
    ).toEqual([
      ['a', 0],
      ['a2', 1],
      ['b', 0],
    ]);
  });

  it('keeps ancestors and siblings available for a nested category', () => {
    expect(buildCategoryParentOptions(tree, 'a2').map(({ node }) => node.id)).toEqual([
      'a',
      'a1',
      'a11',
      'b',
    ]);
  });

  it('ignores an unknown excluded id', () => {
    expect(buildCategoryParentOptions(tree, 'missing')).toHaveLength(5);
  });
});
