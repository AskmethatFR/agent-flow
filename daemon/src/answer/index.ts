import * as fs from 'node:fs'
import { createAnswerRequest } from './answer-request'

export type { AnswerAgents, AnswerReply } from './answer-request'
export { createAnswerRequest }

export const answerRequest = createAnswerRequest({ io: fs, now: () => new Date() })
