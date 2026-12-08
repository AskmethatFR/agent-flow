import { isRequestIdTaken } from '../contracts/requests'

export type Wake = {
  readonly text: string
  readonly options: { readonly activeTurnBehavior: 'steer'; readonly messageId: string }
}

// A fixed, content-free wake: the id is inserted only when it is on a schema-valid request line, and the
// answer never travels in it (docs/technical/paseo/messaging.md, "How a blocked agent waits").
export const wakeOf = (requestsText: string, id: string): Wake | null =>
  isRequestIdTaken(requestsText, id)
    ? {
        text: `agent-flow: a response to request ${id} is available; read it from responses.jsonl`,
        options: { activeTurnBehavior: 'steer', messageId: id },
      }
    : null
