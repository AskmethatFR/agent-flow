import { toDisplayText } from './display-text'
import type { SnapshotReply } from './use-snapshot-polling'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type SnapshotError = Snapshot['errors'][number]

const snapshotErrorLine = ({ file, location, field, message }: SnapshotError): string =>
  toDisplayText(
    [file, location === null ? null : String(location), field, message].filter((part) => part !== null).join(' · '),
  )

export const snapshotErrorLines = (errors: Snapshot['errors']): { key: string; line: string }[] => {
  const seen = new Map<string, number>()
  return errors.map((error) => {
    const line = snapshotErrorLine(error)
    const occurrence = (seen.get(line) ?? 0) + 1
    seen.set(line, occurrence)
    return { key: `${line}#${occurrence}`, line }
  })
}
