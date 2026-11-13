import type { Role } from './types.ts'

export interface RoleInput {
  loginUid: number
  anchorUid: number
  roomId: number
  candidateId: number
  adminRoomIds: number[]
  adminComplete: boolean
  adminError: string | null
}

export type RoleDecision = { ok: true; role: Role; basis: string } | { ok: false; error: string }

function roomNote(candidateId: number, roomId: number): string {
  if (candidateId === roomId) return `链接中的 ${candidateId} 已是真实 room_id。`
  return `链接中的 ${candidateId} 只是入口号，get_info 返回的真实 room_id 是 ${roomId}。`
}

export function decideRole(input: RoleInput): RoleDecision {
  const note = roomNote(input.candidateId, input.roomId)
  if (input.loginUid === input.anchorUid) {
    return {
      ok: true,
      role: 'anchor',
      basis: `登录 UID ${input.loginUid} 与 get_info 返回的主播 UID 相同。${note}`,
    }
  }
  if (input.adminError) return { ok: false, error: input.adminError }
  if (!input.adminComplete) {
    return { ok: false, error: '房管列表不完整，无法确认当前账号是否为该房间房管' }
  }
  if (input.adminRoomIds.includes(input.roomId)) {
    return {
      ok: true,
      role: 'admin',
      basis: `get_by_uid 返回的房管房间包含真实 room_id ${input.roomId}。${note}`,
    }
  }
  return {
    ok: true,
    role: 'none',
    basis: `登录 UID ${input.loginUid} 不是主播 UID ${input.anchorUid}，房管列表里也没有房间 ${input.roomId}。${note}`,
  }
}
