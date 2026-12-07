'use client'

import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useUser } from '@clerk/nextjs'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import dynamic from 'next/dynamic'

// Heavy card-deck experience — only loaded if the user opens it
const WrappedTab = dynamic(() => import('./WrappedTab'))
import ThemeBird from './ThemeBird'
import SpotifyAttribution from './SpotifyAttribution'
import MilestoneModal from './MilestoneModal'
import { UpgradePrompt } from './UpgradePrompt'
import InfoTooltip from './InfoTooltip'
import PreviewButton from './PreviewButton'
import { useTheme, getBirdLogo } from '@/lib/theme'
import { getLocalDateString, isToday as isTodayLocal, parseLocalDate, getLocalStartOfDay } from '@/lib/date-utils'
import { extractAlbumColor, albumTintStyle } from '@/lib/album-color'

interface Track {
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

export default function AddEntryTab() {
  const { user, isLoaded, isSignedIn } = useUser()
  const { currentTheme } = useTheme()
  const router = useRouter()
  const [showForm, setShowForm] = useState(false)
  const [showYearWrapped, setShowYearWrapped] = useState(false)
  const [date, setDate] = useState(getLocalDateString())
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [tracks, setTracks] = useState<Track[]>([])
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null)
  const [notes, setNotes] = useState('')
  const [mentionedUsers, setMentionedUsers] = useState<Array<{ id: string; name: string; email: string }>>([])
  const [peopleNames, setPeopleNames] = useState<string[]>([])
  const [peopleInput, setPeopleInput] = useState<string>('')
  const [friends, setFriends] = useState<Array<{ id: string; name: string; email: string }>>([])
  const [friendSearch, setFriendSearch] = useState('')
  const [peopleSearch, setPeopleSearch] = useState('')
  const [showPeopleFriendPicker, setShowPeopleFriendPicker] = useState(false)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ 
    type: 'success' | 'error'; 
    text: string;
    upgradeRequired?: boolean;
    currentCount?: number;
    limit?: number;
  } | null>(null)
  const [existingEntry, setExistingEntry] = useState<{
    id: string
    songTitle: string
    artist: string
    albumTitle?: string | null
    albumArt?: string | null
    albumColor?: string | null
    mood?: string | null
    durationMs?: number | null
    notes?: string
  } | null>(null)
  const [checkingEntry, setCheckingEntry] = useState(true) // Start true for initial load
  const [showFlyingAnimation, setShowFlyingAnimation] = useState(false)
  const [animateSwipeIn, setAnimateSwipeIn] = useState(false)
  const [onThisDayEntries, setOnThisDayEntries] = useState<Array<{ id: string; date: string; songTitle: string; artist: string; albumArt: string | null }>>([])
  const [currentStreak, setCurrentStreak] = useState(0)
  const [loadingStreak, setLoadingStreak] = useState(true) // Start true for initial load
  const [selectedMood, setSelectedMood] = useState<string | null>(null)
  const [showMoodPicker, setShowMoodPicker] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)
  const [initialLoadComplete, setInitialLoadComplete] = useState(false)
  const [newMilestone, setNewMilestone] = useState<{ type: string; message: string; icon?: string; headline?: string; body?: string; reward?: { icon: string; text: string } | null } | null>(null)
  const [showMilestoneModal, setShowMilestoneModal] = useState(false)
  const [showDelighter, setShowDelighter] = useState<{ type: string; message: string; icon: string } | null>(null)
  const [previousStreak, setPreviousStreak] = useState(0)
  const [friendsWhoLoggedToday, setFriendsWhoLoggedToday] = useState<Array<{ id: string; name: string; username?: string; image?: string }>>([])
  const [hoursUntilMidnight, setHoursUntilMidnight] = useState(24)
  const [showMidyearWrapped, setShowMidyearWrapped] = useState(false)

  // Check if it's today's date
  const isToday = isTodayLocal(date)
  const today = new Date()
  const dayName = today.toLocaleDateString('en-US', { weekday: 'long' })

  // Fetch friends who logged today
  const fetchFriendsWhoLoggedToday = async () => {
    try {
      const res = await fetch(`/api/friends/today?date=${getLocalDateString()}`)
      const data = await res.json()
      if (res.ok) {
        setFriendsWhoLoggedToday(data.friends || [])
      }
    } catch (error) {
      console.error('Error fetching friends who logged today:', error)
    }
  }

  // Calculate hours until midnight
  useEffect(() => {
    if (isToday && !existingEntry && currentStreak > 0) {
      const updateHours = () => {
        const now = new Date()
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
        const hours = (midnight.getTime() - now.getTime()) / (1000 * 60 * 60)
        setHoursUntilMidnight(Math.max(0, Math.floor(hours)))
      }
      updateHours()
      const interval = setInterval(updateHours, 60000) // Update every minute
      return () => clearInterval(interval)
    }
  }, [isToday, existingEntry, currentStreak])

  // OPTIMIZED: Fetch all today data in a single API call
  // This replaces 4-5 separate calls (friends, entry, on-this-day, streak)
  const fetchTodayData = async () => {
    if (!isLoaded || !isSignedIn) return

    setCheckingEntry(true)
    setLoadingStreak(true)
    setApiError(null)

    try {
      console.log('[AddEntryTab] Fetching today data for date:', date)
      const res = await fetch(`/api/today-data?date=${date}&today=${getLocalDateString()}`)
      const data = await res.json()

      if (!res.ok) {
        console.error('[AddEntryTab] API error:', data)
        setApiError(data.message || data.error || `Error ${res.status}`)
        return
      }

      console.log('[AddEntryTab] Got data:', { streak: data.currentStreak, entries: data.onThisDayEntries?.length })

      // Set streak
      if (data.currentStreak !== undefined) {
        setPreviousStreak(currentStreak)
        setCurrentStreak(data.currentStreak)
      }

      // Set friends who logged today
      if (data.friends) {
        setFriends(data.friends)
      }

      // Fetch friends who logged today
      if (isToday) {
        fetchFriendsWhoLoggedToday()
      }

      // Set On This Day entries
      if (data.onThisDayEntries && data.onThisDayEntries.length > 0) {
        setOnThisDayEntries(data.onThisDayEntries)
      } else {
        setOnThisDayEntries([])
      }

      // Set existing entry
      if (data.existingEntry) {
        setExistingEntry({
          id: data.existingEntry.id,
          songTitle: data.existingEntry.songTitle,
          artist: data.existingEntry.artist,
          albumTitle: data.existingEntry.albumTitle || null,
          albumArt: data.existingEntry.albumArt || null,
          albumColor: data.existingEntry.albumColor || null,
          mood: data.existingEntry.mood || null,
          durationMs: data.existingEntry.durationMs || null,
          notes: data.existingEntry.notes || '',
        })
        setSelectedMood(data.existingEntry.mood || null)
        setNotes(data.existingEntry.notes || '')
        if (data.existingEntry.mentions && data.existingEntry.mentions.length > 0) {
          setMentionedUsers(data.existingEntry.mentions)
        } else {
          setMentionedUsers([])
        }
        if (data.existingEntry.people && data.existingEntry.people.length > 0) {
          setPeopleNames(data.existingEntry.people.map((person: any) => person.name))
        } else {
          setPeopleNames([])
        }
        setPeopleInput('')
      } else {
        setExistingEntry(null)
        if (!selectedTrack) {
          setNotes('')
          setMentionedUsers([])
          setPeopleNames([])
          setPeopleInput('')
        }
      }
    } catch (error: any) {
      console.error('[AddEntryTab] Fetch error:', error)
      setApiError(error?.message || 'Failed to connect to server')
    } finally {
      setCheckingEntry(false)
      setLoadingStreak(false)
      setInitialLoadComplete(true)
    }
  }

  // OPTIMIZED: Single useEffect to fetch all data
  useEffect(() => {
    fetchTodayData()
  }, [date, isLoaded, isSignedIn])

  // Search-as-you-type: debounce keystrokes, then let React Query handle
  // fetching, request cancellation, and caching of repeated searches.
  // NOTE: hooks must stay above the early returns below.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350)
    return () => clearTimeout(timer)
  }, [query])

  const {
    data: searchResults,
    isFetching: searching,
    isError: searchError,
  } = useQuery({
    queryKey: ['song-search', debouncedQuery],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/songs/search?q=${encodeURIComponent(debouncedQuery)}`, { signal })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to search songs')
      return data.tracks as Track[]
    },
    enabled: debouncedQuery.length >= 2,
    staleTime: 5 * 60 * 1000,
  })

  useEffect(() => {
    if (debouncedQuery.length < 2) {
      setTracks([])
    } else if (searchResults) {
      setTracks(searchResults)
    }
  }, [searchResults, debouncedQuery])

  // Midyear Rewind eligibility: 30+ entries Jan–Jun of this year.
  // Only checked in the second half of the year.
  const currentYear = new Date().getFullYear()
  const isSecondHalf = new Date().getMonth() >= 6
  const { data: midyearCheck } = useQuery({
    queryKey: ['midyear-eligible', currentYear],
    queryFn: async () => {
      const res = await fetch(`/api/wrapped?year=${currentYear}&half=1&checkOnly=true`)
      if (!res.ok) return { eligible: false, totalEntries: 0 }
      return res.json() as Promise<{ eligible: boolean; totalEntries: number }>
    },
    enabled: isLoaded && !!isSignedIn && isSecondHalf,
    staleTime: 60 * 60 * 1000,
  })

  // Show loading state while Clerk or initial data is loading
  if (!isLoaded || (isSignedIn && !initialLoadComplete)) {
    return (
      <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
          <div className="animate-pulse opacity-50">
            <ThemeBird size={100} />
          </div>
          <p className="text-text/60 text-sm">Loading your music...</p>
        </div>
      </div>
    )
  }

  // Show error state if API failed
  if (apiError) {
    return (
      <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
          <div className="text-4xl">😵</div>
          <h2 className="text-xl font-semibold text-text">Something went wrong</h2>
          <p className="text-text/60 text-sm text-center max-w-md">{apiError}</p>
          <button
            onClick={() => {
              setApiError(null)
              fetchTodayData()
            }}
            className="px-4 py-2 bg-primary text-bg font-medium rounded-lg hover:bg-primary/90 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    )
  }

  // If today and no form shown, show the songbird landing page (whether or not they have an entry)
  if (isToday && !showForm) {
    const fullDateString = today.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    })

    return (
      <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        {/* STREAK BANNER - Always visible at top */}
        {loadingStreak ? (
          <div className="mb-6 bg-surface/50 rounded-xl p-4 text-center">
            <div className="text-text/60 text-sm">Loading streak...</div>
          </div>
        ) : currentStreak > 0 ? (
          <div className={`mb-6 rounded-xl p-4 border ${
            !existingEntry && hoursUntilMidnight < 3 && currentStreak > 0
              ? 'bg-red-900/20 border-red-500/40'
              : 'bg-gradient-to-r from-accent/20 to-accent/10 border-accent/30'
          }`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🔥</span>
                <div>
                  <div className="font-bold text-accent text-lg flex items-center gap-1.5">
                    {currentStreak} day streak
                    <InfoTooltip title="How Streaks Work" iconSize={14}>
                      <p>Your streak counts consecutive days with a logged song.</p>
                      <p><strong>Keep it alive:</strong> Log at least one song each day before midnight in your timezone.</p>
                      <p><strong>What counts:</strong> Only same-day entries count. Backdating an entry to yesterday won't save a broken streak.</p>
                      <p><strong>Rewards:</strong> Streaks unlock bird themes at 7, 14, 30, 50, 100, and 365 days. Check Profile → Your Flock to see progress.</p>
                    </InfoTooltip>
                  </div>
                  {existingEntry ? (
                    <div className="text-sm text-text/70">✓ Logged today</div>
                  ) : !existingEntry && hoursUntilMidnight < 3 && currentStreak > 0 ? (
                    <div className="text-sm text-red-400 font-medium">
                      Your {currentStreak}-day streak ends in {hoursUntilMidnight} {hoursUntilMidnight === 1 ? 'hour' : 'hours'}
                    </div>
                  ) : (
                    <div className="text-sm text-accent/80">Log today to keep your streak!</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* Midyear Rewind — appears July onward once Jan–Jun has 30+ entries */}
        {midyearCheck?.eligible && (
          <button
            onClick={() => setShowMidyearWrapped(true)}
            className="w-full mb-6 rounded-xl p-4 border border-accent/30 bg-gradient-to-r from-accent/15 via-surface to-surface text-left hover:border-accent/60 transition-colors group"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-bold text-text text-lg">Your Midyear Rewind is ready</div>
                <div className="text-sm text-text/60 mt-0.5">
                  {midyearCheck.totalEntries} songs from January to June, wrapped early.
                </div>
              </div>
              <span className="text-accent group-hover:translate-x-1 transition-transform">→</span>
            </div>
          </button>
        )}

        {/* Midyear Rewind overlay */}
        {showMidyearWrapped && (
          <div className="fixed inset-0 z-50 bg-bg overflow-y-auto">
            <div className="sticky top-0 z-10 flex justify-end p-3 bg-gradient-to-b from-bg to-transparent">
              <button
                onClick={() => setShowMidyearWrapped(false)}
                aria-label="Close Midyear Rewind"
                className="px-3 py-1.5 rounded-lg bg-surface border border-text/20 text-sm text-text/80 hover:text-text"
              >
                Close
              </button>
            </div>
            <div className="container mx-auto px-4 pb-12">
              <WrappedTab half />
            </div>
          </div>
        )}

        {/* Full-screen Year Wrapped overlay */}
        {showYearWrapped && (
          <div className="fixed inset-0 z-50 bg-bg">
            <WrappedTab onClose={() => setShowYearWrapped(false)} />
          </div>
        )}

        {/* Top Row: Full date with year */}
        <div className="mb-6">
          <p className="text-xs uppercase tracking-widest text-text-muted mb-1">
            {existingEntry ? "Today's record" : 'Daily journal'}
          </p>
          <h1 className="font-title text-3xl font-normal tracking-tight text-text leading-tight">
            {fullDateString}
          </h1>
        </div>

        {/* Social presence indicator */}
        {!existingEntry && friendsWhoLoggedToday.length > 0 && (
          <div className="mb-6 bg-surface/60 rounded-xl px-4 py-3 border border-white/[0.07]">
            <div className="flex items-center gap-3">
              <div className="flex -space-x-2">
                {friendsWhoLoggedToday.slice(0, 3).map((friend) => (
                  <div
                    key={friend.id}
                    className="w-7 h-7 rounded-full bg-card border-2 border-bg overflow-hidden"
                  >
                    {friend.image ? (
                      <Image
                        src={friend.image}
                        alt={friend.name}
                        width={28}
                        height={28}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[11px] font-medium text-accent">
                        {friend.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex-1 text-[13px] text-text-muted">
                <span className="text-text font-medium">
                  {friendsWhoLoggedToday[0].username || friendsWhoLoggedToday[0].name}
                </span>
                {friendsWhoLoggedToday.length > 1 && (
                  <> and {friendsWhoLoggedToday.length - 1} {friendsWhoLoggedToday.length === 2 ? 'other' : 'others'}</>
                )}{' '}
                logged today
              </div>
            </div>
          </div>
        )}

        {/* Logged Today: Rich album-tinted record card OR Unlogged: Calm SongBird CTA */}
        {existingEntry ? (
          <div
            style={albumTintStyle(existingEntry.albumColor)}
            className="mb-8 bg-surface rounded-2xl p-5 border border-white/[0.08]"
          >
            <div className="flex items-start gap-4">
              {existingEntry.albumArt && (
                <Image
                  src={existingEntry.albumArt}
                  alt={existingEntry.songTitle}
                  width={96}
                  height={96}
                  className="rounded-xl flex-shrink-0 border border-white/10 object-cover aspect-square"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-medium text-accent">Logged today</span>
                  {existingEntry.mood && <span className="text-sm">{existingEntry.mood}</span>}
                </div>
                <h2 className="font-title text-2xl font-normal text-text leading-snug">
                  {existingEntry.songTitle}
                </h2>
                <p className="text-sm text-text-muted mt-0.5">{existingEntry.artist}</p>
                <div className="mt-3 flex items-center gap-3">
                  <PreviewButton
                    songTitle={existingEntry.songTitle}
                    artist={existingEntry.artist}
                    durationMs={existingEntry.durationMs || undefined}
                    birdImage={getBirdLogo(currentTheme.id)}
                    birdSize={42}
                  />
                  <SpotifyAttribution variant="minimal" />
                </div>
              </div>
            </div>

            {existingEntry.notes && (
              <p className="mt-4 pt-4 border-t border-white/[0.07] text-[14px] text-text/85 leading-relaxed">
                {existingEntry.notes}
              </p>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-text transition-colors"
              >
                Edit entry
              </button>
            </div>
          </div>
        ) : (
          <div className={`flex flex-col items-center py-8 mb-6 ${showFlyingAnimation ? 'pointer-events-none' : ''}`}>
            <p className="text-text-muted text-sm mb-6 text-center">
              How will you remember today?
            </p>
            <div className="relative">
              {showFlyingAnimation && (
                <>
                  <span
                    className="absolute top-1/2 left-1/2 text-2xl text-primary animate-note-trail"
                    style={{ animationDelay: '0.05s' }}
                  >
                    ♪
                  </span>
                  <span
                    className="absolute top-1/3 left-1/3 text-xl text-accent animate-note-trail"
                    style={{ animationDelay: '0.15s' }}
                  >
                    ♫
                  </span>
                </>
              )}

              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowFlyingAnimation(true)
                  setTimeout(() => {
                    setAnimateSwipeIn(true)
                    setShowForm(true)
                    setShowFlyingAnimation(false)
                    setTimeout(() => setAnimateSwipeIn(false), 400)
                  }, 380)
                }}
                className={`group relative transition-transform cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent/40 rounded-full ${
                  showFlyingAnimation ? 'animate-bird-flyoff' : 'hover:scale-105 active:scale-95'
                }`}
                aria-label="Log today's song"
                type="button"
                disabled={showFlyingAnimation}
              >
                <ThemeBird size={136} state={showFlyingAnimation ? 'fly' : 'idle'} showParticles={false} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="mt-6 px-6 py-2.5 rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-medium transition-colors"
            >
              Log today's song
            </button>
          </div>
        )}

        {/* SongBird Wrapped entry card */}
        <button
          type="button"
          onClick={() => setShowYearWrapped(true)}
          className="w-full mt-4 bg-surface hover:bg-card border border-white/[0.08] rounded-2xl p-4 flex items-center justify-between gap-4 text-left transition-colors group"
        >
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-widest text-accent font-medium">
              {today.getFullYear()} Wrapped
            </p>
            <p className="font-title text-lg text-text mt-0.5">
              Your year in music is ready
            </p>
            <p className="text-[13px] text-text-muted mt-0.5">
              Top artists, moods, era, and flock overlaps
            </p>
          </div>
          <span className="text-text-muted group-hover:text-text group-hover:translate-x-0.5 transition-all text-lg flex-shrink-0">
            →
          </span>
        </button>
      </div>
    )
  }

  const addPerson = (name: string) => {
    const trimmedName = name.trim()
    if (trimmedName && !peopleNames.includes(trimmedName)) {
      setPeopleNames([...peopleNames, trimmedName])
      setPeopleInput('')
    }
  }

  const removePerson = (name: string) => {
    setPeopleNames(peopleNames.filter((n) => n !== name))
  }

  const handlePeopleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      if (peopleInput.trim()) {
        addPerson(peopleInput)
      }
    } else if (e.key === 'Backspace' && peopleInput === '' && peopleNames.length > 0) {
      // Remove last person if backspace on empty input
      removePerson(peopleNames[peopleNames.length - 1])
    }
  }

  const addMentionedUser = (user: { id: string; name: string; email: string }) => {
    if (!mentionedUsers.find((u) => u.id === user.id)) {
      setMentionedUsers([...mentionedUsers, user])
    }
  }

  const removeMentionedUser = (userId: string) => {
    setMentionedUsers(mentionedUsers.filter((u) => u.id !== userId))
  }

  const updateMentions = async (entryId: string) => {
    try {
      // Get current mentions from the entry
      const entryRes = await fetch(`/api/entries?date=${date}`)
      const entryData = await entryRes.json()
      
      if (!entryRes.ok || !entryData.entries || entryData.entries.length === 0) {
        return
      }

      const entry = entryData.entries[0]
      const currentMentionIds = entry.mentions
        ? entry.mentions.map((m: any) => m.user.id)
        : []
      const newMentionIds = mentionedUsers.map((u) => u.id)

      // Remove mentions that are no longer in the list
      for (const currentMentionId of currentMentionIds) {
        if (!newMentionIds.includes(currentMentionId)) {
          await fetch(`/api/mentions?entryId=${entryId}&userId=${currentMentionId}`, {
            method: 'DELETE',
          })
        }
      }

      // Add new mentions
      for (const mentionedUser of mentionedUsers) {
        if (!currentMentionIds.includes(mentionedUser.id)) {
          await fetch('/api/mentions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              entryId,
              userId: mentionedUser.id,
            }),
          })
        }
      }
    } catch (error) {
      console.error('Error updating mentions:', error)
    }
  }

  const saveEntry = async () => {
    if (!selectedTrack) {
      setMessage({ type: 'error', text: 'Please select a song' })
      return
    }

    setLoading(true)
    try {
      // Pull the album's dominant color so cards can tint to the artwork.
      // Optional — a null just means no tint.
      const albumColor = await extractAlbumColor(selectedTrack.albumArt).catch(() => null)

      // If entry exists, update it; otherwise create new
      if (existingEntry) {
        const res = await fetch(`/api/entries/${existingEntry.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            songTitle: selectedTrack.name,
            artist: selectedTrack.artist,
            albumTitle: selectedTrack.album,
            albumArt: selectedTrack.albumArt,
            durationMs: selectedTrack.durationMs,
            explicit: selectedTrack.explicit,
            popularity: selectedTrack.popularity,
            releaseDate: selectedTrack.releaseDate,
            trackId: selectedTrack.id,
            uri: selectedTrack.uri,
            notes: notes || undefined,
            mood: selectedMood || undefined,
            albumColor: albumColor || undefined,
            peopleNames: peopleNames.filter((name) => name.trim().length > 0),
          }),
        })

        const data = await res.json()
        if (res.ok) {
          // Update mentions after entry is saved
          await updateMentions(existingEntry.id)
          setMessage({ type: 'success', text: `Updated to ${selectedTrack.name} by ${selectedTrack.artist} — notes preserved.` })
          setSelectedTrack(null)
          setQuery('')
          setTracks([])
          // Don't clear notes - they're preserved
          await fetchTodayData() // Refresh existing entry data
        } else {
          setMessage({ type: 'error', text: data.error || 'Failed to update entry' })
        }
      } else {
        const res = await fetch('/api/entries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date,
            songTitle: selectedTrack.name,
            artist: selectedTrack.artist,
            albumTitle: selectedTrack.album,
            albumArt: selectedTrack.albumArt,
            durationMs: selectedTrack.durationMs,
            explicit: selectedTrack.explicit,
            popularity: selectedTrack.popularity,
            releaseDate: selectedTrack.releaseDate,
            trackId: selectedTrack.id,
            uri: selectedTrack.uri,
            notes,
            mood: selectedMood,
            albumColor: albumColor || undefined,
            peopleNames: peopleNames.filter((name) => name.trim().length > 0),
          }),
        })

        const data = await res.json()
        if (res.ok) {
          // Add mentions after entry is created
          if (data.entry && mentionedUsers.length > 0) {
            await updateMentions(data.entry.id)
          }
          
          // Check for new milestones
          const milestoneRes = await fetch(`/api/milestones?today=${getLocalDateString()}`)
          const milestoneData = await milestoneRes.json()
          if (milestoneRes.ok && milestoneData.milestones && milestoneData.milestones.length > 0) {
            // Check if there's a newly achieved milestone (most recent one)
            const latestMilestone = milestoneData.milestones[milestoneData.milestones.length - 1]
            if (latestMilestone.achievedDate) {
              const achievedDate = parseLocalDate(latestMilestone.achievedDate)
              const today = getLocalStartOfDay()
              // If milestone was achieved today, show celebration
              if (achievedDate.getTime() === today.getTime()) {
                setNewMilestone(latestMilestone)
                setShowMilestoneModal(true)
              }
            }
          }

          setMessage({ type: 'success', text: `${selectedTrack.name} by ${selectedTrack.artist} logged.` })
          setSelectedTrack(null)
          setQuery('')
          setTracks([])
          setNotes('')
          setMentionedUsers([])
          setPeopleNames([])
          setPeopleInput('')
          setSelectedMood(null)
          setShowMoodPicker(false)
          await fetchTodayData() // Refresh to show it now exists
        } else if (res.status === 403 && data.upgradeRequired) {
          // Paywall hit - show upgrade message
          setMessage({ 
            type: 'error', 
            text: data.message || 'Entry limit reached. Upgrade to premium for unlimited entries.',
            upgradeRequired: true,
            currentCount: data.currentCount,
            limit: data.limit,
          })
        } else {
          setMessage({ type: 'error', text: data.error || 'Failed to create entry' })
        }
      }
    } catch (error) {
      setMessage({ type: 'error', text: 'Failed to save entry' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`space-y-6 ${animateSwipeIn ? 'animate-swipe-in' : ''}`}>
      {/* Milestone Celebration Modal */}
      {showMilestoneModal && newMilestone && (
        <MilestoneModal
          milestone={{
            type: newMilestone.type,
            headline: newMilestone.headline || newMilestone.message,
            body: newMilestone.body || newMilestone.message,
            icon: newMilestone.icon || '🎉',
            reward: newMilestone.reward || undefined,
          }}
          onClose={() => {
            setShowMilestoneModal(false)
            setNewMilestone(null)
          }}
          onShare={() => {
            // Share achievement
            if (navigator.share) {
              navigator.share({
                title: newMilestone.headline || newMilestone.message,
                text: newMilestone.body || newMilestone.message,
              })
            }
          }}
        />
      )}

      {/* Variable Reward Delighter */}
      {showDelighter && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 animate-slide-up">
          <div className="bg-accent/90 text-bg rounded-xl p-4 shadow-lg border-2 border-accent">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{showDelighter.icon}</span>
              <p className="font-medium">{showDelighter.message}</p>
            </div>
          </div>
        </div>
      )}
      
      <div>
        <div className="flex items-center justify-between gap-3 mb-5">
          <h3 className="font-title text-2xl font-normal text-text">
            {existingEntry ? 'Update song' : 'Log a song'}
          </h3>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            onClick={(e) => e.currentTarget.showPicker?.()}
            className="h-9 px-3 bg-surface border border-white/10 rounded-lg text-xs text-text-muted cursor-pointer focus:outline-none focus:border-accent/60"
            title="Change date"
          />
        </div>

        {!checkingEntry && existingEntry && (
          <div className="mb-4 px-3.5 py-2.5 bg-surface/80 border border-white/[0.08] rounded-xl text-[13px] text-text-muted">
            Currently logged: <span className="text-text font-medium">{existingEntry.songTitle}</span> by {existingEntry.artist}. Picking a new song keeps your notes.
          </div>
        )}

        <div className="mb-4">
          <label className="block text-xs font-medium text-text-muted mb-1.5">Search Spotify</label>
          <div className="relative">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Song title or artist..."
              className="w-full h-12 px-4 pr-10 bg-surface border border-white/10 focus:border-accent/60 focus:outline-none rounded-xl text-text placeholder:text-text-muted/60 transition-colors"
            />
            {searching && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <div className="w-4 h-4 border-2 border-white/20 border-t-accent rounded-full animate-spin" />
              </div>
            )}
          </div>
          {searchError && (
            <p className="text-xs text-red-300 mt-1.5">Search failed. Check your connection and keep typing to retry.</p>
          )}
        </div>

        {tracks.length > 0 && (
          <div className="mb-4">
            <label className="block mb-2">Select a Song</label>
            <div className="space-y-2">
              {tracks.map((track) => (
                <div
                  key={track.id}
                  onClick={() => setSelectedTrack(track)}
                  className={`p-3 border rounded cursor-pointer transition-colors ${
                    selectedTrack?.id === track.id
                      ? 'border-primary bg-primary/10'
                      : 'border-primary/30 hover:border-primary/60'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {track.albumArt && (
                      <Image
                        src={track.albumArt}
                        alt={track.album}
                        width={60}
                        height={60}
                        className="rounded"
                      />
                    )}
                    <div>
                      <div className="font-semibold">{track.name}</div>
                      <div className="text-sm text-primary/80">{track.artist}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {selectedTrack && (
          <div className="mb-4 p-4 bg-card border border-primary rounded">
            <div className="flex gap-4 mb-4">
              {selectedTrack.albumArt && (
                <Image
                  src={selectedTrack.albumArt}
                  alt={selectedTrack.album}
                  width={200}
                  height={200}
                  className="rounded"
                />
              )}
              <div>
                <h4 className="text-xl font-bold">{selectedTrack.name}</h4>
                <p className="text-primary/80">{selectedTrack.artist}</p>
                <p className="text-sm text-primary/60">{selectedTrack.album}</p>
                <div className="mt-2">
                  <SpotifyAttribution variant="minimal" />
                </div>
              </div>
            </div>

            <div className="mb-4">
              <label className="block mb-2 flex items-center gap-1.5">
                People in Your Day <span className="text-sm text-primary/60">(Private)</span>
                <InfoTooltip title="People in Your Day" iconSize={14}>
                  <p>A private record of who you were with today. Only you can see these tags.</p>
                  <p>You can tag anyone — friends on SongBird or people who aren't on the app. Great for remembering "I was at dinner with Sarah" or "road trip with Mom."</p>
                  <p className="text-xs italic">Different from Mentions below, which notify your friends.</p>
                </InfoTooltip>
              </label>
              
              {/* Tagged people display */}
              {peopleNames.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {peopleNames.map((name, index) => {
                    // Check if this person is a friend
                    const isFriend = friends.some(f => f.name === name || f.email.split('@')[0] === name)
                    return (
                      <span
                        key={index}
                        className={`px-3 py-1 rounded-full text-sm flex items-center gap-2 ${
                          isFriend 
                            ? 'bg-accent/30 border border-accent/50' 
                            : 'bg-blue-600/30 border border-blue-500/50'
                        }`}
                      >
                        {isFriend && <span className="text-xs">👤</span>}
                        {name}
                        <button
                          onClick={() => removePerson(name)}
                          className="hover:text-red-400 text-lg leading-none"
                          type="button"
                        >
                          ×
                        </button>
                      </span>
                    )
                  })}
                </div>
              )}

              {/* Input area with friend picker toggle */}
              <div className="relative">
                <div className="flex gap-2">
                  <div className="flex-1 relative">
                    <input
                      type="text"
                      value={peopleInput}
                      onChange={(e) => {
                        setPeopleInput(e.target.value)
                        setPeopleSearch(e.target.value)
                        setShowPeopleFriendPicker(e.target.value.length > 0)
                      }}
                      onKeyDown={handlePeopleInputKeyDown}
                      onFocus={() => setShowPeopleFriendPicker(true)}
                      placeholder="Type a name or search friends..."
                      className="w-full px-3 py-2 bg-bg border border-primary rounded text-primary placeholder:text-primary/40"
                    />
                    
                    {/* Friend suggestions dropdown */}
                    {showPeopleFriendPicker && friends.length > 0 && (
                      <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-card border border-primary rounded-lg shadow-lg max-h-48 overflow-y-auto">
                        {/* Show matching friends */}
                        {friends
                          .filter(f => {
                            const searchLower = peopleSearch.toLowerCase()
                            const name = f.name?.toLowerCase() || ''
                            const email = f.email.toLowerCase()
                            return (name.includes(searchLower) || email.includes(searchLower)) &&
                              !peopleNames.includes(f.name || f.email.split('@')[0])
                          })
                          .slice(0, 5)
                          .map((friend) => (
                            <button
                              key={friend.id}
                              type="button"
                              onClick={() => {
                                addPerson(friend.name || friend.email.split('@')[0])
                                setPeopleInput('')
                                setPeopleSearch('')
                                setShowPeopleFriendPicker(false)
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-primary/10 flex items-center gap-2 transition-colors"
                            >
                              <span className="w-6 h-6 rounded-full bg-accent/20 flex items-center justify-center text-xs text-accent">
                                {(friend.name || friend.email)[0].toUpperCase()}
                              </span>
                              <span className="flex-1 truncate">{friend.name || friend.email}</span>
                              <span className="text-xs text-primary/50">Friend</span>
                            </button>
                          ))}
                        
                        {/* Option to add as custom name */}
                        {peopleSearch.trim() && !friends.some(f => 
                          (f.name?.toLowerCase() === peopleSearch.toLowerCase()) || 
                          (f.email.split('@')[0].toLowerCase() === peopleSearch.toLowerCase())
                        ) && (
                          <button
                            type="button"
                            onClick={() => {
                              addPerson(peopleSearch.trim())
                              setPeopleInput('')
                              setPeopleSearch('')
                              setShowPeopleFriendPicker(false)
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-primary/10 flex items-center gap-2 border-t border-primary/20 transition-colors"
                          >
                            <span className="w-6 h-6 rounded-full bg-blue-600/20 flex items-center justify-center text-xs">
                              +
                            </span>
                            <span className="flex-1">Add "{peopleSearch.trim()}"</span>
                            <span className="text-xs text-primary/50">Custom</span>
                          </button>
                        )}

                        {/* No results message */}
                        {peopleSearch.trim() && 
                          friends.filter(f => {
                            const searchLower = peopleSearch.toLowerCase()
                            const name = f.name?.toLowerCase() || ''
                            const email = f.email.toLowerCase()
                            return name.includes(searchLower) || email.includes(searchLower)
                          }).length === 0 && (
                          <div className="px-3 py-2 text-sm text-primary/50">
                            No friends match. Press Enter to add "{peopleSearch.trim()}"
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                
                {/* Click outside to close */}
                {showPeopleFriendPicker && (
                  <div 
                    className="fixed inset-0 z-10" 
                    onClick={() => setShowPeopleFriendPicker(false)}
                  />
                )}
              </div>
              
              <p className="text-xs text-primary/60 mt-1">
                Search for friends to tag, or type any name and press Enter.
              </p>
            </div>

            <div className="mb-4">
              <label className="block mb-2 flex items-center gap-1.5">
                Mention Friends <span className="text-sm text-primary/60">(They'll be notified)</span>
                <InfoTooltip title="Mention Friends" iconSize={14}>
                  <p>Mentions are social — the friend gets a notification and can see they were included in your entry.</p>
                  <p>Use this when you want a friend to know you thought of them, or to share a moment together.</p>
                  <p className="text-xs italic">Only SongBird friends can be mentioned. Use "People in Your Day" above for private tags.</p>
                </InfoTooltip>
              </label>
              
              {/* Selected mentions display */}
              {mentionedUsers.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {mentionedUsers.map((user) => (
                    <span
                      key={user.id}
                      className="px-3 py-1 bg-green-600/30 border border-green-500/50 rounded-full text-sm flex items-center gap-2"
                    >
                      @{user.name || user.email.split('@')[0]}
                      <button
                        onClick={() => removeMentionedUser(user.id)}
                        className="hover:text-red-400"
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              
              {friends.length === 0 ? (
                <div className="text-sm text-primary/60 p-2 bg-bg rounded border border-primary/30">
                  No friends yet. Add friends in the Friends tab to mention them!
                </div>
              ) : (
                <div className="relative">
                  <input
                    type="text"
                    value={friendSearch}
                    onChange={(e) => setFriendSearch(e.target.value)}
                    placeholder="Search friends to mention..."
                    className="w-full px-3 py-2 bg-bg border border-primary rounded text-primary placeholder:text-primary/40"
                  />
                  
                  {/* Friend search results dropdown */}
                  {friendSearch.trim() && (
                    <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-card border border-primary rounded-lg shadow-lg max-h-48 overflow-y-auto">
                      {friends
                        .filter(f => {
                          const searchLower = friendSearch.toLowerCase()
                          const name = f.name?.toLowerCase() || ''
                          const email = f.email.toLowerCase()
                          return (name.includes(searchLower) || email.includes(searchLower)) &&
                            !mentionedUsers.find(u => u.id === f.id)
                        })
                        .slice(0, 8)
                        .map((friend) => (
                          <button
                            key={friend.id}
                            type="button"
                            onClick={() => {
                              addMentionedUser(friend)
                              setFriendSearch('')
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-primary/10 flex items-center gap-2 transition-colors"
                          >
                            <span className="w-6 h-6 rounded-full bg-green-600/20 flex items-center justify-center text-xs text-green-400">
                              {(friend.name || friend.email)[0].toUpperCase()}
                            </span>
                            <span className="flex-1 truncate">{friend.name || friend.email}</span>
                          </button>
                        ))}
                      
                      {friends.filter(f => {
                        const searchLower = friendSearch.toLowerCase()
                        const name = f.name?.toLowerCase() || ''
                        const email = f.email.toLowerCase()
                        return (name.includes(searchLower) || email.includes(searchLower)) &&
                          !mentionedUsers.find(u => u.id === f.id)
                      }).length === 0 && (
                        <div className="px-3 py-2 text-sm text-primary/50">
                          No friends found matching "{friendSearch}"
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              
              <p className="text-xs text-primary/60 mt-1">
                Type to search your friends. They'll get a notification when you save.
              </p>
            </div>

            <div className="mb-4">
              <label className="block mb-2">Enter Notes for the Day</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="What made this song special today?"
                rows={4}
                className="w-full px-4 py-2 bg-card border border-primary rounded text-primary"
              />
            </div>

            {/* Mood Picker - Optional, after notes, before save */}
            <div className="mb-4">
              <label className="block mb-2 text-text/80 flex items-center gap-1.5">
                How did today feel? <span className="text-sm text-text/60 font-normal">(Optional)</span>
                <InfoTooltip title="Why Track Mood?" iconSize={14}>
                  <p>Mood tags help SongBird find patterns between your emotions and music over time.</p>
                  <p>For example, you might discover you listen to more upbeat music on good days, or that certain artists appear when you're feeling reflective.</p>
                  <p>These patterns show up in your Insights and Wrapped summary.</p>
                </InfoTooltip>
              </label>
              {!showMoodPicker ? (
                <button
                  onClick={() => setShowMoodPicker(true)}
                  className="w-full px-4 py-2 bg-surface border border-text/20 rounded-lg text-text/60 hover:bg-surface/80 transition-colors text-left"
                >
                  {selectedMood ? (
                    <span className="flex items-center gap-2">
                      <span className="text-2xl">{selectedMood}</span>
                      <span className="text-text/40 text-sm">Tap to change</span>
                    </span>
                  ) : (
                    'Add mood'
                  )}
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-2">
                    {['😊', '😌', '😢', '🔥', '😴', '🎉', '❤️', '😤'].map((mood) => (
                      <button
                        key={mood}
                        onClick={() => {
                          setSelectedMood(mood)
                          setShowMoodPicker(false)
                        }}
                        className={`p-3 rounded-lg text-2xl border-2 transition-all hover:scale-110 ${
                          selectedMood === mood
                            ? 'border-accent bg-accent/10'
                            : 'border-text/20 bg-surface hover:border-text/40'
                        }`}
                      >
                        {mood}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Or type any emoji..."
                      className="flex-1 px-3 py-2 bg-surface border border-text/20 rounded-lg text-2xl text-center focus:border-accent focus:outline-none"
                      maxLength={4}
                      value=""
                      onChange={(e) => {
                        const val = e.target.value.trim()
                        if (val) {
                          const picked = Array.from(val)[0]
                          if (picked && picked.charCodeAt(0) > 127) {
                            setSelectedMood(picked)
                            setShowMoodPicker(false)
                          }
                        }
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => {
                        setShowMoodPicker(false)
                        setSelectedMood(null)
                      }}
                      className="text-sm text-text/60 hover:text-text transition-colors"
                    >
                      Skip
                    </button>
                    {selectedMood && (
                      <button
                        onClick={() => setShowMoodPicker(false)}
                        className="text-sm text-accent hover:text-accent/80 transition-colors font-medium"
                      >
                        Keep {selectedMood}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {selectedMood && !showMoodPicker && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-2xl">{selectedMood}</span>
                  <button
                    onClick={() => {
                      setSelectedMood(null)
                      setShowMoodPicker(true)
                    }}
                    className="text-xs text-text/60 hover:text-text transition-colors"
                  >
                    Change
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={saveEntry}
              disabled={loading}
              className="px-6 py-2 bg-primary text-bg font-semibold rounded hover:bg-primary/80 transition-colors"
            >
              {loading ? 'Saving...' : 'Save Entry'}
            </button>
          </div>
        )}

        {message && (
          <div className="space-y-3">
            {message.upgradeRequired ? (
              <UpgradePrompt
                title="Entry Limit Reached"
                message={message.text}
                feature="entries"
                currentCount={message.currentCount}
                limit={message.limit}
                compact={true}
              />
            ) : (
              <div
                className={`p-4 rounded-xl flex items-center gap-3 ${
                  message.type === 'success'
                    ? 'bg-green-900/30 text-green-300 border border-green-500/30'
                    : 'bg-warn-bg text-warn-text border border-red-500/30'
                }`}
              >
                {message.type === 'success' ? (
                  <div className="flex-shrink-0">
                    <ThemeBird size={40} state="sing" />
                  </div>
                ) : (
                  <div className="flex-shrink-0">
                    <ThemeBird size={40} state="curious" />
                  </div>
                )}
                <div className="flex-1">
                  <div className="font-medium">{message.text}</div>
                  {message.type === 'success' && (
                    <div className="text-xs text-green-400/70 mt-1">♪ ♫ ♪</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

    </div>
  )
}


