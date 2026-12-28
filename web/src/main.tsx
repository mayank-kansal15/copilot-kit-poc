import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CopilotKitProvider } from '@copilotkit/react-core/v2'
import '@copilotkit/react-core/v2/styles.css'
import './index.css'
import App from './App.tsx'
import { AGENT_ID } from './lib/agent.ts'
import { getUser } from './lib/user.ts'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId={AGENT_ID}
      headers={{ 'x-demo-user': getUser() }}
      useSingleEndpoint={false}
      enableInspector={false}
    >
      <App />
    </CopilotKitProvider>
  </StrictMode>,
)
