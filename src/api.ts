export type User = {
  id: string
  name: string | null
  surname: string | null
  login: string
  role: 'student' | 'mentor' | 'admin'
}
let csrf = ''
export function setSession(value: string) {
  csrf = value
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const session = csrf
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 90000)
  try {
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'X-Temper': '1', 'X-CSRF': session, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await response.json()
    if (response.status === 401 && session && session === csrf) window.dispatchEvent(new Event('session-ended'))
    if (!response.ok) throw Object.assign(new Error(data.message), { status: response.status })
    return data
  } catch (error) {
    if (error instanceof Error && error.constructor === Error) throw error
    throw new Error('Нет связи с сервером. Повторите отправку.')
  } finally {
    clearTimeout(timer)
  }
}
