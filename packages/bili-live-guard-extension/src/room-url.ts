export interface LiveRoomCandidate {
  candidateId: string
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
  if (!/^[1-9]\d*$/.test(match[1])) return null
  return { candidateId: match[1], url: `${url.origin}${url.pathname}` }
}
