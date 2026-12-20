import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { createAnswerRequest } from './answer-request'

export type { AnswerAgents, AnswerReply } from './answer-request'
export type { AppendIo } from './append-response'
export { appendResponse } from './append-response'
export { createAnswerRequest }

export const answerRequest = createAnswerRequest({ io: fs, now: () => new Date(), home: homedir(), env: process.env })
