import { Component, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
  /** What to show in place of the children that threw. */
  fallback: (error: Error) => ReactNode
  /** When this changes (the path, say) the children are tried again. */
  resetKey?: string
}

interface ErrorBoundaryState {
  error: Error | null
  /** The key the children were last tried with. */
  resetKey: string | undefined
}

/** Whatever was thrown, as an Error (code may throw anything). */
function asError(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new Error(String(thrown))
}

/** Catches what its children throw while rendering, so one broken screen does not blank the whole
 * app. React only offers this to class components. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(thrown: unknown): Partial<ErrorBoundaryState> {
    return { error: asError(thrown) }
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): ErrorBoundaryState | null {
    if (props.resetKey === state.resetKey) return null
    return { error: null, resetKey: props.resetKey }
  }

  render() {
    const { error } = this.state
    return error === null ? this.props.children : this.props.fallback(error)
  }
}
