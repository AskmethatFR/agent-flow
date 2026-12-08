import requestsSchema from '../../schemas/requests.schema.json' with { type: 'json' }
import type { ValidationResult } from './contract-error'
import { readJsonl, validateJsonl } from './jsonl'
import type { JsonlContract } from './jsonl'

export const requestsContract: JsonlContract = {
  file: 'requests.jsonl',
  schema: requestsSchema,
  minimumRecordLength: 86,
  uniqueKey: 'id',
}

export const validateRequests = (text: string): ValidationResult => validateJsonl(requestsContract, text)

// The request writer files blocking requests only: the frozen schema also allows false.
export const isBlockingRequest = (request: { blocking: unknown }): boolean => request.blocking === true

// Only schema-valid lines hold an id (docs/technical/decisions/request-scope-contracts.md).
export const isRequestIdTaken = (existing: string, id: string): boolean =>
  readJsonl(requestsContract, existing).records.some(({ record }) => (record as { id: unknown }).id === id)
