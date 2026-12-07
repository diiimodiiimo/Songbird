'use client'

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'

const WHATS_NEW_SEEN_KEY = 'songbird_whats_new_version'

interface ChangelogEntry {
  version: string
  date: string
  title: string
  changes: Array<{
    type: 'new' | 'improved' | 'fixed'
    text: string
  }>
}

const changelog: ChangelogEntry[] = [
  {
    version: '1.6.0',
    date: 'Dec 2026',
    title: 'Wrapped 2026, Cleaner iPhone Layout & Smarter Search',
    changes: [
      { type: 'new', text: 'SongBird Wrapped 2026 — full-screen Stories deck with tie-breaker games, Musical Era, Flock Overlap, and a shareable summary card' },
      { type: 'new', text: 'Swipe left or right on Memory to flip through On This Day one day at a time' },
      { type: 'improved', text: 'Spotify search now deduplicates Single vs Album versions and merges them in your stats' },
      { type: 'improved', text: 'Refreshed 4-tab iPhone layout (Today, Memory, Flock, Profile) with unified typography' },
      { type: 'fixed', text: 'What\'s New sheet can now be dismissed cleanly on mobile' },
    ],
  },
  {
    version: '1.5.0',
    date: 'Jul 2026',
    title: 'Faster, Fresher, and a Midyear Surprise',
    changes: [
      { type: 'new', text: 'Midyear Rewind — your first six months wrapped early once you hit 30+ songs' },
      { type: 'new', text: 'Tap play on any song to hear a 30-second preview' },
      { type: 'new', text: 'Duets — celebrates when a friend logs a song or artist you logged this week' },
      { type: 'new', text: 'Every song card now tints softly with its album artwork colors' },
      { type: 'improved', text: 'Live search-as-you-type for Spotify tracks' },
    ],
  },
  {
    version: '1.4.0',
    date: 'Feb 2026',
    title: 'Discoverability & Help',
    changes: [
      { type: 'new', text: 'In-app Help & FAQ page and streak explainer' },
      { type: 'improved', text: 'Clearer People vs Mentions tagging and bird unlock progress' },
    ],
  },
]

const CURRENT_VERSION = changelog[0].version

const typeLabels = {
  new: { label: 'New', color: 'bg-emerald-500/15 text-emerald-300' },
  improved: { label: 'Improved', color: 'bg-sky-500/15 text-sky-300' },
  fixed: { label: 'Fixed', color: 'bg-amber-500/15 text-amber-300' },
}

export default function WhatsNew() {
  const [open, setOpen] = useState(false)
  const [hasUnseen, setHasUnseen] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const lastSeen = localStorage.getItem(WHATS_NEW_SEEN_KEY)
    if (lastSeen !== CURRENT_VERSION) {
      setHasUnseen(true)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const handleOpen = () => {
    setOpen(true)
    setHasUnseen(false)
    if (typeof window !== 'undefined') {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, CURRENT_VERSION)
    }
  }

  const modal = open ? (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="bg-surface border border-white/10 rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[82dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between flex-shrink-0">
          <h2 className="text-base font-medium text-text">What's New</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close What's New"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-text-muted hover:text-text transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-7 overflow-y-auto flex-1">
          {changelog.map((entry) => (
            <div key={entry.version}>
              <div className="flex items-center gap-2.5 mb-1.5">
                <span className="text-[11px] font-mono bg-accent/15 text-accent px-2 py-0.5 rounded-md">
                  v{entry.version}
                </span>
                <span className="text-xs text-text-muted">{entry.date}</span>
              </div>
              <h3 className="text-sm font-medium text-text mb-3">{entry.title}</h3>
              <ul className="space-y-2.5">
                {entry.changes.map((change, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed">
                    <span
                      className={`flex-shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded mt-0.5 ${typeLabels[change.type].color}`}
                    >
                      {typeLabels[change.type].label}
                    </span>
                    <span className="text-text-muted">{change.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] flex-shrink-0 safe-area-bottom">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-full py-2.5 bg-primary hover:bg-primary/90 text-white text-sm font-medium rounded-xl transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  ) : null

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label="What's New"
        className="relative w-9 h-9 rounded-full bg-surface/80 border border-white/[0.08] flex items-center justify-center text-text-muted hover:text-text transition-colors"
      >
        <Sparkles className="w-4 h-4" />
        {hasUnseen && (
          <span className="absolute top-1 right-1 w-2 h-2 bg-accent rounded-full" />
        )}
      </button>

      {mounted && modal ? createPortal(modal, document.body) : null}
    </>
  )
}
