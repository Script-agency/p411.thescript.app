import { slugify } from '../common/text/slugify';

export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function slugifyTag(name: string): string {
  return slugify(name, 40) || 'tag';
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
