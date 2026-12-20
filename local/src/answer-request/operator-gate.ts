export type LocalOperatorGate = () => boolean | Promise<boolean>

export const createLocalOperatorGate =
  (authenticated: boolean): LocalOperatorGate =>
  () =>
    authenticated
