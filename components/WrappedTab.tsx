'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useUser } from '@clerk/nextjs'
import Image from 'next/image'
import { X, Share2, Download, ChevronLeft, ChevronRight, Trophy, RotateCcw } from 'lucide-react'
import ThemeBird from './ThemeBird'
import SpotifyAttribution from './SpotifyAttribution'
import PreviewButton, { stopActivePreview } from './PreviewButton'
import { useTheme, getBirdLogo } from '@/lib/theme'

interface TournamentSong {
  songTitle: string
  artist: string
  count: number
  albumArt: string | null
  firstDate: string
  seed: number
}

interface WrappedData {
  year: number
  totalEntries: number
  uniqueArtists: number
  uniqueSongs: number
  totalMinutes: number
  busiestMonth: { month: string; count: number } | null
  longestStreak: number
  topArtists: Array<{ artist: string; count: number; albumArt?: string | null; topSong?: string | null }>
  topArtistsBySeason: Record<string, Array<{ artist: string; count: number }>>
  topSongs: Array<{ songTitle: string; artist: string; count: number; albumArt: string | null }>
  tournamentSongs?: TournamentSong[]
  returningArtists: Array<{ artist: string; monthCount: number; totalCount: number }>
  topPeople: Array<{ name: string; count: number }>
  mostMentionedPerson: { name: string; count: number } | null
  moodBreakdown?: Array<{ mood: string; count: number; percent: number }>
  colorPalette?: string[]
  musicalEra?: {
    averageYear: number
    oldestSong: { songTitle: string; artist: string; year: number; albumArt: string | null }
    newestSong: { songTitle: string; artist: string; year: number; albumArt: string | null }
  } | null
  tasteProfile?: {
    avgPopularity: number | null
    popularityLabel: string | null
    explicitRate: number
  }
  mostVibedSong?: {
    songTitle: string
    artist: string
    albumArt: string | null
    vibeCount: number
    date: string
  } | null
  flockOverlap?: {
    musicalTwin: { name: string; sharedArtists: number; sharedSongs: number } | null
    friendCandidates?: string[]
    sharedSongs: Array<{ songTitle: string; artist: string; albumArt: string | null; friends: string[] }>
    sharedArtists: Array<{ artist: string; friends: string[] }>
  } | null
  seasonalData?: Record<
    'winter' | 'spring' | 'summer' | 'fall',
    { artists: string[]; songs: Array<{ songTitle: string; artist: string; albumArt?: string | null }> }
  >
}

interface WrappedTabProps {
  half?: boolean
  onClose?: () => void
}

type ShareCardKind = 'overview' | 'artists' | 'songs'

