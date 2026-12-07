/**
 * Canonical song title & key normalization.
 *
 * Merges duplicate Spotify releases of the same recording (Single vs Album,
 * Remastered, Deluxe, Radio Edit, etc.) while keeping genuinely distinct
 * versions (Acoustic, Live, Remix, Demo, Instrumental, Slowed/Sped Up) separate.
 */

const KEEP_VERSION_RE =
  /\b(acoustic|live|remix|mix|demo|instrumental|unplugged|stripped|slowed|sped\s*up|chopped|orchestral|piano\s*version|a\s*cappella|acapella)\b/i

export function normalizeSongTitle(title: string): string {
  if (!title) return ''
  let clean = title.trim()

  // Strip parenthetical / bracketed suffixes unless they denote a distinct version
  clean = clean.replace(/\s*[\(\[]([^\)\]]+)[\)\]]/g, (full, inner: string) => {
    if (KEEP_VERSION_RE.test(inner)) {
      return ` (${inner.trim().toLowerCase()})`
    }
    return ''
  })

  // Strip " - Remastered ...", " - Single Version", " - Radio Edit", etc.
  clean = clean.replace(
    /\s*-\s*(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|single\s+version|album\s+version|radio\s+edit|explicit|clean|bonus\s+track|deluxe(?:\s+edition)?|mono|stereo)\b.*$/i,
    ''
  )

  return clean
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9()\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeArtistName(artist: string): string {
  if (!artist) return ''
  return artist
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function canonicalSongKey(songTitle: string, artist: string): string {
  return `${normalizeSongTitle(songTitle)}::${normalizeArtistName(artist)}`
}
