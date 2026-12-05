'use client'

import { useEffect, useState, useMemo, useTransition } from 'react'
import {
  SW_NOTIFICATION_NAVIGATE_EVENT,
  type NotificationNavigateDetail,
} from '@/app/components/ServiceWorkerRegistrar'
import { type AdminRole, isFullAdmin } from '@/lib/adminRole'
import { isInSeatingPool } from '@/lib/seating'
import type { InboxThread } from '@/lib/inbox'
import type { FlightBoard } from '@/lib/flightData'
import type { AudienceItineraryGroup } from '@/lib/smsAudience'
import {
  FamilyWithGuests,
  FlatGuest,
  AuditEventItem,
  TabType,
  SeatingData,
  RsvpFilter,
  TravelFilter,
  SortOption,
  AdminStats,
  rsvpAnswers,
} from './types'

import AdminHeader from './components/AdminHeader'
import AdminKpiCards from './components/AdminKpiCards'
import AdminFilterBar from './components/AdminFilterBar'
import AdminSidebar from './components/AdminSidebar'
import ReadOnlyBanner from './components/ReadOnlyBanner'

import FamiliesTab from './components/tabs/FamiliesTab'
import GuestsTab from './components/tabs/GuestsTab'
import DietaryTab from './components/tabs/DietaryTab'
import TravelTab from './components/tabs/TravelTab'
import SongsTab from './components/tabs/SongsTab'
import MessagesTab, { MessagesTarget } from './components/tabs/MessagesTab'
import ActivityLogTab from './components/tabs/ActivityLogTab'
import PredictionsTab from './components/tabs/PredictionsTab'
import SeatingTab from './components/tabs/SeatingTab'

import AddFamilyModal from './components/modals/AddFamilyModal'
import EditFamilyModal from './components/modals/EditFamilyModal'
import DeleteFamilyModal from './components/modals/DeleteFamilyModal'
import AddGuestModal from './components/modals/AddGuestModal'
import EditGuestModal from './components/modals/EditGuestModal'
import DeleteGuestModal from './components/modals/DeleteGuestModal'

interface AdminDashboardProps {
  initialFamilies: FamilyWithGuests[]
  initialAuditEvents: AuditEventItem[]
  initialThreads: InboxThread[]
  seating: SeatingData
  flights: FlightBoard
  itineraryGroups: AudienceItineraryGroup[]
  initialTab?: TabType
  initialPhone?: string
  initialGroupId?: string
  currentAdmin: {
    id: string
    name: string
    adminRole: AdminRole
  }
}

