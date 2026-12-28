import { CopilotChatConfigurationProvider, CopilotSidebar } from '@copilotkit/react-core/v2'
import ChatToolRenderers from './components/ChatToolRenderers.tsx'
import { useApprovalInterrupt } from './components/ApprovalCard.tsx'
import HeadlessChat from './components/HeadlessChat.tsx'
import Orders from './pages/Orders.tsx'
import StateInspector from './components/StateInspector.tsx'
import { AGENT_ID } from './lib/agent.ts'
import { getThreadId, getUser, setUser, startNewThread, USERS } from './lib/user.ts'

// Two ways to put the same agent on the page. A plain path check is enough routing for this demo.
const headless = location.pathname === '/headless'

function SidebarChat() {
  useApprovalInterrupt()
  return (
    <CopilotSidebar
      threadId={getThreadId()}
      labels={{
        modalHeaderTitle: 'Refund Copilot',
        chatInputPlaceholder: 'Ask about an order…',
        welcomeMessageText: 'Hi! Ask me to look up an order or draft a refund.',
      }}
    />
  )
}

export default function App() {
  return (
    <>
      <header className="app-header">
        <strong className="brand">Refund Copilot</strong>
        <a href={headless ? '/' : '/headless'}>{headless ? 'Prebuilt chat' : 'Headless chat'}</a>
        <button onClick={startNewThread}>New conversation</button>
        <label>
          Support agent:{' '}
          <select value={getUser()} onChange={(e) => setUser(e.target.value)}>
            {USERS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
      </header>
      <main className={headless ? 'with-headless' : ''}>
        <Orders />
        <StateInspector />
      </main>
      <ChatToolRenderers />
      {headless ? (
        // Chat configuration is how a thread is chosen without the prebuilt chat: useAgent reads it.
        <CopilotChatConfigurationProvider agentId={AGENT_ID} threadId={getThreadId()} hasExplicitThreadId>
          <HeadlessChat />
        </CopilotChatConfigurationProvider>
      ) : (
        <SidebarChat />
      )}
    </>
  )
}
