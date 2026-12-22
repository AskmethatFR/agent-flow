import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { hostOffsetMinutesAt } from '../snapshot/get-snapshot'
import { createGetActiveIssues } from './get-active-issues'

export type {
  ActiveIssueDescriptor,
  ActiveIssueEntry,
  ActiveIssueListOptions,
  ActiveIssueSource,
  ActiveIssuesReply,
  GetActiveIssuesDeps,
} from './get-active-issues'
export { createGetActiveIssues }

export const getActiveIssues = createGetActiveIssues({
  io: fs,
  now: () => new Date(),
  home: homedir(),
  env: process.env,
  offsetMinutesAt: hostOffsetMinutesAt,
})
