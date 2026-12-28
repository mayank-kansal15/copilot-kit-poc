// Demo identity (two fake support agents). The runtime checks it via the x-demo-user header.
export const USERS = ['alice', 'bob']

export const getUser = () => localStorage.getItem('demo-user') ?? USERS[0]

export function setUser(user: string) {
  localStorage.setItem('demo-user', user)
  location.reload() // headers are read at provider mount
}

// One stable conversation (thread) per demo user, kept in localStorage: a reload reconnects to it and the
// chat, refund case and any pending approval come back. "New conversation" starts a fresh thread.
const threadKey = () => `thread-${getUser()}`

export function getThreadId() {
  let id = localStorage.getItem(threadKey())
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(threadKey(), id)
  }
  return id
}

export function startNewThread() {
  localStorage.setItem(threadKey(), crypto.randomUUID())
  location.reload()
}
