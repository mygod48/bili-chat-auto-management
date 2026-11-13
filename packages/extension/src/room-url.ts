export interface LiveRoomCandidate {
  candidateId: number
  url: string
}

const ROOM_PATH = /^\/(?:(?:h5|blanc)\/)?(\d+)\/?$/

export function parseLiveRoomUrl(raw: string): LiveRoomCandidate | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.hostname !== 'live.bilibili.com') return null
  const match = ROOM_PATH.exec(url.pathname)
  if (!match?.[1]) return null
  if (match[1] !== String(Number(match[1]))) return null
  const candidateId = Number(match[1])
  if (!Number.isSafeInteger(candidateId) || candidateId <= 0) return null
  return { candidateId, url: `${url.origin}${url.pathname}` }
}
