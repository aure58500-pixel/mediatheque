/** Lower-cases and strips diacritics so “Éric” matches “eric”. */
export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

/** True when every word of the query is found in one of the fields. */
export function matchesQuery(query: string, fields: readonly string[]): boolean {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return true
  const haystack = normalizeForSearch(fields.join(' '))
  return terms.every((term) => haystack.includes(term))
}
