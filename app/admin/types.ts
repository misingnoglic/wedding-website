import type { AdminRole } from '@/lib/adminRole'
import type { LinkEndpoint } from '@/lib/seating'

export type Guest = {
  id: string
  familyId: string
  title: string | null
  name: string
  email: string | null
  phoneNumber: string | null
  isAttendingWelcome: boolean | null
  isAttendingRehearsalDinner: boolean | null
  isAttendingWedding: boolean | null
  predictedIsAttendingWelcome: boolean | null
  predictedIsAttendingRehearsalDinner: boolean | null
  predictedIsAttendingWedding: boolean | null
  dietaryRestrictions: string | null
  arrivalFlightNumber: string | null
  arrivalDate: string | null
  departureFlightNumber: string | null
  departureDate: string | null
  hotelName: string | null
  songRequests: string | null
  excludeFromSeating: boolean
  seatRequirement: string | null
  seatingWeight: number | null
  phoneProblem?: string | null // Why texts to this number fail (e.g. a landline); filled in by the admin page
  picsUploaded?: number
  partyPicsUploaded?: number
  picsTagged?: number
  partyPicsTagged?: number
  createdAt: Date | string
  updatedAt: Date | string
}

export type FlatGuest = Guest & {
  familyName: string
  familyPassword?: string
  isRehearsalDinnerInvited: boolean
  hasLoggedIn: boolean
}

export type FamilyWithGuests = {
  id: string
  name: string
  password: string
  adminRole: AdminRole
  isRehearsalDinnerInvited: boolean
  persianTime: boolean
  hasLoggedIn: boolean
  passwordUpdatedAt: Date | string | null
  createdAt: Date | string
  updatedAt: Date | string
  guests: Guest[]
}

export type AuditEventItem = {
  id: string
  familyId: string | null
  actorType: string
  actorName: string
  eventType: string
  description: string
  details: string | null
  createdAt: Date | string
  family?: {
    id: string
    name: string
  } | null
}

export type SeatingGroupItem = {
  id: string
  name: string
  color: string | null
  affinity: number
  seatingWeight: number | null
  memberIds: string[]
}

export type GuestRelationshipItem = {
  guestAId: string
  guestBId: string
  affinity: number | null
  constraint: string | null
  note: string | null
}

export type SeatingLinkItem = {
  a: LinkEndpoint
  b: LinkEndpoint
  affinity: number
}

export type SeatingData = {
  groups: SeatingGroupItem[]
  links: SeatingLinkItem[]
  relationships: GuestRelationshipItem[]
}

export type TabType = 'families' | 'guests' | 'dietary' | 'travel' | 'songs' | 'messages' | 'activity' | 'predictions' | 'seating'
export type RsvpFilter = 'all' | 'attending_wedding' | 'declined_wedding' | 'pending_wedding' | 'attending_welcome' | 'attending_rehearsal' | 'no_rsvp' | 'mixed_rsvp'
export type TravelFilter = 'all' | 'has_flights' | 'has_hotel' | 'missing_travel'
export type SortOption = 'name_asc' | 'name_desc' | 'guests_desc' | 'updated_desc'
export type ActivityFilter = 'all' | 'visits' | 'rsvps' | 'messages' | 'management' | 'auth'

export interface AdminStats {
  totalFamilies: number
  totalGuests: number
  weddingAccepted: number
  weddingDeclined: number
  weddingPending: number
  weddingPredictedAccepted: number
  weddingPredictedDeclined: number
  rehearsalAccepted: number
  rehearsalDeclined: number
  rehearsalPending: number
  rehearsalPredictedAccepted: number
  rehearsalPredictedDeclined: number
  welcomeAccepted: number
  welcomeDeclined: number
  welcomePending: number
  welcomePredictedAccepted: number
  welcomePredictedDeclined: number
  responseRate: number
  acceptanceRate: number
  hasFlightsCount: number
  hasHotelCount: number
  dietaryCount: number
  songRequestsCount: number
  websiteVisitsCount: number
  totalAuditEvents: number
}

// A guest's answers for each event they're invited to (null = not answered yet)
export const rsvpAnswers = (guest: Guest, isRehearsalDinnerInvited: boolean) => [
  guest.isAttendingWelcome,
  guest.isAttendingWedding,
  ...(isRehearsalDinnerInvited ? [guest.isAttendingRehearsalDinner] : []),
]

