'use client'

import { useState, useEffect } from 'react'
import dynamic from 'next/dynamic'

const FeedTab = dynamic(() => import('./FeedTab'))
const AviaryTab = dynamic(() => import('./AviaryTab'))

export default function FlockTab() {
  const [view, setView] = useState<'feed' | 'aviary'>('feed')

  useEffect(() => {
    const handleCommunity = () => setView('aviary')
    window.addEventListener('navigateToAviaryCommunity', handleCommunity)
    return () => window.removeEventListener('navigateToAviaryCommunity', handleCommunity)
  }, [])

  return (
    <div className="max-w-xl mx-auto">
      {/* iOS-style segmented control */}
      <div className="flex justify-center mb-5">
        <div className="inline-flex bg-surface/90 border border-white/[0.07] rounded-xl p-1 gap-1 w-full max-w-[260px]">
          <button
            onClick={() => setView('feed')}
            className={`flex-1 py-1.5 px-3 rounded-lg text-[13px] font-medium transition-colors ${
              view === 'feed'
                ? 'bg-card text-text shadow-sm'
                : 'text-text-muted hover:text-text'
            }`}
          >
            Feed
          </button>
          <button
            onClick={() => setView('aviary')}
            className={`flex-1 py-1.5 px-3 rounded-lg text-[13px] font-medium transition-colors ${
              view === 'aviary'
                ? 'bg-card text-text shadow-sm'
                : 'text-text-muted hover:text-text'
            }`}
          >
            Aviary
          </button>
        </div>
      </div>

      <div hidden={view !== 'feed'}>
        <FeedTab />
      </div>
      <div hidden={view !== 'aviary'}>
        <AviaryTab />
      </div>
    </div>
  )
}
