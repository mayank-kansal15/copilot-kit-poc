import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CopilotKitProvider } from '@copilotkit/react-core/v2'
import '@copilotkit/react-core/v2/styles.css'
import './index.css'
import App from './App.tsx'
import { getUser } from './lib/user.ts'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId="refund_agent"
      headers={{ 'x-demo-user': getUser() }}
      useSingleEndpoint={false}
    >
      <App />
    </CopilotKitProvider>
  </StrictMode>,
)
