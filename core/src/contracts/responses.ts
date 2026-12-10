import responsesSchema from '../../schemas/responses.schema.json' with { type: 'json' }
import { MAX_TEXT_LENGTH } from './contract-error'
import type { ValidationResult } from './contract-error'
import { readJsonl, validateJsonl } from './jsonl'
import type { JsonlContract, LocatedRecord } from './jsonl'

export const responsesContract: JsonlContract = {
  file: 'responses.jsonl',
  schema: responsesSchema,
  minimumRecordLength: 32,
}

export const validateResponses = (text: string): ValidationResult => validateJsonl(responsesContract, text)

// The ids of the schema-valid answer lines read with responsesContract.
export const responseIdsOf = (records: readonly LocatedRecord[]): ReadonlySet<string> =>
  new Set(records.map(({ record }) => (record as { id: string }).id))

// A request is answered once a schema-valid line holds its id; a bad line answers nothing, as in the queue.
// Fails closed: a text over the cap is not parsed (no records), so it must not read as "id free".
export const isResponseIdTaken = (existing: string, id: string): boolean =>
  existing.length > MAX_TEXT_LENGTH || responseIdsOf(readJsonl(responsesContract, existing).records).has(id)
