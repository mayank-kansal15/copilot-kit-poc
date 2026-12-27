// Demo identity (two fake support agents). The runtime checks it via the x-demo-user header.
export const USERS = ['alice', 'bob']

export const getUser = () => localStorage.getItem('demo-user') ?? USERS[0]

export function setUser(user: string) {
  localStorage.setItem('demo-user', user)
  location.reload() // headers are read at provider mount
}
