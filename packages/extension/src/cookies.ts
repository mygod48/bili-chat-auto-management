import type { SessionCookies } from './types.ts'

export interface CookieRecord {
  name: string
  value: string
}

export type CookieRead =
  | { ok: true; cookies: SessionCookies; loginUid: number }
  | { ok: false; error: string }

function firstValue(cookies: CookieRecord[], name: string): string {
  for (const cookie of cookies) {
    if (cookie.name === name && cookie.value.trim() !== '') return cookie.value
  }
  return ''
}

export function readSessionCookies(cookies: CookieRecord[]): CookieRead {
  const SESSDATA = firstValue(cookies, 'SESSDATA')
  const bili_jct = firstValue(cookies, 'bili_jct')
  const DedeUserID = firstValue(cookies, 'DedeUserID')
  if (SESSDATA === '' || DedeUserID === '') {
    return { ok: false, error: '未登录：没有读到 SESSDATA 或 DedeUserID' }
  }
  if (!/^\d+$/.test(DedeUserID)) {
    return { ok: false, error: 'DedeUserID 不是数字，无法识别当前登录用户' }
  }
  if (bili_jct === '') {
    return { ok: false, error: '已登录，但没有读到 bili_jct，无法同步' }
  }
  return {
    ok: true,
    cookies: { SESSDATA, bili_jct, DedeUserID },
    loginUid: Number(DedeUserID),
  }
}
