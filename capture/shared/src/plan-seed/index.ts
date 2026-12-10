import { randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, linkSync, openSync, readSync, unlinkSync, writeSync } from 'node:fs'
import { createIssueBinder, createPlanSeeder } from './plan-seed'

export { isTakenSlotRefusal } from './plan-seed'

const io = { openSync, readSync, writeSync, fsyncSync, closeSync, linkSync, unlinkSync, temporaryName: randomUUID }

export const seedPlan = createPlanSeeder(io)

export const { checkBinding, bindIssue } = createIssueBinder(io)
