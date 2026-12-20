import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { createFollowIssue } from './follow-issue'

export type {
  FollowIssueDeps,
  FollowIssueReply,
  FollowIssueRequest,
  IssueFollowDetail,
  IssueFollowStep,
} from './follow-issue'
export { createFollowIssue }

export const followIssue = createFollowIssue({
  io: fs,
  now: () => new Date(),
  home: homedir(),
  env: process.env,
})
