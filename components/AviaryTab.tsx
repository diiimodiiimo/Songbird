'use client'

import { useState, useEffect } from 'react'
import { Aviary } from '@/components/aviary/Aviary'
import LeaderboardTab from './LeaderboardTab'
import type { AviaryData } from '@/types/aviary'
import { trackAviaryViewed } from '@/lib/analytics-client'

export default function AviaryTab() {
  const [aviaryData, setAviaryData] = useState<AviaryData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [subTab, setSubTab] = useState<'flock' | 'community'>('flock')

  useEffect(() => {
    fetchAviaryData()
    trackAviaryViewed()
  }, [])

  // Allow external navigation to community sub-tab
  useEffect(() => {
    const handleNavigateToCommunity = () => setSubTab('community')
    window.addEventListener('navigateToAviaryCommunity', handleNavigateToCommunity)
    return () => window.removeEventListener('navigateToAviaryCommunity', handleNavigateToCommunity)
  }, [])

  const fetchAviaryData = async () => {
    setLoading(true)
    setError(null)
    
    try {
      const res = await fetch('/api/aviary')
      const data = await res.json()
      
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch aviary data')
      }
      
      setAviaryData(data)
    } catch (err: any) {
      console.error('Error fetching aviary data:', err)
      setError(err.message || 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      {/* Sub-tab toggle */}
      <div className="flex justify-center mb-5">
        <div className="inline-flex bg-surface/80 border border-white/[0.07] rounded-lg p-0.5 gap-1">
          <button
            onClick={() => setSubTab('flock')}
            className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
              subTab === 'flock'
                ? 'bg-primary text-white'
                : 'text-text-muted hover:text-text'
            }`}
          >
            Your Flock
          </button>
          <button
            onClick={() => setSubTab('community')}
            className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
              subTab === 'community'
                ? 'bg-primary text-white'
                : 'text-text-muted hover:text-text'
            }`}
          >
            Community
          </button>
        </div>
      </div>

      {/* Flock sub-tab */}
      {subTab === 'flock' && (
        <>
          {loading ? (
            <div className="flex flex-col items-center justify-center min-h-[45vh] gap-3">
              <div className="w-8 h-8 rounded-full border-2 border-white/10 border-t-accent animate-spin" />
              <p className="text-sm text-text-muted">Gathering the flock...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center min-h-[45vh] gap-3 text-center px-4">
              <h2 className="font-title text-xl text-text">Couldn't load the Aviary</h2>
              <p className="text-sm text-text-muted max-w-sm">{error}</p>
              <button
                onClick={fetchAviaryData}
                className="mt-2 px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                Try Again
              </button>
            </div>
          ) : aviaryData ? (
            <Aviary data={aviaryData} showHeader={false} />
          ) : null}
        </>
      )}

      {/* Community sub-tab */}
      {subTab === 'community' && (
        <LeaderboardTab />
      )}
    </div>
  )
}
