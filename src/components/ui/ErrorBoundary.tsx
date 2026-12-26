import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ServerErrorPage } from '../../pages/errors/ServerErrorPage'
import { captureClientException } from '../../services/core/telemetry'
import i18n from '../../i18n'

type ErrorBoundaryProps = {
  children: ReactNode
  fallback?: ReactNode
  sectionName?: string
}

type ErrorBoundaryState = {
  hasError: boolean
  errorMessage: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || i18n.t('app.unexpectedError', { defaultValue: 'Đã xảy ra lỗi không mong muốn.' }),
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.sectionName || 'App'}]`, error, info.componentStack)
    captureClientException(error, {
      section: this.props.sectionName || 'App',
      componentStack: info.componentStack || undefined,
    })
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' })
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <ServerErrorPage
          errorMessage={this.state.errorMessage}
          onNavigateHelp={() => {
            window.history.pushState(null, '', '/help')
            window.dispatchEvent(new PopStateEvent('popstate'))
            this.handleRetry()
          }}
          onReload={() => window.location.reload()}
          onRetry={this.handleRetry}
        />
      )
    }

    return this.props.children
  }
}
