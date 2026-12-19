export type IssueAttention = 'progressing' | 'waiting_on_you' | 'looping' | 'unknown'

const ATTENTION_LABELS: Record<IssueAttention, string> = {
  progressing: 'Progressing',
  waiting_on_you: 'Waiting on you',
  looping: 'Looping',
  unknown: 'Unknown',
}

export const attentionLabelOf = (attention: IssueAttention): string => ATTENTION_LABELS[attention]
