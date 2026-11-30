export interface AdminFamily {
  id: string
  name: string
  persianTime: boolean
  guests: { id: string; name: string; declined: boolean }[] // declined = said no to everything
}

export interface AdminGroup {
  id: string
  name: string
  rsvpEvent: string | null
  memberIds: string[] // Added by hand
  autoMemberIds: string[] // RSVP'd yes to rsvpEvent
}

export const allMembers = (g: AdminGroup) => new Set([...g.memberIds, ...g.autoMemberIds])
