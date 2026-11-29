import { closeSync, fstatSync, lstatSync, openSync, readSync, writeSync } from 'node:fs'
import { createRunRegistry } from './run-registry'

export const { markStart, markEnd, overlapOf } = createRunRegistry({
  openSync,
  readSync,
  writeSync,
  closeSync,
  fstatSync,
  lstatSync,
})
