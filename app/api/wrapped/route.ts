import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { getSupabase } from '@/lib/supabase'
import { getUserIdFromClerk } from '@/lib/clerk-sync'
import { getFriendIds } from '@/lib/friends'
import { canonicalSongKey } from '@/lib/song-normalize'

function getSeason(date: Date): 'winter' | 'spring' | 'summer' | 'fall' {
  const month = date.getMonth() + 1
  if (month >= 1 && month <= 3) return 'winter'
  if (month >= 4 && month <= 6) return 'spring'
  if (month >= 7 && month <= 9) return 'summer'
  return 'fall'
}

function parseReleaseYear(releaseDate: string | null | undefined): number | null {
  if (!releaseDate) return null
  const match = String(releaseDate).match(/^(\d{4})/)
  if (!match) return null
  const yr = parseInt(match[1], 10)
  return yr >= 1900 && yr <= new Date().getFullYear() + 1 ? yr : null
}

export async function GET(request: Request) {
  try {
    const { userId: clerkUserId } = await auth()
    if (!clerkUserId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const userId = await getUserIdFromClerk(clerkUserId)
    if (!userId) {
      return NextResponse.json({ error: 'User not found in database' }, { status: 404 })
    }

    const { searchParams } = new URL(request.url)
    const year = searchParams.get('year') || new Date().getFullYear().toString()
    const yearNum = parseInt(year, 10)
    // half=1 -> Midyear Rewind: January through June only
    const half = searchParams.get('half') === '1'

    const startDate = new Date(Date.UTC(yearNum, 0, 1, 0, 0, 0, 0)).toISOString()
    const endDate = half
      ? new Date(Date.UTC(yearNum, 5, 30, 23, 59, 59, 999)).toISOString()
      : new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999)).toISOString()

    const supabase = getSupabase()

    // Lightweight eligibility probe (used by the Midyear Rewind card)
    if (searchParams.get('checkOnly') === 'true') {
      const { count } = await supabase
        .from('entries')
        .select('id', { count: 'exact', head: true })
        .eq('userId', userId)
        .gte('date', startDate)
        .lte('date', endDate)
      const totalEntries = count || 0
      return NextResponse.json({ totalEntries, eligible: totalEntries >= 30 })
    }

    // Fetch all entries for the year with pagination
    const allEntries: any[] = []
    let page = 0
    const pageSize = 1000
    let hasMore = true

    while (hasMore) {
      const { data: pageEntries, error: pageError } = await supabase
        .from('entries')
        .select(
          'id, date, songTitle, artist, albumTitle, albumArt, albumColor, mood, durationMs, explicit, popularity, releaseDate, trackId, uri, notes'
        )
        .eq('userId', userId)
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1)

      if (pageError) throw pageError

      if (pageEntries && pageEntries.length > 0) {
        allEntries.push(...pageEntries)
        hasMore = pageEntries.length === pageSize
        page++
      } else {
        hasMore = false
      }

      if (page >= 10) break
    }

    const entries = allEntries

    if (!entries || entries.length === 0) {
      const { data: dateRows } = await supabase
        .from('entries')
        .select('date')
        .eq('userId', userId)

      const years = new Set((dateRows || []).map((e) => new Date(e.date).getFullYear()))
      const availableYears = Array.from(years).sort((a, b) => b - a)

      return NextResponse.json(
        {
          error: 'No entries found for this year',
          year: yearNum,
          availableYears: availableYears.length > 0 ? availableYears : null,
        },
        { status: 404 }
      )
    }

    const entryIds = entries.map((e) => e.id)

    // Fetch person references, vibes on user's entries, and friend IDs in parallel
    const [personRefsRes, vibesRes, friendIds] = await Promise.all([
      supabase.from('person_references').select('entryId, name').in('entryId', entryIds),
      supabase.from('vibes').select('entryId').in('entryId', entryIds),
      getFriendIds(userId),
    ])

    const peopleByEntry = new Map<string, string[]>()
    ;(personRefsRes.data || []).forEach((pr) => {
      const existing = peopleByEntry.get(pr.entryId) || []
      existing.push(pr.name)
      peopleByEntry.set(pr.entryId, existing)
    })

    // Most-vibed song
    const vibeCountByEntry: Record<string, number> = {}
    ;(vibesRes.data || []).forEach((v: any) => {
      vibeCountByEntry[v.entryId] = (vibeCountByEntry[v.entryId] || 0) + 1
    })
    let mostVibedSong: {
      songTitle: string
      artist: string
      albumArt: string | null
      vibeCount: number
      date: string
    } | null = null
    let maxVibes = 0
    for (const e of entries) {
      const vc = vibeCountByEntry[e.id] || 0
      if (vc > maxVibes) {
        maxVibes = vc
        mostVibedSong = {
          songTitle: e.songTitle,
          artist: e.artist,
          albumArt: e.albumArt || null,
          vibeCount: vc,
          date: new Date(e.date).toISOString().split('T')[0],
        }
      }
    }

    const entriesWithPeople = entries.map((e) => ({
      ...e,
      people: (peopleByEntry.get(e.id) || []).map((name) => ({ name })),
    }))

    // Core totals
    const totalEntries = entriesWithPeople.length
    const uniqueArtistsSet = new Set(entriesWithPeople.map((e) => e.artist.toLowerCase()))
    const uniqueSongsSet = new Set(
      entriesWithPeople.map((e) => `${e.songTitle.toLowerCase()}::${e.artist.toLowerCase()}`)
    )
    const totalDurationMs = entriesWithPeople.reduce((sum, e) => sum + (Number(e.durationMs) || 0), 0)
    const totalMinutes = Math.round(totalDurationMs / 60000)

    // Busiest month
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ]
    const monthCounts: Record<number, number> = {}
    entriesWithPeople.forEach((e) => {
      const m = new Date(e.date).getUTCMonth()
      monthCounts[m] = (monthCounts[m] || 0) + 1
    })
    const topMonthEntry = Object.entries(monthCounts).sort((a, b) => b[1] - a[1])[0]
    const busiestMonth = topMonthEntry
      ? { month: monthNames[Number(topMonthEntry[0])], count: topMonthEntry[1] }
      : null

    // Longest streak
    let longestStreak = 0
    let currentStreak = 0
    let lastDate: Date | null = null

    entriesWithPeople.forEach((entry) => {
      const entryDate = new Date(entry.date)
      entryDate.setUTCHours(0, 0, 0, 0)

      if (lastDate) {
        const daysDiff = Math.round(
          (entryDate.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24)
        )
        if (daysDiff === 1) {
          currentStreak++
        } else if (daysDiff > 1) {
          longestStreak = Math.max(longestStreak, currentStreak)
          currentStreak = 1
        }
      } else {
        currentStreak = 1
      }
      lastDate = entryDate
    })
    longestStreak = Math.max(longestStreak, currentStreak)

    // Top artists & seasonal breakdown
    const artistCounts: Record<string, number> = {}
    const artistArt: Record<string, string | null> = {}
    const artistSongCounts: Record<string, Record<string, { songTitle: string; count: number; albumArt: string | null }>> = {}
    const seasonArtists: Record<'winter' | 'spring' | 'summer' | 'fall', Record<string, number>> = {
      winter: {},
      spring: {},
      summer: {},
      fall: {},
    }

    entriesWithPeople.forEach((entry) => {
      const season = getSeason(new Date(entry.date))
      artistCounts[entry.artist] = (artistCounts[entry.artist] || 0) + 1
      if (!artistArt[entry.artist] && entry.albumArt) {
        artistArt[entry.artist] = entry.albumArt
      }
      if (!artistSongCounts[entry.artist]) artistSongCounts[entry.artist] = {}
      const sk = entry.songTitle.toLowerCase()
      if (!artistSongCounts[entry.artist][sk]) {
        artistSongCounts[entry.artist][sk] = {
          songTitle: entry.songTitle,
          count: 0,
          albumArt: entry.albumArt || null,
        }
      }
      artistSongCounts[entry.artist][sk].count++
      if (!artistSongCounts[entry.artist][sk].albumArt && entry.albumArt) {
        artistSongCounts[entry.artist][sk].albumArt = entry.albumArt
      }
      seasonArtists[season][entry.artist] = (seasonArtists[season][entry.artist] || 0) + 1
    })

    const topArtists = Object.entries(artistCounts)
      .map(([artist, count]) => {
        const bestSong = Object.values(artistSongCounts[artist] || {}).sort(
          (a, b) => b.count - a.count
        )[0]
        return {
          artist,
          count,
          albumArt: bestSong?.albumArt || artistArt[artist] || null,
          topSong: bestSong?.songTitle || null,
        }
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    const topArtistsBySeason: Record<string, Array<{ artist: string; count: number }>> = {}
    Object.entries(seasonArtists).forEach(([season, counts]) => {
      topArtistsBySeason[season] = Object.entries(counts)
        .map(([artist, count]) => ({ artist, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 3)
    })

    // Top songs (deduplicated across Single vs Album via canonicalSongKey)
    const songMap = new Map<
      string,
      { songTitle: string; artist: string; count: number; albumArt: string | null; firstDate: string }
    >()
    entriesWithPeople.forEach((entry) => {
      const key = canonicalSongKey(entry.songTitle, entry.artist)
      const entryDateStr = new Date(entry.date).toISOString().split('T')[0]
      const existing = songMap.get(key)
      if (existing) {
        existing.count++
        if (!existing.albumArt && entry.albumArt) existing.albumArt = entry.albumArt
        if (entryDateStr < existing.firstDate) existing.firstDate = entryDateStr
      } else {
        songMap.set(key, {
          songTitle: entry.songTitle,
          artist: entry.artist,
          count: 1,
          albumArt: entry.albumArt || null,
          firstDate: entryDateStr,
        })
      }
    })

    // Seed by play count DESC, then earliest logged date ASC (first logged gets the higher seed!)
    const allRankedSongs = Array.from(songMap.values()).sort(
      (a, b) => b.count - a.count || a.firstDate.localeCompare(b.firstDate)
    )
    const topSongs = allRankedSongs.slice(0, 5)

    // Tournament field: 8 songs (Quarterfinals -> Semis -> Final), or 4, or 2
    const bracketSize =
      allRankedSongs.length >= 8 ? 8 : allRankedSongs.length >= 4 ? 4 : allRankedSongs.length >= 2 ? 2 : 0
    const tournamentSongs =
      bracketSize > 0
        ? allRankedSongs.slice(0, bracketSize).map((s, idx) => ({
            ...s,
            seed: idx + 1,
          }))
        : []

    const topSongCount = allRankedSongs[0]?.count || 0
    const tiedAtTop = allRankedSongs.filter((s) => s.count === topSongCount)
    const tieBreakerSongs =
      tiedAtTop.length >= 2
        ? tiedAtTop.slice(0, 6)
        : allRankedSongs.length >= 4
        ? allRankedSongs.slice(0, 4)
        : []

    // Returning artists (across multiple months)
    const artistMonths: Record<string, Set<number>> = {}
    entriesWithPeople.forEach((entry) => {
      const month = new Date(entry.date).getUTCMonth()
      if (!artistMonths[entry.artist]) artistMonths[entry.artist] = new Set()
      artistMonths[entry.artist].add(month)
    })

    const returningArtists = Object.entries(artistMonths)
      .filter(([, months]) => months.size >= 2)
      .map(([artist, months]) => ({
        artist,
        monthCount: months.size,
        totalCount: artistCounts[artist] || 0,
      }))
      .sort((a, b) => b.monthCount - a.monthCount || b.totalCount - a.totalCount)
      .slice(0, 5)

    // Top people
    const peopleCounts: Record<string, number> = {}
    entriesWithPeople.forEach((entry) => {
      entry.people.forEach((person: { name: string }) => {
        peopleCounts[person.name] = (peopleCounts[person.name] || 0) + 1
      })
    })

    const topPeople = Object.entries(peopleCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    const mostMentionedPerson = topPeople.length > 0 ? topPeople[0] : null

    // Mood breakdown
    const moodCounts: Record<string, number> = {}
    let totalMoodEntries = 0
    entriesWithPeople.forEach((entry) => {
      if (entry.mood && String(entry.mood).trim()) {
        const m = String(entry.mood).trim()
        moodCounts[m] = (moodCounts[m] || 0) + 1
        totalMoodEntries++
      }
    })
    const moodBreakdown = Object.entries(moodCounts)
      .map(([mood, count]) => ({
        mood,
        count,
        percent: totalMoodEntries > 0 ? Math.round((count / totalMoodEntries) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)

    // Color palette from albumColor
    const colorCounts: Record<string, number> = {}
    entriesWithPeople.forEach((entry) => {
      if (entry.albumColor && /^#([0-9a-fA-F]{6})$/.test(entry.albumColor)) {
        const hex = entry.albumColor.toLowerCase()
        colorCounts[hex] = (colorCounts[hex] || 0) + 1
      }
    })
    const colorPalette = Object.entries(colorCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([hex]) => hex)

    // Musical Era (from releaseDate)
    const releaseYearEntries = entriesWithPeople
      .map((e) => ({
        year: parseReleaseYear(e.releaseDate),
        songTitle: e.songTitle,
        artist: e.artist,
        albumArt: e.albumArt || null,
      }))
      .filter((x): x is { year: number; songTitle: string; artist: string; albumArt: string | null } => x.year !== null)

    let musicalEra: {
      averageYear: number
      oldestSong: { songTitle: string; artist: string; year: number; albumArt: string | null }
      newestSong: { songTitle: string; artist: string; year: number; albumArt: string | null }
    } | null = null

    if (releaseYearEntries.length > 0) {
      const avgYear = Math.round(
        releaseYearEntries.reduce((sum, x) => sum + x.year, 0) / releaseYearEntries.length
      )
      const sorted = [...releaseYearEntries].sort((a, b) => a.year - b.year)
      musicalEra = {
        averageYear: avgYear,
        oldestSong: sorted[0],
        newestSong: sorted[sorted.length - 1],
      }
    }

    // Taste profile (popularity + explicit)
    const popValues = entriesWithPeople
      .map((e) => e.popularity)
      .filter((p): p is number => typeof p === 'number' && p >= 0)
    const avgPopularity =
      popValues.length > 0
        ? Math.round(popValues.reduce((sum, p) => sum + p, 0) / popValues.length)
        : null
    const explicitCount = entriesWithPeople.filter((e) => Boolean(e.explicit)).length
    const explicitRate = Math.round((explicitCount / totalEntries) * 100)
    const popularityLabel =
      avgPopularity === null
        ? null
        : avgPopularity >= 70
        ? 'Chart Chaser'
        : avgPopularity >= 45
        ? 'Balanced Explorer'
        : 'Deep Cuts Curator'

    // Seasonal data
    const seasonalData: Record<
      'winter' | 'spring' | 'summer' | 'fall',
      { artists: string[]; songs: Array<{ songTitle: string; artist: string; albumArt: string | null }> }
    > = {
      winter: { artists: [], songs: [] },
      spring: { artists: [], songs: [] },
      summer: { artists: [], songs: [] },
      fall: { artists: [], songs: [] },
    }

    entriesWithPeople.forEach((entry) => {
      const season = getSeason(new Date(entry.date))
      if (!seasonalData[season].artists.includes(entry.artist)) {
        seasonalData[season].artists.push(entry.artist)
      }
      if (
        !seasonalData[season].songs.some(
          (s) => s.songTitle === entry.songTitle && s.artist === entry.artist
        )
      ) {
        seasonalData[season].songs.push({
          songTitle: entry.songTitle,
          artist: entry.artist,
          albumArt: entry.albumArt || null,
        })
      }
    })

    // Flock Overlap (compare against friends' entries from the same year/range)
    let flockOverlap: {
      musicalTwin: { name: string; sharedArtists: number; sharedSongs: number } | null
      friendCandidates?: string[]
      sharedSongs: Array<{ songTitle: string; artist: string; albumArt: string | null; friends: string[] }>
      sharedArtists: Array<{ artist: string; friends: string[] }>
    } | null = null

    if (friendIds.length > 0) {
      const [friendEntriesRes, friendUsersRes] = await Promise.all([
        supabase
          .from('entries')
          .select('userId, songTitle, artist, albumArt')
          .in('userId', friendIds)
          .gte('date', startDate)
          .lte('date', endDate),
        supabase
          .from('users')
          .select('id, name, username')
          .in('id', friendIds),
      ])

      const friendNameMap = new Map<string, string>()
      ;(friendUsersRes.data || []).forEach((u: any) => {
        friendNameMap.set(u.id, u.username || u.name || 'Friend')
      })

      const mySongKeys = new Map<string, { songTitle: string; artist: string; albumArt: string | null }>()
      entriesWithPeople.forEach((e) => {
        const key = canonicalSongKey(e.songTitle, e.artist)
        if (!mySongKeys.has(key)) {
          mySongKeys.set(key, {
            songTitle: e.songTitle,
            artist: e.artist,
            albumArt: e.albumArt || null,
          })
        }
      })

      const myArtistMap = new Map<string, string>()
      entriesWithPeople.forEach((e) => {
        const key = e.artist.toLowerCase()
        if (!myArtistMap.has(key)) myArtistMap.set(key, e.artist)
      })

      const sharedSongsMap = new Map<string, Set<string>>()
      const sharedArtistsMap = new Map<string, Set<string>>()
      const twinStats = new Map<string, { artists: Set<string>; songs: Set<string> }>()

      ;(friendEntriesRes.data || []).forEach((fe: any) => {
        const fname = friendNameMap.get(fe.userId) || 'Friend'
        if (!twinStats.has(fname)) {
          twinStats.set(fname, { artists: new Set(), songs: new Set() })
        }
        const songKey = canonicalSongKey(fe.songTitle, fe.artist)
        const artistKey = fe.artist.toLowerCase()

        if (mySongKeys.has(songKey)) {
          if (!sharedSongsMap.has(songKey)) sharedSongsMap.set(songKey, new Set())
          sharedSongsMap.get(songKey)!.add(fname)
          twinStats.get(fname)!.songs.add(songKey)
        }
        if (myArtistMap.has(artistKey)) {
          if (!sharedArtistsMap.has(artistKey)) sharedArtistsMap.set(artistKey, new Set())
          sharedArtistsMap.get(artistKey)!.add(fname)
          twinStats.get(fname)!.artists.add(artistKey)
        }
      })

      const sharedSongs = Array.from(sharedSongsMap.entries())
        .map(([key, friends]) => ({
          ...mySongKeys.get(key)!,
          friends: Array.from(friends),
        }))
        .sort((a, b) => b.friends.length - a.friends.length)
        .slice(0, 5)

      const sharedArtists = Array.from(sharedArtistsMap.entries())
        .map(([key, friends]) => ({
          artist: myArtistMap.get(key)!,
          friends: Array.from(friends),
        }))
        .sort((a, b) => b.friends.length - a.friends.length)
        .slice(0, 6)

      const rankedTwins = Array.from(twinStats.entries())
        .map(([name, s]) => ({
          name,
          sharedArtists: s.artists.size,
          sharedSongs: s.songs.size,
          score: s.songs.size * 3 + s.artists.size,
        }))
        .filter((t) => t.score > 0)
        .sort((a, b) => b.score - a.score)

      if (rankedTwins.length > 0 || sharedSongs.length > 0 || sharedArtists.length > 0) {
        flockOverlap = {
          musicalTwin: rankedTwins[0]
            ? {
                name: rankedTwins[0].name,
                sharedArtists: rankedTwins[0].sharedArtists,
                sharedSongs: rankedTwins[0].sharedSongs,
              }
            : null,
          friendCandidates: Array.from(new Set(Array.from(friendNameMap.values()))),
          sharedSongs,
          sharedArtists,
        }
      }
    }

    return NextResponse.json({
      year: yearNum,
      totalEntries,
      uniqueArtists: uniqueArtistsSet.size,
      uniqueSongs: songMap.size,
      totalMinutes,
      busiestMonth,
      longestStreak,
      topArtists,
      topArtistsBySeason,
      topSongs,
      tournamentSongs,
      tieBreakerSongs,
      isTiedAtTop: tiedAtTop.length >= 2,
      returningArtists,
      topPeople,
      mostMentionedPerson,
      moodBreakdown,
      colorPalette,
      musicalEra,
      tasteProfile: {
        avgPopularity,
        popularityLabel,
        explicitRate,
      },
      mostVibedSong,
      flockOverlap,
      seasonalData,
    })
  } catch (error: any) {
    console.error('[wrapped] Error:', error?.message || error)
    return NextResponse.json(
      { error: 'Failed to fetch wrapped data', message: error?.message },
      { status: 500 }
    )
  }
}
