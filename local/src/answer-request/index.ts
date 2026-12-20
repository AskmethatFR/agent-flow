import * as fs from 'node:fs'
import { createAnswerRequest } from './answer-request'
import { createLocalOperatorGate } from './operator-gate'

export type { AnswerReply, AnswerRequest, AnswerRequestDeps } from './answer-request'
export type { LocalOperatorGate } from './operator-gate'
export { createAnswerRequest, createLocalOperatorGate }

export const answerRequest = createAnswerRequest({ io: fs, now: () => new Date() })
