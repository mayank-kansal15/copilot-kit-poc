import { CopilotSidebar } from '@copilotkit/react-core/v2'
import ChatToolRenderers from './components/ChatToolRenderers.tsx'
import Orders from './pages/Orders.tsx'
import StateInspector from './components/StateInspector.tsx'
import { getThreadId, getUser, setUser, startNewThread, USERS } from './lib/user.ts'

export default function App() {
  return (
    <>
      <header>
        <strong>Refund Copilot</strong>
        <button onClick={startNewThread}>New conversation</button>
        <label>
          Support agent:{' '}
          <select value={getUser()} onChange={(e) => setUser(e.target.value)}>
            {USERS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
      </header>
      <main>
        <Orders />
        <StateInspector />
      </main>
      <ChatToolRenderers />
      <CopilotSidebar threadId={getThreadId()} />
    </>
  )
}
