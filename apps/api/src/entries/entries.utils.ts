export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function slugifyTag(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_+-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  return slug || 'tag';
}

export function normalizeTagNames(tags: string[] | undefined): string[] {
  const unique = new Map<string, string>();

  for (const tag of tags ?? []) {
    const normalized = normalizeTagName(tag);

    if (normalized) {
      unique.set(normalized, normalized);
    }
  }

  return [...unique.values()];
}
