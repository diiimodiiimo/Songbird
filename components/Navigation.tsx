'use client'

import { useState, useEffect } from 'react'
import { useUser } from '@clerk/nextjs'
import Link from 'next/link'
import Notifications from './Notifications'
import WhatsNew from './WhatsNew'
import { ThemeBirdLogo } from './ThemeBird'

export default function Navigation() {
  const { user, isLoaded } = useUser()
  const [mounted, setMounted] = useState(false)

  // Prevent hydration mismatch by only rendering after mount
  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <nav className="sticky top-0 z-40 bg-bg/85 backdrop-blur-md border-b border-white/[0.07] px-4 py-2.5 safe-area-top">
      <div className="max-w-xl mx-auto flex justify-between items-center">
        <Link href="/" className="flex items-center">
          <ThemeBirdLogo size={28} textSize="md" interactive showTooltip />
        </Link>
        <div className="flex items-center gap-2">
          {mounted && isLoaded && user && (
            <>
              <WhatsNew />
              <Notifications />
            </>
          )}
        </div>
      </div>
    </nav>
  )
}