export default function AdminDashboard({
  initialFamilies,
  initialAuditEvents,
  initialThreads,
  seating,
  flights,
  itineraryGroups,
  initialTab,
  initialPhone,
  initialGroupId,
  currentAdmin,
}: AdminDashboardProps) {
  const canEdit = isFullAdmin(currentAdmin.adminRole)
  const [activeTab, setActiveTab] = useState<TabType>(initialTab || 'families')
  // Where the Messages tab should open (a conversation or a prefilled composer)
  const [messagesTarget, setMessagesTarget] = useState<MessagesTarget | undefined>(() => {
    if (initialPhone) return { phone: initialPhone }
    if (initialGroupId) {
      const group = itineraryGroups.find((g) => g.id === initialGroupId)
      if (group) {
        const declinedIds = new Set(
          initialFamilies.flatMap((f) => f.guests).filter((g) => g.isAttendingWedding === false).map((g) => g.id)
        )
        const guestIds = group.memberIds.filter((id) => !declinedIds.has(id))
        return { compose: { guestIds, label: `Itinerary: ${group.name}` } }
      }
    }
    return undefined
  })
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)

  // Handle push notification clicks when /admin is already open in the PWA
  useEffect(() => {
    const handleNotificationNavigate = (e: Event) => {
      const { pathname, search, href } = (e as CustomEvent<NotificationNavigateDetail>).detail
      if (pathname !== '/admin') return
      e.preventDefault()
      window.history.replaceState(null, '', href)
      const params = new URLSearchParams(search)
      const tab = params.get('tab')
      const phone = params.get('phone')
      setIsSidebarOpen(false)
      if (tab === 'messages' || phone) {
        setActiveTab('messages')
        if (phone) {
          setMessagesTarget({ phone })
        }
      } else if (tab === 'seating') {
        setActiveTab('seating')
      } else {
        setActiveTab('families')
      }
    }

    window.addEventListener(SW_NOTIFICATION_NAVIGATE_EVENT, handleNotificationNavigate)
    return () => {
      window.removeEventListener(SW_NOTIFICATION_NAVIGATE_EVENT, handleNotificationNavigate)
    }
  }, [])
  const [searchQuery, setSearchQuery] = useState('')
  const [rsvpFilter, setRsvpFilter] = useState<RsvpFilter>('all')
  const [travelFilter, setTravelFilter] = useState<TravelFilter>('all')
  const [onlyDietary, setOnlyDietary] = useState(false)
  const [sortBy, setSortBy] = useState<SortOption>('name_asc')
  const [expandedFamilies, setExpandedFamilies] = useState<Set<string>>(new Set())

  // Modal target states
  const [isAddFamilyOpen, setIsAddFamilyOpen] = useState(false)
  const [editFamilyTarget, setEditFamilyTarget] = useState<FamilyWithGuests | null>(null)
  const [deleteFamilyTarget, setDeleteFamilyTarget] = useState<FamilyWithGuests | null>(null)
  const [addGuestFamilyTarget, setAddGuestFamilyTarget] = useState<FamilyWithGuests | null>(null)
  const [editGuestTarget, setEditGuestTarget] = useState<FlatGuest | null>(null)
  const [deleteGuestTarget, setDeleteGuestTarget] = useState<FlatGuest | null>(null)

  // Server action transition & feedback alerts
  const [isPending, startTransition] = useTransition()
  const [actionFeedback, setActionFeedback] = useState<{ error?: string; success?: string } | null>(null)

  // Flatten all guests for stats, tables, and searches
  const allGuests = useMemo<FlatGuest[]>(() => {
    const list: FlatGuest[] = []
    initialFamilies.forEach((f) => {
      f.guests.forEach((g) => {
        list.push({
          ...g,
          familyName: f.name,
          familyPassword: f.password,
          isRehearsalDinnerInvited: f.isRehearsalDinnerInvited,
          hasLoggedIn: f.hasLoggedIn,
        })
      })
    })
    return list
  }, [initialFamilies])

  // Compute High-Level Metrics & KPIs
  const stats = useMemo<AdminStats>(() => {
    const totalFamilies = initialFamilies.length
    const totalGuests = allGuests.length

    let weddingAccepted = 0
    let weddingDeclined = 0
    let weddingPending = 0
    let weddingPredictedAccepted = 0
    let weddingPredictedDeclined = 0
    
    let welcomeAccepted = 0
    let welcomeDeclined = 0
    let welcomePending = 0
    let welcomePredictedAccepted = 0
    let welcomePredictedDeclined = 0
    
    let rehearsalAccepted = 0
    let rehearsalDeclined = 0
    let rehearsalPending = 0
    let rehearsalPredictedAccepted = 0
    let rehearsalPredictedDeclined = 0
    let hasFlightsCount = 0
    let hasHotelCount = 0
    let dietaryCount = 0
    let songRequestsCount = 0

    allGuests.forEach((g) => {
      if (g.isAttendingWedding === true) weddingAccepted++
      else if (g.isAttendingWedding === false) weddingDeclined++
      else {
        weddingPending++
        if (g.predictedIsAttendingWedding === true) weddingPredictedAccepted++
        else if (g.predictedIsAttendingWedding === false) weddingPredictedDeclined++
      }

      if (g.isAttendingWelcome === true) welcomeAccepted++
      else if (g.isAttendingWelcome === false) welcomeDeclined++
      else {
        welcomePending++
        if (g.predictedIsAttendingWelcome === true) welcomePredictedAccepted++
        else if (g.predictedIsAttendingWelcome === false) welcomePredictedDeclined++
      }

      if (g.isAttendingRehearsalDinner === true) rehearsalAccepted++
      else if (g.isAttendingRehearsalDinner === false) rehearsalDeclined++
      else {
        rehearsalPending++
        if (g.predictedIsAttendingRehearsalDinner === true) rehearsalPredictedAccepted++
        else if (g.predictedIsAttendingRehearsalDinner === false) rehearsalPredictedDeclined++
      }

      if (g.arrivalFlightNumber || g.departureFlightNumber) hasFlightsCount++
      if (g.hotelName && g.hotelName.trim().length > 0) hasHotelCount++
      if (g.dietaryRestrictions && g.dietaryRestrictions.trim().length > 0) dietaryCount++
      if (g.songRequests && g.songRequests.trim().length > 0) songRequestsCount++
    })

    const respondedGuests = totalGuests - weddingPending
    const responseRate = totalGuests > 0 ? Math.round((respondedGuests / totalGuests) * 100) : 0
    const acceptanceRate = totalGuests > 0 ? Math.round((weddingAccepted / totalGuests) * 100) : 0
    const websiteVisitsCount = initialAuditEvents.filter((ev) => ev.eventType === 'WEBSITE_VISIT').length

    return {
      totalFamilies,
      totalGuests,
      weddingAccepted,
      weddingDeclined,
      weddingPending,
      weddingPredictedAccepted,
      weddingPredictedDeclined,
      welcomeAccepted,
      welcomeDeclined,
      welcomePending,
      welcomePredictedAccepted,
      welcomePredictedDeclined,
      rehearsalAccepted,
      rehearsalDeclined,
      rehearsalPending,
      rehearsalPredictedAccepted,
      rehearsalPredictedDeclined,
      responseRate,
      acceptanceRate,
      hasFlightsCount,
      hasHotelCount,
      dietaryCount,
      songRequestsCount,
      websiteVisitsCount,
      totalAuditEvents: initialAuditEvents.length,
    }
  }, [initialFamilies, allGuests, initialAuditEvents])

  // Filter and sort families
  const filteredFamilies = useMemo(() => {
    return initialFamilies
      .filter((family) => {
        // 1. Search Query Filter
        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase().trim()
          const matchesFamilyName = family.name.toLowerCase().includes(query)
          const matchesPassword = family.password.toLowerCase().includes(query)
          const matchesGuest = family.guests.some((g) => {
            return (
              g.name.toLowerCase().includes(query) ||
              (g.email && g.email.toLowerCase().includes(query)) ||
              (g.phoneNumber && g.phoneNumber.toLowerCase().includes(query)) ||
              (g.hotelName && g.hotelName.toLowerCase().includes(query)) ||
              (g.arrivalFlightNumber && g.arrivalFlightNumber.toLowerCase().includes(query)) ||
              (g.departureFlightNumber && g.departureFlightNumber.toLowerCase().includes(query)) ||
              (g.dietaryRestrictions && g.dietaryRestrictions.toLowerCase().includes(query)) ||
              (g.songRequests && g.songRequests.toLowerCase().includes(query))
            )
          })

          if (!matchesFamilyName && !matchesPassword && !matchesGuest) {
            return false
          }
        }

        // 2. RSVP Status Filter
        if (rsvpFilter !== 'all') {
          if (rsvpFilter === 'attending_wedding') {
            if (!family.guests.some((g) => g.isAttendingWedding === true)) return false
          } else if (rsvpFilter === 'declined_wedding') {
            if (!family.guests.some((g) => g.isAttendingWedding === false)) return false
          } else if (rsvpFilter === 'pending_wedding') {
            if (!family.guests.some((g) => g.isAttendingWedding === null)) return false
          } else if (rsvpFilter === 'attending_welcome') {
            if (!family.guests.some((g) => g.isAttendingWelcome === true)) return false
          } else if (rsvpFilter === 'attending_rehearsal') {
            if (!family.guests.some((g) => g.isAttendingRehearsalDinner === true)) return false
          } else {
            const answers = family.guests.flatMap((g) => rsvpAnswers(g, family.isRehearsalDinnerInvited))
            const answered = answers.filter((a) => a !== null).length
            if (rsvpFilter === 'no_rsvp' && answered > 0) return false
            if (rsvpFilter === 'mixed_rsvp' && (answered === 0 || answered === answers.length)) return false
          }
        }

        // 3. Travel Filter
        if (travelFilter !== 'all') {
          if (travelFilter === 'has_flights') {
            if (!family.guests.some((g) => g.arrivalFlightNumber || g.departureFlightNumber)) return false
          } else if (travelFilter === 'has_hotel') {
            if (!family.guests.some((g) => g.hotelName && g.hotelName.trim().length > 0)) return false
          } else if (travelFilter === 'missing_travel') {
            const attendingGuests = family.guests.filter((g) => g.isAttendingWedding === true)
            if (!attendingGuests.some((g) => !g.arrivalFlightNumber && !g.hotelName)) return false
          }
        }

        // 4. Dietary Filter
        if (onlyDietary) {
          if (!family.guests.some((g) => g.dietaryRestrictions && g.dietaryRestrictions.trim().length > 0)) {
            return false
          }
        }

        return true
      })
      .sort((a, b) => {
        if (sortBy === 'name_asc') return a.name.localeCompare(b.name)
        if (sortBy === 'name_desc') return b.name.localeCompare(a.name)
        if (sortBy === 'guests_desc') return b.guests.length - a.guests.length
        if (sortBy === 'updated_desc') return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        return 0
      })
  }, [initialFamilies, searchQuery, rsvpFilter, travelFilter, onlyDietary, sortBy])

  // Filtered flat guests list
  const filteredGuests = useMemo(() => {
    return allGuests.filter((g) => {
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim()
        const match =
          g.name.toLowerCase().includes(query) ||
          g.familyName.toLowerCase().includes(query) ||
          (g.email && g.email.toLowerCase().includes(query)) ||
          (g.phoneNumber && g.phoneNumber.toLowerCase().includes(query)) ||
          (g.hotelName && g.hotelName.toLowerCase().includes(query)) ||
          (g.arrivalFlightNumber && g.arrivalFlightNumber.toLowerCase().includes(query)) ||
          (g.departureFlightNumber && g.departureFlightNumber.toLowerCase().includes(query)) ||
          (g.dietaryRestrictions && g.dietaryRestrictions.toLowerCase().includes(query)) ||
          (g.songRequests && g.songRequests.toLowerCase().includes(query))
        if (!match) return false
      }

      if (rsvpFilter !== 'all') {
        if (rsvpFilter === 'attending_wedding' && g.isAttendingWedding !== true) return false
        if (rsvpFilter === 'declined_wedding' && g.isAttendingWedding !== false) return false
        if (rsvpFilter === 'pending_wedding' && g.isAttendingWedding !== null) return false
        if (rsvpFilter === 'attending_welcome' && g.isAttendingWelcome !== true) return false
        if (rsvpFilter === 'attending_rehearsal' && g.isAttendingRehearsalDinner !== true) return false
        if (rsvpFilter === 'no_rsvp' || rsvpFilter === 'mixed_rsvp') {
          const answers = rsvpAnswers(g, g.isRehearsalDinnerInvited)
          const answered = answers.filter((a) => a !== null).length
          if (rsvpFilter === 'no_rsvp' && answered > 0) return false
          if (rsvpFilter === 'mixed_rsvp' && (answered === 0 || answered === answers.length)) return false
        }
      }

      if (travelFilter !== 'all') {
        if (travelFilter === 'has_flights' && !g.arrivalFlightNumber && !g.departureFlightNumber) return false
        if (travelFilter === 'has_hotel' && (!g.hotelName || g.hotelName.trim().length === 0)) return false
        if (
          travelFilter === 'missing_travel' &&
          !(g.isAttendingWedding === true && !g.arrivalFlightNumber && !g.hotelName)
        ) {
          return false
        }
      }

      if (onlyDietary && (!g.dietaryRestrictions || g.dietaryRestrictions.trim().length === 0)) {
        return false
      }

      return true
    })
  }, [allGuests, searchQuery, rsvpFilter, travelFilter, onlyDietary])

  // Accordion Toggle Handlers
  const toggleFamilyExpanded = (id: string) => {
    setExpandedFamilies((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandAll = () => setExpandedFamilies(new Set(initialFamilies.map((f) => f.id)))
  const collapseAll = () => setExpandedFamilies(new Set())

  const counts = {
    families: filteredFamilies.length,
    guests: filteredGuests.length,
    messages: initialThreads.filter((t) => t.needsReply).length,
    dietary: stats.dietaryCount,
    travel: stats.hasFlightsCount + stats.hasHotelCount,
    songs: stats.songRequestsCount,
    activity: initialAuditEvents.length,
    seating: allGuests.filter((g) => isInSeatingPool(g)).length,
  }

  const isMessagesTab = activeTab === 'messages'

  return (
    <div className="min-h-screen bg-sand/20 flex flex-col lg:flex-row mx-auto max-w-[1800px] w-full">
      {/* Sidebar Navigation */}
      <AdminSidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setMessagesTarget(undefined)
          setActiveTab(tab)
        }}
        counts={counts}
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        hideMobileToggle={isMessagesTab}
      />

      {/* Main Content Area */}
      <div
        className={`flex-1 w-full px-4 sm:px-6 lg:px-10 space-y-8 lg:space-y-10 animate-fade-in ${
          isMessagesTab ? 'pt-0 pb-4 sm:py-6' : 'py-8 lg:py-12 overflow-x-hidden'
        }`}
      >
        {/* Feedback Alert Toast */}
        {actionFeedback && (
          <div
            className={`p-4 rounded-2xl text-sm font-sans flex justify-between items-center shadow-lg border backdrop-blur-md animate-fade-in ${
              actionFeedback.error
                ? 'bg-red-50/90 text-red-800 border-red-200'
                : 'bg-emerald-50/90 text-emerald-800 border-emerald-200'
            }`}
          >
            <span>{actionFeedback.error || actionFeedback.success}</span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="text-xs font-semibold px-2 py-1 rounded hover:bg-black/10 transition-colors cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Header and KPIs are hidden on Messages so the inbox can fill the screen */}
        {!isMessagesTab && (
        <>
        {!canEdit && <ReadOnlyBanner />}
        {/* Admin Header */}
        <AdminHeader
          currentAdmin={currentAdmin}
          stats={stats}
          initialFamilies={initialFamilies}
          allGuests={allGuests}
          onOpenAddFamily={() => setIsAddFamilyOpen(true)}
        />

        {/* KPI Cards */}
        <AdminKpiCards stats={stats} />
        </>
        )}

        {/* Filter and Search Bar (shown for Families & Guests tabs) */}
        {(activeTab === 'families' || activeTab === 'guests') && (
          <AdminFilterBar
            activeTab={activeTab}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            rsvpFilter={rsvpFilter}
            setRsvpFilter={setRsvpFilter}
            travelFilter={travelFilter}
            setTravelFilter={setTravelFilter}
            onlyDietary={onlyDietary}
            setOnlyDietary={setOnlyDietary}
            sortBy={sortBy}
            setSortBy={setSortBy}
            dietaryCount={stats.dietaryCount}
            onExpandAll={expandAll}
            onCollapseAll={collapseAll}
          />
        )}

      {/* Tab Panels */}
      {activeTab === 'families' && (
        <FamiliesTab
          families={filteredFamilies}
          canEdit={canEdit}
          expandedFamilies={expandedFamilies}
          toggleFamilyExpanded={toggleFamilyExpanded}
          onOpenEditFamily={(f) => setEditFamilyTarget(f)}
          onOpenDeleteFamily={(f) => setDeleteFamilyTarget(f)}
          onOpenAddGuest={(f) => setAddGuestFamilyTarget(f)}
          onOpenEditGuest={(g) => setEditGuestTarget(g)}
          onOpenDeleteGuest={(g) => setDeleteGuestTarget(g)}
          onTextFamily={(f) => {
            setMessagesTarget({ compose: { guestIds: f.guests.map((g) => g.id), label: f.name } })
            setActiveTab('messages')
          }}
          isPending={isPending}
          startTransition={startTransition}
          setActionFeedback={setActionFeedback}
        />
      )}

      {activeTab === 'guests' && (
        <GuestsTab
          guests={filteredGuests}
          canEdit={canEdit}
          onOpenEditGuest={(g) => setEditGuestTarget(g)}
          onOpenDeleteGuest={(g) => setDeleteGuestTarget(g)}
        />
      )}

      {activeTab === 'messages' && (
        <MessagesTab
          initialThreads={initialThreads}
          allGuests={allGuests}
          itineraryGroups={itineraryGroups}
          canEdit={canEdit}
          currentAdminId={currentAdmin.id}
          currentAdminName={currentAdmin.name}
          onOpenMenu={() => setIsSidebarOpen(true)}
          onEditGuest={(g) => setEditGuestTarget(g)}
          initialTarget={messagesTarget}
        />
      )}

      {activeTab === 'dietary' && (
        <DietaryTab
          guests={allGuests}
          canEdit={canEdit}
          onOpenEditGuest={(g) => setEditGuestTarget(g)}
        />
      )}

      {activeTab === 'travel' && (
        <TravelTab
          guests={allGuests}
          flights={flights}
          canEdit={canEdit}
          onOpenEditGuest={(g) => setEditGuestTarget(g)}
        />
      )}

      {activeTab === 'songs' && <SongsTab guests={allGuests} />}

      {activeTab === 'predictions' && <PredictionsTab guests={allGuests} canEdit={canEdit} />}

      {activeTab === 'seating' && <SeatingTab guests={allGuests} seating={seating} canEdit={canEdit} />}

      {activeTab === 'activity' && <ActivityLogTab auditEvents={initialAuditEvents} />}

      {/* Modals */}
      {canEdit && (
        <>
          <AddFamilyModal
            key={`add-family-${isAddFamilyOpen}`}
            isOpen={isAddFamilyOpen}
            onClose={() => setIsAddFamilyOpen(false)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />

          <EditFamilyModal
            key={`edit-family-${editFamilyTarget?.id || 'empty'}`}
            family={editFamilyTarget}
            onClose={() => setEditFamilyTarget(null)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />

          <DeleteFamilyModal
            key={`del-family-${deleteFamilyTarget?.id || 'empty'}`}
            family={deleteFamilyTarget}
            onClose={() => setDeleteFamilyTarget(null)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />

          <AddGuestModal
            key={`add-guest-${addGuestFamilyTarget?.id || 'empty'}`}
            family={addGuestFamilyTarget}
            onClose={() => setAddGuestFamilyTarget(null)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />

          <EditGuestModal
            key={`edit-guest-${editGuestTarget?.id || 'empty'}`}
            guest={editGuestTarget}
            onClose={() => setEditGuestTarget(null)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />

          <DeleteGuestModal
            key={`del-guest-${deleteGuestTarget?.id || 'empty'}`}
            guest={deleteGuestTarget}
            onClose={() => setDeleteGuestTarget(null)}
            isPending={isPending}
            startTransition={startTransition}
            setActionFeedback={setActionFeedback}
          />
        </>
      )}
      </div>
    </div>
  )
}
