import * as fs from 'node:fs'
import { createAnswerRequest } from './answer-request'

export type { AnswerRequest, AnswerRequestDeps } from './answer-request'
export type { AnswerReply } from '@agent-flow/daemon/answer'
export { createAnswerRequest }

export const answerRequest = createAnswerRequest({ io: fs, now: () => new Date() })
