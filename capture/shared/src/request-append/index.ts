import { closeSync, fstatSync, lstatSync, openSync, readSync, writeSync } from 'node:fs'
import { createRequestAppender } from './request-append'

export const appendRequest = createRequestAppender({
  openSync,
  readSync,
  writeSync,
  closeSync,
  fstatSync,
  lstatSync,
})
