/**
 * Server-side Spotify Web API helpers.
 *
 * Uses the Client Credentials flow with a module-level token cache —
 * tokens last 1 hour, so per-request token fetches are wasted round trips.
 * Cache persists for the lifetime of the serverless instance.
 */

interface CachedToken {
  value: string
  expiresAt: number
}

let cachedToken: CachedToken | null = null

export async function getSpotifyToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value
  }

  const clientId = process.env.SPOTIPY_CLIENT_ID
  const clientSecret = process.env.SPOTIPY_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new Error('Spotify credentials are not configured')
  }

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  })

  if (!res.ok) {
    throw new Error(`Spotify token request failed: ${res.status}`)
  }

  const data = await res.json()
  cachedToken = {
    value: data.access_token,
    // Refresh 60s before actual expiry to avoid using a token mid-death
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  }
  return cachedToken.value
}

import { canonicalSongKey } from './song-normalize'

export interface SpotifyTrackResult {
  id: string
  name: string
  artist: string
  album: string
  albumArt: string
  durationMs: number
  explicit: boolean
  popularity: number
  releaseDate?: string
  uri: string
}

interface CachedSearch {
  tracks: SpotifyTrackResult[]
  expiresAt: number
}

// Search results rarely change minute-to-minute. Caching them server-side
// keeps typeahead traffic from hammering Spotify's rate limits
// (Development Mode limits are tight as of the Feb 2026 API changes).
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000
const SEARCH_CACHE_MAX_ENTRIES = 500
const searchCache = new Map<string, CachedSearch>()

function scoreTrackCandidate(raw: any): number {
  let score = 0
  const albumType = raw.album?.album_type
  // Prefer full album release over single or compilation
  if (albumType === 'album') score += 30
  else if (albumType === 'single') score += 15
  // Prefer explicit over clean when same song appears twice
  if (raw.explicit) score += 5
  // Popularity tiebreaker (0-100 scaled down)
  score += (Number(raw.popularity) || 0) * 0.2
  return score
}

export async function searchTracks(query: string, limit = 8): Promise<SpotifyTrackResult[]> {
  const cacheKey = `${query.toLowerCase().trim()}::${limit}`
  const cached = searchCache.get(cacheKey)
  if (cached && Date.now() < cached.expiresAt) {
    return cached.tracks
  }

  const token = await getSpotifyToken()
  // Fetch extra candidates so deduplicating Single vs Album still returns `limit` results
  const fetchLimit = Math.min(20, Math.max(limit * 2, 16))
  const params = new URLSearchParams({ q: query, type: 'track', limit: String(fetchLimit) })
  const res = await fetch(`https://api.spotify.com/v1/search?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })

  if (!res.ok) {
    // Token may have been revoked early — drop cache so next call re-authenticates
    if (res.status === 401) cachedToken = null
    throw new Error(`Spotify search failed: ${res.status}`)
  }

  const data = await res.json()
  const rawItems: any[] = data.tracks?.items || []

  // Deduplicate identical songs (e.g. Single vs Album, Clean vs Explicit)
  const bestByKey = new Map<string, { raw: any; score: number; firstIndex: number }>()
  rawItems.forEach((raw, index) => {
    const artist = raw.artists?.[0]?.name || 'Unknown'
    const key = canonicalSongKey(raw.name || '', artist)
    const score = scoreTrackCandidate(raw)
    const existing = bestByKey.get(key)
    if (!existing || score > existing.score) {
      bestByKey.set(key, {
        raw,
        score,
        firstIndex: existing ? existing.firstIndex : index,
      })
    }
  })

  const tracks: SpotifyTrackResult[] = Array.from(bestByKey.values())
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .slice(0, limit)
    .map(({ raw: track }) => ({
      id: track.id,
      name: track.name,
      artist: track.artists?.[0]?.name || 'Unknown',
      album: track.album?.name || '',
      albumArt: track.album?.images?.[0]?.url || '',
      durationMs: track.duration_ms,
      explicit: track.explicit,
      popularity: track.popularity,
      releaseDate: track.album?.release_date,
      uri: track.uri,
    }))

  if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value
    if (oldestKey !== undefined) searchCache.delete(oldestKey)
  }
  searchCache.set(cacheKey, { tracks, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS })

  return tracks
}
