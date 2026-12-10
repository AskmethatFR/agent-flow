import { isRequestIdTaken } from '../contracts/requests'
import { DRIFT_ID_PREFIX } from '../drift/drift'

export type Wake = {
  readonly text: string
  readonly options: { readonly activeTurnBehavior: 'steer'; readonly messageId: string }
}

// What wakeOf reads of the host's agent; the host value is untrusted, so each field is judged here.
export type WakeRecipient = {
  readonly id?: unknown
  readonly pendingPermissions?: unknown
  readonly attentionReason?: unknown
  readonly archivedAt?: unknown
  readonly status?: unknown
}

// A send would deny a permission the human has not answered (docs/technical/paseo/messaging.md, "Consequences"),
// and an archived or closed agent is not one to wake. Judged on the host's own fresh reading of the agent.
// Fails closed: only an empty list of pending permissions is no wait; a missing, null or non-list value is.
const cannotBeWoken = ({ pendingPermissions, attentionReason, archivedAt, status }: WakeRecipient): boolean =>
  !(Array.isArray(pendingPermissions) && pendingPermissions.length === 0) ||
  attentionReason === 'permission' ||
  archivedAt != null ||
  status === 'closed'

// The host keys a receipt file by (agent id, message id); an id of dots only (`.`, `..`) could name a folder.
const isDotsOnly = (id: string): boolean => /^\.+$/.test(id)

// A fixed, content-free wake: the id is inserted only when it is on a schema-valid request line, and the
// answer never travels in it (docs/technical/paseo/messaging.md, "How a blocked agent waits").
// A drift: id is a computed drift item's (Q4): answering its Detected row wakes no agent.
export const wakeOf = (requestsText: string, id: string, agent: WakeRecipient): Wake | null =>
  !isDotsOnly(id) && !id.startsWith(DRIFT_ID_PREFIX) && isRequestIdTaken(requestsText, id) && !cannotBeWoken(agent)
    ? {
        text: `agent-flow: a response to request ${id} is available; read it from responses.jsonl`,
        options: { activeTurnBehavior: 'steer', messageId: id },
      }
    : null
