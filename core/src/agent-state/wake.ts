import { isRequestIdTaken } from '../contracts/requests'

export type Wake = {
  readonly text: string
  readonly options: { readonly activeTurnBehavior: 'steer'; readonly messageId: string }
}

// What wakeOf reads of the host's agent; the host value is untrusted, so each field is judged here.
export type WakeRecipient = { readonly pendingPermissions?: unknown; readonly attentionReason?: unknown }

// A send would deny a permission the human has not answered (docs/technical/paseo/messaging.md, "Consequences").
// Fails closed: pendingPermissions that is neither null, absent nor a list counts as waiting.
const isWaitingOnPermission = ({ pendingPermissions, attentionReason }: WakeRecipient): boolean =>
  attentionReason === 'permission' ||
  (pendingPermissions != null && !(Array.isArray(pendingPermissions) && pendingPermissions.length === 0))

// The host keys a receipt file by (agent id, message id); an id of dots only (`.`, `..`) could name a folder.
const isDotsOnly = (id: string): boolean => /^\.+$/.test(id)

// A fixed, content-free wake: the id is inserted only when it is on a schema-valid request line, and the
// answer never travels in it (docs/technical/paseo/messaging.md, "How a blocked agent waits").
export const wakeOf = (requestsText: string, id: string, agent: WakeRecipient): Wake | null =>
  !isDotsOnly(id) && isRequestIdTaken(requestsText, id) && !isWaitingOnPermission(agent)
    ? {
        text: `agent-flow: a response to request ${id} is available; read it from responses.jsonl`,
        options: { activeTurnBehavior: 'steer', messageId: id },
      }
    : null
