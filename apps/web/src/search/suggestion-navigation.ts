export function nextSuggestionIndex(current: number, count: number, direction: 1 | -1): number {
  if (count <= 0) {
    return -1;
  }

  if (current < 0) {
    return direction > 0 ? 0 : count - 1;
  }

  return (current + direction + count) % count;
}
