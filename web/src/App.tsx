import { CopilotSidebar } from '@copilotkit/react-core/v2'
import { getUser, setUser, USERS } from './lib/user.ts'

export default function App() {
  return (
    <>
      <header>
        <strong>Refund Copilot</strong>
        <label>
          Support agent:{' '}
          <select value={getUser()} onChange={(e) => setUser(e.target.value)}>
            {USERS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
      </header>
      <main>Orders page goes here (Phase 2).</main>
      <CopilotSidebar />
    </>
  )
}
