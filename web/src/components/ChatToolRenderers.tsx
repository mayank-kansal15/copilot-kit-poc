import { useRenderTool } from '@copilotkit/react-core/v2'
import { z } from 'zod'
import { useApprovalInterrupt } from './ApprovalCard.tsx'
import OrderCard from './OrderCard.tsx'
import type { OrderDetail, OrderSummary } from '../lib/types.ts'

// Backend tool results arrive as JSON strings. Errors come back as { error, message }.
function parse<T>(result: string | undefined): T | { message: string } {
  try {
    return JSON.parse(result ?? '')
  } catch {
    return { message: result ?? 'No result' }
  }
}

// Backend tool rendering: the agent's get_order / list_orders calls render as UI in the chat.
export default function ChatToolRenderers() {
  useApprovalInterrupt()

  useRenderTool(
    {
      name: 'get_order',
      parameters: z.object({ order_id: z.number() }),
      render: ({ status, parameters, result }) => {
        if (status !== 'complete') return <p className="muted">Looking up order #{parameters.order_id}…</p>
        const data = parse<OrderDetail>(result)
        return 'id' in data ? <OrderCard order={data} /> : <p className="error">{data.message}</p>
      },
    },
    [],
  )

  useRenderTool(
    {
      name: 'list_orders',
      parameters: z.object({ status: z.enum(['processing', 'shipped', 'delivered', 'refunded']).optional() }),
      render: ({ status, result }) => {
        if (status !== 'complete') return <p className="muted">Loading orders…</p>
        const data = parse<OrderSummary[]>(result)
        return Array.isArray(data)
          ? <>{data.map((o) => <OrderCard key={o.id} order={o} />)}</>
          : <p className="error">{data.message}</p>
      },
    },
    [],
  )

  return null
}
