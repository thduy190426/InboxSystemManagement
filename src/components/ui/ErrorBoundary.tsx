import { Component, type ErrorInfo, type ReactNode } from 'react'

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
      errorMessage: error?.message || 'Đã xảy ra lỗi không mong muốn.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.sectionName || 'App'}]`, error, info.componentStack)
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
        <div
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '240px',
            padding: '24px',
            textAlign: 'center',
            gap: '12px',
            color: 'var(--text, #e2e8f0)',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
            Đã xảy ra sự cố hiển thị
          </h2>
          <p style={{ margin: 0, maxWidth: '420px', opacity: 0.8, fontSize: '0.9rem' }}>
            {this.state.errorMessage}
          </p>
          <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                padding: '8px 16px',
                borderRadius: '10px',
                border: '1px solid var(--line, rgba(255,255,255,0.16))',
                background: 'var(--surface, #1a1d24)',
                color: 'inherit',
                cursor: 'pointer',
              }}
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 16px',
                borderRadius: '10px',
                border: 'none',
                background: 'var(--primary, #0f9f8e)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              Tải lại trang
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
