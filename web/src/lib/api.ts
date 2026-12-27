import { getUser } from './user.ts'

export async function api<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`, { headers: { 'x-demo-user': getUser() } })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json()
}
