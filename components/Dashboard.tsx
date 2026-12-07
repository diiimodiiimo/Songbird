'use client'

import { useState, useEffect, useCallback } from 'react'
import { useUser } from '@clerk/nextjs'
import dynamic from 'next/dynamic'
import { Disc3, BookOpen, Users, User } from 'lucide-react'
import Navigation from './Navigation'
import { stopActivePreview } from './PreviewButton'

const TabLoading = () => (
  <div className="flex justify-center py-16">
    <div className="text-sm text-text-muted">Loading...</div>
  </div>
)

// Each tab loads as its own chunk, so first paint only ships the active tab
const AddEntryTab = dynamic(() => import('./AddEntryTab'), { loading: TabLoading })
const MemoryTab = dynamic(() => import('./MemoryTab'), { loading: TabLoading })
const FlockTab = dynamic(() => import('./FlockTab'), { loading: TabLoading })
const ProfileTab = dynamic(() => import('./ProfileTab'), { loading: TabLoading })

export default function Dashboard() {
  const { user } = useUser()
  const [activeTab, setActiveTab] = useState('today')
  // Tabs stay mounted after first visit so switching back is instant (no refetch)
  const [visitedTabs, setVisitedTabs] = useState<string[]>(['today'])

  const navigateToTab = useCallback((tabId: string) => {
    stopActivePreview() // leaving a tab shouldn't leave a song playing
    setActiveTab(tabId)
    setVisitedTabs((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]))
  }, [])

  useEffect(() => {
    const handleNavigateToWrapped = () => navigateToTab('history')
    const handleNavigateToMemory = () => navigateToTab('history')
    const handleNavigateToFriends = () => navigateToTab('flock')
    const handleNavigateToFeed = () => navigateToTab('flock')
    const handleNavigateToInsights = () => navigateToTab('history')
    const handleNavigateToLeaderboard = () => {
      navigateToTab('flock')
      window.dispatchEvent(new Event('navigateToAviaryCommunity'))
    }
    window.addEventListener('navigateToWrapped', handleNavigateToWrapped)
    window.addEventListener('navigateToMemory', handleNavigateToMemory)
    window.addEventListener('navigateToFriends', handleNavigateToFriends)
    window.addEventListener('navigateToFeed', handleNavigateToFeed)
    window.addEventListener('navigateToInsights', handleNavigateToInsights)
    window.addEventListener('navigateToLeaderboard', handleNavigateToLeaderboard)
    return () => {
      window.removeEventListener('navigateToWrapped', handleNavigateToWrapped)
      window.removeEventListener('navigateToMemory', handleNavigateToMemory)
      window.removeEventListener('navigateToFriends', handleNavigateToFriends)
      window.removeEventListener('navigateToFeed', handleNavigateToFeed)
      window.removeEventListener('navigateToInsights', handleNavigateToInsights)
      window.removeEventListener('navigateToLeaderboard', handleNavigateToLeaderboard)
    }
  }, [user, navigateToTab])

  // 4 clean iPhone tabs: Today | Memory | Flock | Profile
  const mainTabs = [
    { id: 'today', label: 'Today', icon: Disc3 },
    { id: 'history', label: 'Memory', icon: BookOpen },
    { id: 'flock', label: 'Flock', icon: Users },
    { id: 'profile', label: 'Profile', icon: User },
  ]

  const renderTab = (tabId: string) => {
    switch (tabId) {
      case 'today': return <AddEntryTab />
      case 'history': return <MemoryTab />
      case 'flock': return <FlockTab />
      case 'profile': return <ProfileTab />
      default: return <AddEntryTab />
    }
  }

  return (
    <div className="min-h-screen bg-bg text-text">
      <Navigation />

      {/* Main Content — visited tabs stay mounted, inactive ones are hidden */}
      <main className="max-w-xl mx-auto px-4 pt-4 pb-28">
        {visitedTabs.map((tabId) => (
          <div key={tabId} hidden={activeTab !== tabId}>
            {renderTab(tabId)}
          </div>
        ))}
      </main>

      {/* Bottom Tab Bar — iOS translucent dock */}
      <nav
        aria-label="Primary"
        className="fixed bottom-0 left-0 right-0 bg-bg/90 backdrop-blur-lg border-t border-white/[0.07] z-50 safe-area-bottom"
      >
        <div className="max-w-xl mx-auto flex justify-around items-center px-2 pt-2 pb-1">
          {mainTabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => navigateToTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 min-w-[64px] py-1 rounded-xl transition-colors ${
                  isActive ? 'text-accent' : 'text-text-muted hover:text-text'
                }`}
              >
                <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.1 : 1.75} />
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
