export type AdminRole = 'NONE' | 'READ_ONLY' | 'FULL'

export function isFullAdmin(role: AdminRole | null | undefined): boolean {
  return role === 'FULL'
}

export function canViewAdmin(role: AdminRole | null | undefined): boolean {
  return role === 'FULL' || role === 'READ_ONLY'
}

export function parseAdminRole(value: unknown): AdminRole {
  if (value === 'FULL' || value === 'READ_ONLY' || value === 'NONE') {
    return value
  }
  return 'NONE'
}

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  NONE: 'None',
  READ_ONLY: 'Read-only Admin',
  FULL: 'Full Admin',
}