/** Smooth count-up number for slide entrances */
function CountUp({
  target,
  duration = 700,
  suffix = '',
  formatCommas = true,
}: {
  target: number
  duration?: number
  suffix?: string
  formatCommas?: boolean
}) {
  const [val, setVal] = useState(0)

  useEffect(() => {
    let start: number | null = null
    let raf = 0
    const step = (ts: number) => {
      if (start === null) start = ts
      const progress = Math.min(1, (ts - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setVal(Math.round(eased * target))
      if (progress < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  return (
    <>
      {formatCommas ? val.toLocaleString() : String(val)}
      {suffix}
    </>
  )
}

/** Build initial tournament bracket pairs from seeded songs */
function buildInitialPairs(songs: TournamentSong[]): Array<[TournamentSong, TournamentSong]> {
  if (songs.length >= 8) {
    return [
      [songs[0], songs[7]], // 1 vs 8
      [songs[3], songs[4]], // 4 vs 5
      [songs[1], songs[6]], // 2 vs 7
      [songs[2], songs[5]], // 3 vs 6
    ]
  }
  if (songs.length >= 4) {
    return [
      [songs[0], songs[3]], // 1 vs 4
      [songs[1], songs[2]], // 2 vs 3
    ]
  }
  if (songs.length >= 2) {
    return [[songs[0], songs[1]]]
  }
  return []
}

function getRoundLabel(matchCount: number): string {
  if (matchCount === 1) return 'Championship Final'
  if (matchCount === 2) return 'Semifinals'
  return 'Quarterfinals'
}

async function loadCorsImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null
  return new Promise((resolve) => {
    const img = new window.Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export default function WrappedTab({ half = false, onClose }: WrappedTabProps = {}) {
  const { user, isLoaded } = useUser()
  const { currentTheme } = useTheme()
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear())
  const [wrappedData, setWrappedData] = useState<WrappedData | null>(null)
  const [availableYears, setAvailableYears] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [currentCard, setCurrentCard] = useState(0)
  const [touchStartX, setTouchStartX] = useState<number | null>(null)
  const [sharing, setSharing] = useState(false)
  const [twinGuess, setTwinGuess] = useState<string | null>(null)
  const [activeShareCard, setActiveShareCard] = useState<ShareCardKind>('overview')
  const [activeSeason, setActiveSeason] = useState<'winter' | 'spring' | 'summer' | 'fall'>('winter')

  // Tournament state
  const [roundPairs, setRoundPairs] = useState<Array<[TournamentSong, TournamentSong]>>([])
  const [matchIdx, setMatchIdx] = useState(0)
  const [roundWinners, setRoundWinners] = useState<TournamentSong[]>([])
  const [highlightedWinnerKey, setHighlightedWinnerKey] = useState<string | null>(null)
  const [champion, setChampion] = useState<TournamentSong | null>(null)

  const initTournament = useCallback((songs: TournamentSong[] | undefined) => {
    if (!songs || songs.length < 2) {
      setRoundPairs([])
      setMatchIdx(0)
      setRoundWinners([])
      setHighlightedWinnerKey(null)
      setChampion(null)
      return
    }
    setRoundPairs(buildInitialPairs(songs))
    setMatchIdx(0)
    setRoundWinners([])
    setHighlightedWinnerKey(null)
    setChampion(null)
  }, [])

  const fetchWrappedData = useCallback(async () => {
    if (!user || !isLoaded) return
    setLoading(true)
    try {
      const res = await fetch(`/api/wrapped?year=${currentYear}${half ? '&half=1' : ''}`)
      const data = await res.json()
      if (res.ok) {
        setWrappedData(data)
        setCurrentCard(0)
        setTwinGuess(null)
        setActiveShareCard('overview')
        initTournament(data.tournamentSongs)
      } else {
        setWrappedData(null)
        if (data.availableYears) setAvailableYears(data.availableYears)
      }
    } catch (error) {
      console.error('Error fetching wrapped data:', error)
    } finally {
      setLoading(false)
    }
  }, [currentYear, half, isLoaded, user, initTournament])

  useEffect(() => {
    if (isLoaded && user) {
      fetchWrappedData()
    }
  }, [fetchWrappedData, isLoaded, user])

  const cards = useMemo((): string[] => {
    if (!wrappedData) return []
    const list: string[] = ['opening', 'numbers']
    if (wrappedData.topArtists.length > 0) list.push('topArtists')
    if (wrappedData.tournamentSongs && wrappedData.tournamentSongs.length >= 2) {
      list.push('tournament')
    } else if (wrappedData.topSongs.length > 0) {
      list.push('topSongs')
    }
    if (
      (wrappedData.moodBreakdown && wrappedData.moodBreakdown.length > 0) ||
      (wrappedData.colorPalette && wrappedData.colorPalette.length > 0)
    ) {
      list.push('moodAura')
    }
    if (wrappedData.musicalEra || wrappedData.tasteProfile?.avgPopularity !== null) {
      list.push('era')
    }
    if (wrappedData.seasonalData) list.push('seasons')
    if (wrappedData.flockOverlap || wrappedData.mostVibedSong) list.push('flock')
    if (wrappedData.mostMentionedPerson) list.push('people')
    list.push('summary')
    return list
  }, [wrappedData])

  const totalCards = cards.length
  const cardType = cards[currentCard] || 'opening'

  const nextCard = useCallback(() => {
    stopActivePreview()
    setCurrentCard((c) => (c < totalCards - 1 ? c + 1 : c))
  }, [totalCards])

  const prevCard = useCallback(() => {
    stopActivePreview()
    setCurrentCard((c) => (c > 0 ? c - 1 : c))
  }, [])

  // Advance a tournament winner to the next match / round
  const commitMatchWinner = useCallback(
    (winner: TournamentSong) => {
      const nextWinners = [...roundWinners, winner]
      if (matchIdx + 1 < roundPairs.length) {
        setRoundWinners(nextWinners)
        setMatchIdx(matchIdx + 1)
        setHighlightedWinnerKey(null)
      } else if (nextWinners.length === 1) {
        setChampion(nextWinners[0])
        setHighlightedWinnerKey(null)
      } else {
        // Pair up winners for the next round
        const nextRound: Array<[TournamentSong, TournamentSong]> = []
        for (let i = 0; i < nextWinners.length; i += 2) {
          if (nextWinners[i + 1]) {
            nextRound.push([nextWinners[i], nextWinners[i + 1]])
          }
        }
        setRoundPairs(nextRound)
        setRoundWinners([])
        setMatchIdx(0)
        setHighlightedWinnerKey(null)
      }
    },
    [matchIdx, roundPairs.length, roundWinners]
  )

  // Auto-watch non-tied matchups on the tournament slide!
  useEffect(() => {
    if (cardType !== 'tournament' || champion || roundPairs.length === 0) return
    const pair = roundPairs[matchIdx]
    if (!pair) return
    const [a, b] = pair
    if (a.count === b.count) return // Tied -> pause for user decision!

    const winner = a.count > b.count ? a : b
    const winnerKey = `${winner.songTitle}::${winner.artist}`

    const highlightTimer = setTimeout(() => {
      setHighlightedWinnerKey(winnerKey)
    }, 900)

    const advanceTimer = setTimeout(() => {
      commitMatchWinner(winner)
    }, 1750)

    return () => {
      clearTimeout(highlightTimer)
      clearTimeout(advanceTimer)
    }
  }, [cardType, champion, roundPairs, matchIdx, commitMatchWinner])

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') nextCard()
      if (e.key === 'ArrowLeft') prevCard()
      if (e.key === 'Escape' && onClose) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [nextCard, prevCard, onClose])

  // Ordered Top Songs (puts Tournament Champion #1 if user crowned one!)
  const finalTopSongs = useMemo(() => {
    if (!wrappedData) return []
    const base = wrappedData.topSongs
    if (!champion) return base
    const rest = base.filter(
      (s) => !(s.songTitle === champion.songTitle && s.artist === champion.artist)
    )
    return [champion, ...rest].slice(0, 5)
  }, [wrappedData, champion])

  // Render crisp 1080x1350 PNG for the selected share card (Overview, Top Artists, or Top Songs) with album art!
  const handleShareCard = async (kind: ShareCardKind) => {
    if (!wrappedData || sharing) return
    setSharing(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = 1080
      canvas.height = 1350
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const primaryTint = wrappedData.colorPalette?.[0] || '#C86428'
      const secondaryTint = wrappedData.colorPalette?.[1] || '#E8A066'

      // Base background
      ctx.fillStyle = '#13110F'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      // Ambient top-left + bottom-right color glow
      const grad1 = ctx.createRadialGradient(260, 200, 30, 260, 200, 740)
      grad1.addColorStop(0, primaryTint + '55')
      grad1.addColorStop(1, '#13110F00')
      ctx.fillStyle = grad1
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      const grad2 = ctx.createRadialGradient(860, 1120, 30, 860, 1120, 620)
      grad2.addColorStop(0, secondaryTint + '33')
      grad2.addColorStop(1, '#13110F00')
      ctx.fillStyle = grad2
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      // Helper to draw rounded image
      const drawRoundedImg = (img: HTMLImageElement | null, x: number, y: number, size: number, radius: number) => {
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(x, y, size, size, radius)
        ctx.clip()
        if (img) {
          ctx.drawImage(img, x, y, size, size)
        } else {
          ctx.fillStyle = '#2A2622'
          ctx.fillRect(x, y, size, size)
        }
        ctx.restore()
      }

      // Header
      ctx.fillStyle = '#E8A066'
      ctx.font = '600 24px system-ui, -apple-system, sans-serif'
      const subtitle =
        kind === 'artists'
          ? 'TOP ARTISTS'
          : kind === 'songs'
          ? 'TOP SONGS'
          : half
          ? 'SONGBIRD MIDYEAR REWIND'
          : 'SONGBIRD WRAPPED'
      ctx.fillText(subtitle, 84, 112)

      ctx.fillStyle = '#EFECE6'
      ctx.font = '700 80px system-ui, -apple-system, sans-serif'
      ctx.fillText(String(wrappedData.year), 84, 200)

      // Palette bar
      const palette = wrappedData.colorPalette?.slice(0, 6) || ['#C86428', '#E8A066', '#6CA0DC', '#9CB071']
      palette.forEach((hex, idx) => {
        ctx.fillStyle = hex
        ctx.beginPath()
        ctx.roundRect(84 + idx * 62, 234, 48, 14, 7)
        ctx.fill()
      })

      if (kind === 'overview') {
        const definingSong = finalTopSongs[0]
        const coverImg = await loadCorsImage(definingSong?.albumArt)

        // Hero Defining Song with large album cover
        if (definingSong) {
          drawRoundedImg(coverImg, 84, 296, 260, 28)
          ctx.fillStyle = '#9A948B'
          ctx.font = '600 22px system-ui, -apple-system, sans-serif'
          ctx.fillText(champion ? 'TOURNAMENT CHAMPION' : 'SONG OF THE YEAR', 380, 358)

          ctx.fillStyle = '#EFECE6'
          ctx.font = '700 44px system-ui, -apple-system, sans-serif'
          ctx.fillText(definingSong.songTitle.slice(0, 22), 380, 422)

          ctx.fillStyle = '#B8B2A8'
          ctx.font = '500 30px system-ui, -apple-system, sans-serif'
          ctx.fillText(definingSong.artist.slice(0, 28), 380, 472)

          ctx.fillStyle = '#E8A066'
          ctx.font = '600 26px system-ui, -apple-system, sans-serif'
          ctx.fillText(`Logged ${definingSong.count}×`, 380, 524)
        }

        // Stats strip: Songs | Artists | Top Mood (or Era)
        ctx.fillStyle = 'rgba(255,255,255,0.08)'
        ctx.fillRect(84, 608, 912, 2)

        const topMood = wrappedData.moodBreakdown?.[0]?.mood || (wrappedData.musicalEra ? String(wrappedData.musicalEra.averageYear) : '—')
        const thirdLabel = wrappedData.moodBreakdown?.[0] ? 'TOP MOOD' : 'ERA'

        const stats = [
          { label: 'SONGS', value: String(wrappedData.totalEntries) },
          { label: 'ARTISTS', value: String(wrappedData.uniqueArtists) },
          { label: thirdLabel, value: topMood },
        ]
        stats.forEach((st, i) => {
          const x = 84 + i * 316
          ctx.fillStyle = '#9A948B'
          ctx.font = '600 22px system-ui, -apple-system, sans-serif'
          ctx.fillText(st.label, x, 668)
          ctx.fillStyle = '#EFECE6'
          ctx.font = '700 58px system-ui, -apple-system, sans-serif'
          ctx.fillText(st.value, x, 738)
        })

        ctx.fillStyle = 'rgba(255,255,255,0.08)'
        ctx.fillRect(84, 792, 912, 2)

        // Top 3 Artists compact list
        ctx.fillStyle = '#9A948B'
        ctx.font = '600 22px system-ui, -apple-system, sans-serif'
        ctx.fillText('TOP ARTISTS', 84, 854)

        wrappedData.topArtists.slice(0, 3).forEach((item, idx) => {
          const y = 918 + idx * 72
          ctx.fillStyle = '#9A948B'
          ctx.font = '600 28px system-ui, -apple-system, sans-serif'
          ctx.fillText(`${idx + 1}`, 84, y)
          ctx.fillStyle = '#EFECE6'
          ctx.font = '600 34px system-ui, -apple-system, sans-serif'
          ctx.fillText(item.artist.slice(0, 28), 140, y)
          ctx.fillStyle = '#E8A066'
          ctx.font = '600 28px system-ui, -apple-system, sans-serif'
          ctx.fillText(`${item.count}×`, 920, y)
        })

        if (wrappedData.musicalEra) {
          ctx.fillStyle = '#9A948B'
          ctx.font = '500 26px system-ui, -apple-system, sans-serif'
          ctx.fillText(`Soundtrack era: ${wrappedData.musicalEra.averageYear}`, 84, 1184)
        }
      } else if (kind === 'artists') {
        const artistImgs = await Promise.all(
          wrappedData.topArtists.slice(0, 5).map((a) => loadCorsImage(a.albumArt))
        )
        wrappedData.topArtists.slice(0, 5).forEach((item, idx) => {
          const y = 300 + idx * 176
          ctx.fillStyle = 'rgba(255,255,255,0.05)'
          ctx.beginPath()
          ctx.roundRect(84, y, 912, 148, 24)
          ctx.fill()

          drawRoundedImg(artistImgs[idx], 108, y + 20, 108, 18)

          ctx.fillStyle = '#E8A066'
          ctx.font = '700 28px system-ui, -apple-system, sans-serif'
          ctx.fillText(`#${idx + 1}`, 244, y + 62)

          ctx.fillStyle = '#EFECE6'
          ctx.font = '600 38px system-ui, -apple-system, sans-serif'
          ctx.fillText(item.artist.slice(0, 24), 244, y + 110)

          ctx.fillStyle = '#9A948B'
          ctx.font = '600 30px system-ui, -apple-system, sans-serif'
          ctx.fillText(`${item.count} days`, 840, y + 86)
        })
      } else {
        const songImgs = await Promise.all(
          finalTopSongs.slice(0, 5).map((s) => loadCorsImage(s.albumArt))
        )
        finalTopSongs.slice(0, 5).forEach((item, idx) => {
          const y = 300 + idx * 176
          ctx.fillStyle = idx === 0 ? 'rgba(232, 160, 102, 0.14)' : 'rgba(255,255,255,0.05)'
          ctx.beginPath()
          ctx.roundRect(84, y, 912, 148, 24)
          ctx.fill()

          drawRoundedImg(songImgs[idx], 108, y + 20, 108, 18)

          ctx.fillStyle = idx === 0 ? '#E8A066' : '#9A948B'
          ctx.font = '700 24px system-ui, -apple-system, sans-serif'
          ctx.fillText(idx === 0 && champion ? '#1 CHAMPION' : `#${idx + 1}`, 244, y + 50)

          ctx.fillStyle = '#EFECE6'
          ctx.font = '600 34px system-ui, -apple-system, sans-serif'
          ctx.fillText(item.songTitle.slice(0, 26), 244, y + 92)

          ctx.fillStyle = '#9A948B'
          ctx.font = '400 26px system-ui, -apple-system, sans-serif'
          ctx.fillText(item.artist.slice(0, 30), 244, y + 128)

          ctx.fillStyle = '#E8A066'
          ctx.font = '600 28px system-ui, -apple-system, sans-serif'
          ctx.fillText(`${item.count}×`, 916, y + 86)
        })
      }

      // Footer
      ctx.fillStyle = '#9A948B'
      ctx.font = '500 24px system-ui, -apple-system, sans-serif'
      ctx.fillText('SongBird  |  Remember your life through music', 84, 1284)

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      )
      if (!blob) return

      const file = new File([blob], `songbird-wrapped-${wrappedData.year}-${kind}.png`, {
        type: 'image/png',
      })

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `SongBird Wrapped ${wrappedData.year}`,
          files: [file],
        })
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `songbird-wrapped-${wrappedData.year}-${kind}.png`
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (err) {
      console.error('Error sharing Wrapped card:', err)
    } finally {
      setSharing(false)
    }
  }

  // Soft per-slide ambient color pulled from the user's own album palette
  const slideTint = (() => {
    const palette = wrappedData?.colorPalette || []
    if (palette.length === 0) return '#C86428'
    return palette[currentCard % palette.length]
  })()

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-4 px-6 text-center">
        <ThemeBird size={64} state="bounce" />
        <p className="text-xl font-medium text-text">Gathering {currentYear}...</p>
        <p className="text-sm text-text-muted">Building your tournament, moods, and flock overlaps</p>
      </div>
    )
  }

  if (!wrappedData) {
    const yearChoices =
      availableYears.length > 0
        ? availableYears
        : Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i)

    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] px-6 text-center">
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close Wrapped"
            className="fixed top-4 right-4 w-9 h-9 rounded-full bg-surface border border-white/10 flex items-center justify-center text-text-muted hover:text-text"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <ThemeBird size={64} state="curious" />
        <h2 className="text-2xl font-medium text-text mt-4">No entries for {currentYear}</h2>
        <p className="text-sm text-text-muted mt-1 mb-5">Pick another year to view your Wrapped.</p>
        <div className="flex flex-wrap justify-center gap-2">
          {yearChoices.map((yr) => (
            <button
              key={yr}
              onClick={() => setCurrentYear(yr)}
              className={`px-4 py-2 rounded-full text-sm font-medium border transition-colors ${
                yr === currentYear
                  ? 'bg-primary border-primary text-white'
                  : 'bg-surface border-white/10 text-text hover:bg-card'
              }`}
            >
              {yr}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const renderSlide = () => {
    switch (cardType) {
      case 'opening':
        return (
          <div key="opening" className="text-center">
            <div className="flex justify-center mb-6 animate-wrapped-pop">
              <ThemeBird size={88} state="float" showParticles={false} />
            </div>
            <p
              className="text-xs uppercase tracking-[0.2em] text-accent font-medium mb-2 animate-wrapped-rise"
              style={{ animationDelay: '80ms' }}
            >
              {half ? 'Midyear Rewind' : 'SongBird Wrapped'}
            </p>
            <h1
              className="text-6xl font-semibold tracking-tight text-text mb-3 animate-wrapped-rise"
              style={{ animationDelay: '160ms' }}
            >
              {wrappedData.year}
            </h1>
            <p
              className="text-sm text-text-muted max-w-xs mx-auto leading-relaxed animate-wrapped-rise"
              style={{ animationDelay: '240ms' }}
            >
              {half
                ? 'January through June. The songs you chose to remember.'
                : 'A year of days, remembered one song at a time.'}
            </p>
            {wrappedData.colorPalette && wrappedData.colorPalette.length > 0 && (
              <div
                className="flex justify-center gap-1.5 mt-8 animate-wrapped-rise"
                style={{ animationDelay: '340ms' }}
              >
                {wrappedData.colorPalette.slice(0, 6).map((hex, i) => (
                  <span
                    key={hex}
                    className="w-7 h-2 rounded-full animate-wrapped-pop"
                    style={{ backgroundColor: hex, animationDelay: `${380 + i * 60}ms` }}
                  />
                ))}
              </div>
            )}
          </div>
        )

      case 'numbers':
        return (
          <div key="numbers">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Your Year in Numbers
            </p>
            <h2
              className="text-4xl font-semibold tracking-tight text-text leading-tight mb-7 animate-wrapped-rise"
              style={{ animationDelay: '80ms' }}
            >
              <CountUp target={wrappedData.totalEntries} /> songs logged
            </h2>

            <div className="grid grid-cols-2 gap-3">
              {[
                { val: wrappedData.uniqueArtists, label: 'Unique artists', isNum: true },
                { val: wrappedData.uniqueSongs, label: 'Distinct tracks', isNum: true },
                ...(wrappedData.totalMinutes > 0
                  ? [{ val: wrappedData.totalMinutes, label: 'Minutes of songs', isNum: true }]
                  : []),
                ...(wrappedData.busiestMonth
                  ? [
                      {
                        val: wrappedData.busiestMonth.month,
                        label: `Most active (${wrappedData.busiestMonth.count})`,
                        isNum: false,
                      },
                    ]
                  : []),
              ].map((stat, i) => (
                <div
                  key={stat.label}
                  className="bg-surface/85 border border-white/[0.08] rounded-2xl p-4 animate-wrapped-rise"
                  style={{ animationDelay: `${160 + i * 80}ms` }}
                >
                  <div className="text-2xl font-semibold tracking-tight text-text">
                    {stat.isNum ? <CountUp target={stat.val as number} /> : stat.val}
                  </div>
                  <div className="text-xs text-text-muted mt-1">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        )

      case 'topArtists': {
        const count = wrappedData.topArtists.length
        return (
          <div key="topArtists">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Top Artists
            </p>
            <h2
              className="text-3xl font-semibold tracking-tight text-text mb-6 animate-wrapped-rise"
              style={{ animationDelay: '70ms' }}
            >
              The voices of {wrappedData.year}
            </h2>
            <div className="space-y-2.5">
              {wrappedData.topArtists.map((item, idx) => {
                // Countdown reveal: #5 appears first, #4 next, ..., #1 last!
                const revealOrder = count - 1 - idx
                const delayMs = 200 + revealOrder * 340
                const isFirst = idx === 0
                return (
                  <div
                    key={item.artist}
                    className={`flex items-center gap-3.5 rounded-2xl p-3 border ${
                      isFirst
                        ? 'bg-accent/10 border-accent/35 animate-wrapped-pop'
                        : 'bg-surface/85 border-white/[0.07] animate-wrapped-rise'
                    }`}
                    style={{ animationDelay: `${delayMs}ms` }}
                  >
                    <span
                      className={`w-5 text-xs font-semibold text-center ${
                        isFirst ? 'text-accent' : 'text-text-muted'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    {item.albumArt && (
                      <Image
                        src={item.albumArt}
                        alt={item.artist}
                        width={46}
                        height={46}
                        className="rounded-xl object-cover aspect-square flex-shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-text text-[15px] truncate">{item.artist}</div>
                      {item.topSong ? (
                        <div className="text-xs text-text-muted truncate">
                          Top song: {item.topSong}
                        </div>
                      ) : null}
                    </div>
                    <span className="text-xs font-medium text-accent flex-shrink-0">
                      {item.count} {item.count === 1 ? 'day' : 'days'}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )
      }

      case 'tournament': {
        const allField = wrappedData.tournamentSongs || []

        if (champion) {
          return (
            <div key="tournament-champion" className="text-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/15 text-accent text-xs font-medium mb-3 animate-wrapped-pop">
                <Trophy className="w-3.5 h-3.5" />
                Song of {wrappedData.year}
              </div>

              <div className="bg-surface/90 border border-accent/30 rounded-2xl p-5 mb-4 animate-wrapped-pop">
                {champion.albumArt && (
                  <Image
                    src={champion.albumArt}
                    alt={champion.songTitle}
                    width={132}
                    height={132}
                    className="rounded-xl mx-auto mb-3.5 object-cover aspect-square border border-white/10 shadow-xl"
                  />
                )}
                <div className="text-xl font-semibold tracking-tight text-text">
                  {champion.songTitle}
                </div>
                <div className="text-sm text-text-muted mt-0.5">{champion.artist}</div>
                <div className="text-xs font-medium text-accent mt-1.5">
                  #{champion.seed} seed, logged {champion.count} {champion.count === 1 ? 'time' : 'times'}
                </div>

                {/* 30-second audio snippet for your #1 Song of the Year */}
                <div
                  className="mt-4 flex justify-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <PreviewButton
                    songTitle={champion.songTitle}
                    artist={champion.artist}
                    birdImage={getBirdLogo(currentTheme.id)}
                    birdSize={42}
                  />
                </div>
              </div>

              {/* Reveal the full counts at the end */}
              <div className="bg-surface/75 border border-white/[0.07] rounded-2xl p-3 text-left max-h-36 overflow-y-auto animate-wrapped-rise">
                <div className="text-[11px] uppercase tracking-wider text-text-muted mb-2 px-1">
                  Final Tournament Counts
                </div>
                <div className="space-y-1.5">
                  {allField.map((s) => (
                    <div
                      key={`${s.songTitle}-${s.artist}`}
                      className="flex items-center justify-between gap-2 text-xs px-1"
                    >
                      <span className="text-text truncate">
                        <span className="text-text-muted mr-1.5">#{s.seed}</span>
                        {s.songTitle}
                      </span>
                      <span className="text-accent font-medium flex-shrink-0">{s.count}×</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  stopActivePreview()
                  initTournament(allField)
                }}
                className="mt-3 inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Replay tournament
              </button>
            </div>
          )
        }

        const pair = roundPairs[matchIdx]
        if (!pair) return null
        const [songA, songB] = pair
        const isTied = songA.count === songB.count
        const roundName = getRoundLabel(roundPairs.length)

        return (
          <div key={`match-${roundPairs.length}-${matchIdx}`}>
            <div className="flex items-center justify-between mb-1.5 animate-wrapped-rise">
              <span className="text-xs uppercase tracking-[0.18em] text-accent font-medium">
                {roundName} ({matchIdx + 1} of {roundPairs.length})
              </span>
              {!isTied && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    const winner = songA.count > songB.count ? songA : songB
                    commitMatchWinner(winner)
                  }}
                  className="text-[11px] text-text-muted hover:text-text"
                >
                  Skip →
                </button>
              )}
            </div>

            <h2 className="text-2xl font-semibold tracking-tight text-text mb-1 animate-wrapped-rise">
              Your Song of {wrappedData.year}
            </h2>
            <p className="text-xs text-text-muted mb-5 animate-wrapped-rise">
              {isTied
                ? 'Both songs tied on plays. Tap the one that moves on.'
                : 'Watching your top songs face off. Play counts unlock at the end.'}
            </p>

            <div className="space-y-3">
              {[songA, songB].map((song, idx) => {
                const key = `${song.songTitle}::${song.artist}`
                const isWinner = highlightedWinnerKey === key
                const isLoser = highlightedWinnerKey !== null && !isWinner
                return (
                  <button
                    key={`${key}-${idx}`}
                    type="button"
                    disabled={!isTied}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (!isTied) return
                      setHighlightedWinnerKey(key)
                      setTimeout(() => commitMatchWinner(song), 420)
                    }}
                    className={`w-full flex items-center gap-3.5 rounded-2xl p-3.5 text-left border transition-all duration-300 animate-wrapped-pop ${
                      isWinner
                        ? 'bg-accent/15 border-accent scale-[1.02]'
                        : isLoser
                        ? 'bg-surface/40 border-white/[0.04] opacity-40 scale-[0.98]'
                        : isTied
                        ? 'bg-surface/90 hover:bg-card border-white/15 hover:border-accent/60 active:scale-[0.99] cursor-pointer'
                        : 'bg-surface/85 border-white/[0.08]'
                    }`}
                    style={{ animationDelay: `${idx * 100}ms` }}
                  >
                    {song.albumArt && (
                      <Image
                        src={song.albumArt}
                        alt={song.songTitle}
                        width={64}
                        height={64}
                        className="rounded-xl object-cover aspect-square flex-shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-text-muted">#{song.seed}</span>
                        {isWinner && (
                          <span className="text-[11px] font-medium text-accent">Advances →</span>
                        )}
                      </div>
                      <div className="text-[15px] font-medium text-text truncate mt-0.5">
                        {song.songTitle}
                      </div>
                      <div className="text-xs text-text-muted truncate">{song.artist}</div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )
      }

      case 'topSongs':
        return (
          <div key="topSongs">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Top Songs
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-text mb-6 animate-wrapped-rise">
              On repeat this year
            </h2>
            <div className="space-y-2.5">
              {wrappedData.topSongs.map((item, idx) => (
                <div
                  key={`${item.songTitle}-${item.artist}`}
                  className="flex items-center gap-3.5 bg-surface/85 border border-white/[0.07] rounded-2xl p-3 animate-wrapped-rise"
                  style={{ animationDelay: `${100 + idx * 80}ms` }}
                >
                  <span className="w-5 text-xs font-medium text-text-muted text-center">
                    {idx + 1}
                  </span>
                  {item.albumArt && (
                    <Image
                      src={item.albumArt}
                      alt={item.songTitle}
                      width={48}
                      height={48}
                      className="rounded-xl object-cover aspect-square flex-shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-text text-[15px] truncate">{item.songTitle}</div>
                    <div className="text-xs text-text-muted truncate">{item.artist}</div>
                  </div>
                  <span className="text-xs font-medium text-accent flex-shrink-0">
                    {item.count}×
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-center">
              <SpotifyAttribution variant="minimal" />
            </div>
          </div>
        )

      case 'moodAura':
        return (
          <div key="moodAura">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Mood & Color Aura
            </p>
            <h2
              className="text-3xl font-semibold tracking-tight text-text mb-6 animate-wrapped-rise"
              style={{ animationDelay: '70ms' }}
            >
              How {wrappedData.year} felt
            </h2>

            {wrappedData.moodBreakdown && wrappedData.moodBreakdown.length > 0 && (
              <div className="space-y-3 mb-6">
                {wrappedData.moodBreakdown.map((m, idx) => (
                  <div
                    key={m.mood}
                    className="space-y-1.5 animate-wrapped-rise"
                    style={{ animationDelay: `${120 + idx * 70}ms` }}
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-text font-medium">{m.mood}</span>
                      <span className="text-xs text-text-muted">
                        {m.count} ({m.percent}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-accent rounded-full animate-wrapped-bar"
                        style={{
                          width: `${m.percent}%`,
                          animationDelay: `${200 + idx * 80}ms`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {wrappedData.colorPalette && wrappedData.colorPalette.length > 0 && (
              <div
                className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 animate-wrapped-rise"
                style={{ animationDelay: '320ms' }}
              >
                <p className="text-xs text-text-muted mb-3">
                  Your year's album artwork palette
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {wrappedData.colorPalette.slice(0, 8).map((hex, i) => (
                    <div
                      key={hex}
                      className="h-12 rounded-xl border border-white/10 animate-wrapped-pop"
                      style={{ backgroundColor: hex, animationDelay: `${360 + i * 50}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )

      case 'era':
        return (
          <div key="era">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Release Timeline
            </p>
            {wrappedData.musicalEra && (
              <>
                <h2
                  className="text-3xl font-semibold tracking-tight text-text leading-tight mb-1.5 animate-wrapped-rise"
                  style={{ animationDelay: '70ms' }}
                >
                  Average release year:{' '}
                  <CountUp target={wrappedData.musicalEra.averageYear} formatCommas={false} />
                </h2>
                <p
                  className="text-xs text-text-muted mb-5 animate-wrapped-rise"
                  style={{ animationDelay: '110ms' }}
                >
                  The average release year across every song you logged in {wrappedData.year}.
                </p>
                <div className="space-y-3 mb-5">
                  <div
                    className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 flex items-center gap-3.5 animate-wrapped-rise"
                    style={{ animationDelay: '150ms' }}
                  >
                    {wrappedData.musicalEra.oldestSong.albumArt && (
                      <Image
                        src={wrappedData.musicalEra.oldestSong.albumArt}
                        alt={wrappedData.musicalEra.oldestSong.songTitle}
                        width={48}
                        height={48}
                        className="rounded-lg object-cover aspect-square flex-shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] uppercase tracking-wider text-text-muted">
                        Oldest throwback ({wrappedData.musicalEra.oldestSong.year})
                      </div>
                      <div className="font-medium text-text text-sm truncate">
                        {wrappedData.musicalEra.oldestSong.songTitle}
                      </div>
                      <div className="text-xs text-text-muted truncate">
                        {wrappedData.musicalEra.oldestSong.artist}
                      </div>
                    </div>
                  </div>
                  <div
                    className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 flex items-center gap-3.5 animate-wrapped-rise"
                    style={{ animationDelay: '230ms' }}
                  >
                    {wrappedData.musicalEra.newestSong.albumArt && (
                      <Image
                        src={wrappedData.musicalEra.newestSong.albumArt}
                        alt={wrappedData.musicalEra.newestSong.songTitle}
                        width={48}
                        height={48}
                        className="rounded-lg object-cover aspect-square flex-shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] uppercase tracking-wider text-text-muted">
                        Freshest release ({wrappedData.musicalEra.newestSong.year})
                      </div>
                      <div className="font-medium text-text text-sm truncate">
                        {wrappedData.musicalEra.newestSong.songTitle}
                      </div>
                      <div className="text-xs text-text-muted truncate">
                        {wrappedData.musicalEra.newestSong.artist}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {wrappedData.tasteProfile?.avgPopularity !== null &&
              wrappedData.tasteProfile?.avgPopularity !== undefined && (
                <div
                  className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 animate-wrapped-rise"
                  style={{ animationDelay: '310ms' }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-text-muted">Mainstream index</span>
                    <span className="text-xs font-medium text-accent">
                      {wrappedData.tasteProfile.popularityLabel}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-accent rounded-full animate-wrapped-bar"
                      style={{
                        width: `${wrappedData.tasteProfile.avgPopularity}%`,
                        animationDelay: '380ms',
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-text-muted mt-1.5">
                    <span>Deep cuts</span>
                    <span>{wrappedData.tasteProfile.avgPopularity} / 100</span>
                    <span>Chart toppers</span>
                  </div>
                </div>
              )}
          </div>
        )

      case 'seasons': {
        const seasonMeta = [
          { key: 'winter', label: 'Winter', months: 'Jan to Mar' },
          { key: 'spring', label: 'Spring', months: 'Apr to Jun' },
          { key: 'summer', label: 'Summer', months: 'Jul to Sep' },
          { key: 'fall', label: 'Fall', months: 'Oct to Dec' },
        ] as const

        const currentMeta = seasonMeta.find((s) => s.key === activeSeason) || seasonMeta[0]
        const topArtist = wrappedData.topArtistsBySeason[activeSeason]?.[0]
        const seasonSongs = wrappedData.seasonalData?.[activeSeason]?.songs || []
        const featuredSong =
          (topArtist &&
            seasonSongs.find(
              (s) => s.artist.toLowerCase() === topArtist.artist.toLowerCase()
            )) ||
          seasonSongs[0] ||
          null

        return (
          <div key="seasons">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Seasons
            </p>
            <h2
              className="text-3xl font-semibold tracking-tight text-text mb-5 animate-wrapped-rise"
              style={{ animationDelay: '70ms' }}
            >
              How your taste shifted
            </h2>

            {/* Interactive season selector */}
            <div className="grid grid-cols-4 gap-1.5 bg-surface/85 border border-white/[0.08] rounded-xl p-1 mb-5">
              {seasonMeta.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    stopActivePreview()
                    setActiveSeason(s.key)
                  }}
                  className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                    activeSeason === s.key
                      ? 'bg-primary text-white'
                      : 'text-text-muted hover:text-text'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Active season spotlight card with artwork + audio snippet */}
            <div
              key={activeSeason}
              className="bg-surface/90 border border-white/10 rounded-2xl p-5 animate-wrapped-pop"
            >
              <div className="text-[11px] uppercase tracking-wider text-accent font-medium mb-4">
                {currentMeta.label} ({currentMeta.months})
              </div>

              {topArtist || featuredSong ? (
                <div className="flex flex-col items-center text-center">
                  {featuredSong?.albumArt && (
                    <Image
                      src={featuredSong.albumArt}
                      alt={featuredSong.songTitle}
                      width={128}
                      height={128}
                      className="rounded-xl mb-4 object-cover aspect-square border border-white/10 shadow-lg"
                    />
                  )}
                  {topArtist && (
                    <div className="text-xl font-semibold text-text">
                      {topArtist.artist}
                    </div>
                  )}
                  {featuredSong && (
                    <div className="text-sm text-text-muted mt-1">
                      {featuredSong.songTitle}
                    </div>
                  )}
                  {featuredSong && (
                    <div
                      className="mt-4"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <PreviewButton
                        songTitle={featuredSong.songTitle}
                        artist={featuredSong.artist}
                        birdImage={getBirdLogo(currentTheme.id)}
                        birdSize={42}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-10 text-center text-sm text-text-muted">
                  Quiet season, no songs logged here.
                </div>
              )}
            </div>
          </div>
        )
      }

      case 'flock': {
        const twin = wrappedData.flockOverlap?.musicalTwin
        const candidates = wrappedData.flockOverlap?.friendCandidates || []
        const showTwinGame = Boolean(twin && candidates.length >= 2 && !twinGuess)

        return (
          <div key={`flock-${showTwinGame ? 'guess' : 'reveal'}`}>
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              Your Flock
            </p>
            <h2
              className="text-3xl font-semibold tracking-tight text-text mb-5 animate-wrapped-rise"
              style={{ animationDelay: '70ms' }}
            >
              {showTwinGame ? 'Who was your musical twin?' : 'Shared wavelengths'}
            </h2>

            {showTwinGame ? (
              <div className="space-y-2.5">
                <p className="text-xs text-text-muted mb-3 animate-wrapped-rise">
                  Guess which friend overlapped with your {wrappedData.year} songs the most.
                </p>
                {candidates.slice(0, 6).map((name, idx) => (
                  <button
                    key={name}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setTwinGuess(name)
                    }}
                    className="w-full py-3.5 px-4 rounded-2xl bg-surface/90 hover:bg-card border border-white/10 text-left text-sm font-medium text-text transition-colors animate-wrapped-rise"
                    style={{ animationDelay: `${120 + idx * 60}ms` }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            ) : (
              <>
                {twin && (
                  <div className="bg-surface/85 border border-white/[0.08] rounded-2xl p-4 mb-3 animate-wrapped-pop">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] uppercase tracking-wider text-text-muted">
                        Musical twin
                      </span>
                      {twinGuess && (
                        <span className="text-[11px] font-medium text-accent">
                          {twinGuess === twin.name ? 'Good call' : `You guessed ${twinGuess}`}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-semibold text-text mt-1">{twin.name}</div>
                    <p className="text-xs text-text-muted mt-1">
                      {twin.sharedArtists} shared artists
                      {twin.sharedSongs > 0 && `, ${twin.sharedSongs} identical song picks`}
                    </p>
                  </div>
                )}

                {wrappedData.flockOverlap?.sharedSongs &&
                  wrappedData.flockOverlap.sharedSongs.length > 0 && (
                    <div
                      className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 mb-3 animate-wrapped-rise"
                      style={{ animationDelay: '140ms' }}
                    >
                      <div className="text-[11px] uppercase tracking-wider text-text-muted mb-2.5">
                        Songs you both picked
                      </div>
                      <div className="space-y-2">
                        {wrappedData.flockOverlap.sharedSongs.slice(0, 3).map((s) => (
                          <div
                            key={`${s.songTitle}-${s.artist}`}
                            className="flex items-center justify-between gap-2 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="text-text font-medium truncate">{s.songTitle}</div>
                              <div className="text-xs text-text-muted truncate">{s.artist}</div>
                            </div>
                            <span className="text-xs text-accent flex-shrink-0">
                              {s.friends.join(', ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {wrappedData.mostVibedSong && (
                  <div
                    className="bg-surface/85 border border-white/[0.07] rounded-2xl p-4 flex items-center gap-3.5 animate-wrapped-rise"
                    style={{ animationDelay: '220ms' }}
                  >
                    {wrappedData.mostVibedSong.albumArt && (
                      <Image
                        src={wrappedData.mostVibedSong.albumArt}
                        alt={wrappedData.mostVibedSong.songTitle}
                        width={48}
                        height={48}
                        className="rounded-lg object-cover aspect-square flex-shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] uppercase tracking-wider text-text-muted">
                        Most loved by your flock ({wrappedData.mostVibedSong.vibeCount} vibes)
                      </div>
                      <div className="font-medium text-text text-sm truncate">
                        {wrappedData.mostVibedSong.songTitle}
                      </div>
                      <div className="text-xs text-text-muted truncate">
                        {wrappedData.mostVibedSong.artist}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )
      }

      case 'people':
        if (!wrappedData.mostMentionedPerson) return null
        return (
          <div key="people" className="text-center">
            <p className="text-xs uppercase tracking-[0.18em] text-accent font-medium mb-2 animate-wrapped-rise">
              People in Your Day
            </p>
            <h2
              className="text-4xl font-semibold tracking-tight text-text mb-2 animate-wrapped-pop"
              style={{ animationDelay: '80ms' }}
            >
              {wrappedData.mostMentionedPerson.name}
            </h2>
            <p className="text-sm text-text-muted mb-7 animate-wrapped-rise" style={{ animationDelay: '150ms' }}>
              appeared in {wrappedData.mostMentionedPerson.count} of your entries
            </p>
            {wrappedData.topPeople.length > 1 && (
              <div className="space-y-2 max-w-xs mx-auto">
                {wrappedData.topPeople.slice(1, 5).map((p, idx) => (
                  <div
                    key={p.name}
                    className="flex items-center justify-between bg-surface/85 border border-white/[0.07] rounded-xl px-4 py-2.5 text-sm animate-wrapped-rise"
                    style={{ animationDelay: `${200 + idx * 60}ms` }}
                  >
                    <span className="text-text">{p.name}</span>
                    <span className="text-xs text-text-muted">{p.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )

      case 'summary': {
        const definingSong = finalTopSongs[0]
        const topMood = wrappedData.moodBreakdown?.[0]?.mood

        return (
          <div key={`summary-${activeShareCard}`}>
            {/* Card Switcher: Overview | Artists | Songs */}
            <div className="flex justify-center mb-4">
              <div className="inline-flex bg-surface/90 border border-white/10 rounded-xl p-1 gap-1">
                {(
                  [
                    { id: 'overview', label: 'Overview' },
                    { id: 'artists', label: 'Artists' },
                    { id: 'songs', label: 'Songs' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setActiveShareCard(tab.id)
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      activeShareCard === tab.id
                        ? 'bg-card text-text'
                        : 'text-text-muted hover:text-text'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Card Preview */}
            <div className="bg-surface/90 border border-white/10 rounded-2xl p-5 mb-4 animate-wrapped-pop">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.18em] text-accent font-medium">
                    {activeShareCard === 'artists'
                      ? 'Top Artists'
                      : activeShareCard === 'songs'
                      ? 'Top Songs'
                      : half
                      ? 'Midyear Rewind'
                      : 'SongBird Wrapped'}
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-text">
                    {wrappedData.year}
                  </div>
                </div>
                <ThemeBird size={40} state="idle" showParticles={false} />
              </div>

              {activeShareCard === 'overview' && (
                <>
                  {definingSong && (
                    <div className="flex items-center gap-3.5 mb-4 pb-4 border-b border-white/[0.08]">
                      {definingSong.albumArt && (
                        <Image
                          src={definingSong.albumArt}
                          alt={definingSong.songTitle}
                          width={64}
                          height={64}
                          className="rounded-xl object-cover aspect-square flex-shrink-0 border border-white/10"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] uppercase tracking-wider text-accent font-medium">
                          {champion ? 'Tournament champion' : 'Song of the year'}
                        </div>
                        <div className="font-semibold text-text text-sm truncate">
                          {definingSong.songTitle}
                        </div>
                        <div className="text-xs text-text-muted truncate">
                          {definingSong.artist}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 mb-4 pb-4 border-b border-white/[0.08]">
                    <div>
                      <div className="text-xl font-semibold text-text">
                        {wrappedData.totalEntries}
                      </div>
                      <div className="text-[11px] text-text-muted">Songs</div>
                    </div>
                    <div>
                      <div className="text-xl font-semibold text-text">
                        {wrappedData.uniqueArtists}
                      </div>
                      <div className="text-[11px] text-text-muted">Artists</div>
                    </div>
                    <div>
                      <div className="text-xl font-semibold text-text">
                        {topMood || wrappedData.musicalEra?.averageYear || '—'}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {topMood ? 'Top mood' : 'Era'}
                      </div>
                    </div>
                  </div>

                  {wrappedData.colorPalette && wrappedData.colorPalette.length > 0 && (
                    <div className="flex gap-1.5">
                      {wrappedData.colorPalette.slice(0, 6).map((hex) => (
                        <span
                          key={hex}
                          className="h-2.5 flex-1 rounded-full"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}

              {activeShareCard === 'artists' && (
                <div className="space-y-2.5">
                  {wrappedData.topArtists.slice(0, 5).map((item, idx) => (
                    <div key={item.artist} className="flex items-center gap-3">
                      {item.albumArt && (
                        <Image
                          src={item.albumArt}
                          alt={item.artist}
                          width={36}
                          height={36}
                          className="rounded-lg object-cover aspect-square flex-shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0 text-sm font-medium text-text truncate">
                        <span className="text-text-muted mr-1.5">{idx + 1}.</span>
                        {item.artist}
                      </div>
                      <span className="text-xs text-accent font-medium">{item.count}×</span>
                    </div>
                  ))}
                </div>
              )}

              {activeShareCard === 'songs' && (
                <div className="space-y-2.5">
                  {finalTopSongs.slice(0, 5).map((item, idx) => (
                    <div key={`${item.songTitle}-${item.artist}`} className="flex items-center gap-3">
                      {item.albumArt && (
                        <Image
                          src={item.albumArt}
                          alt={item.songTitle}
                          width={36}
                          height={36}
                          className="rounded-lg object-cover aspect-square flex-shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-text truncate">
                          {item.songTitle}
                        </div>
                        <div className="text-[11px] text-text-muted truncate">{item.artist}</div>
                      </div>
                      <span className="text-xs text-accent font-medium">{item.count}×</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                handleShareCard(activeShareCard)
              }}
              disabled={sharing}
              className="w-full py-3.5 px-5 rounded-xl bg-primary hover:bg-primary/90 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {typeof navigator !== 'undefined' && 'share' in navigator ? (
                <Share2 className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {sharing
                ? 'Rendering card...'
                : `Share ${
                    activeShareCard === 'overview'
                      ? 'Overview'
                      : activeShareCard === 'artists'
                      ? 'Top Artists'
                      : 'Top Songs'
                  } Card`}
            </button>
          </div>
        )
      }

      default:
        return null
    }
  }

  return (
    <div
      className={`relative flex flex-col justify-between ${
        onClose ? 'h-dvh w-full safe-area-top safe-area-bottom' : 'min-h-[580px] rounded-2xl border border-white/[0.08]'
      } bg-bg overflow-hidden select-none`}
      onTouchStart={(e) => setTouchStartX(e.targetTouches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchStartX === null) return
        const delta = touchStartX - e.changedTouches[0].clientX
        if (delta > 45) nextCard()
        if (delta < -45) prevCard()
        setTouchStartX(null)
      }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button, a, select, input')) return
        const rect = e.currentTarget.getBoundingClientRect()
        const tapX = e.clientX - rect.left
        if (tapX < rect.width * 0.3) {
          prevCard()
        } else {
          nextCard()
        }
      }}
    >
      {/* Breathing ambient color aura */}
      <div
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[140%] h-[65%] rounded-full blur-3xl animate-wrapped-aura transition-colors duration-700"
        style={{ backgroundColor: `${slideTint}33` }}
      />

      {/* Top progress bars + minimal controls */}
      <div className="px-4 pt-3 pb-2 z-20 max-w-md w-full mx-auto">
        <div className="flex gap-1 mb-3">
          {cards.map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Slide ${idx + 1}`}
              onClick={(e) => {
                e.stopPropagation()
                setCurrentCard(idx)
              }}
              className="h-1 flex-1 rounded-full bg-white/15 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  idx <= currentCard ? 'bg-text w-full' : 'w-0'
                }`}
              />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between">
          <select
            value={currentYear}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setCurrentYear(parseInt(e.target.value, 10))}
            className="bg-surface/80 border border-white/10 rounded-full px-3 py-1 text-xs font-medium text-text focus:outline-none"
          >
            {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i).map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text-muted">
              {currentCard + 1} / {totalCards}
            </span>
            {onClose && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onClose()
                }}
                aria-label="Close Wrapped"
                className="w-8 h-8 rounded-full bg-surface/80 border border-white/10 flex items-center justify-center text-text-muted hover:text-text"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Slide Content */}
      <div className="flex-1 flex items-center justify-center px-6 py-4 max-w-md w-full mx-auto z-10">
        <div className="w-full">{renderSlide()}</div>
      </div>

      {/* Subtle bottom controls */}
      <div className="px-6 pb-4 pt-2 flex items-center justify-between max-w-md w-full mx-auto z-20">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            prevCard()
          }}
          disabled={currentCard === 0}
          className="w-9 h-9 rounded-full bg-surface/70 border border-white/10 flex items-center justify-center text-text disabled:opacity-25 transition-opacity"
          aria-label="Previous slide"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <span className="text-[11px] text-text-muted/70">Tap or swipe</span>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            nextCard()
          }}
          disabled={currentCard === totalCards - 1}
          className="w-9 h-9 rounded-full bg-surface/70 border border-white/10 flex items-center justify-center text-text disabled:opacity-25 transition-opacity"
          aria-label="Next slide"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
