import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

type CaretCoords = {
  x: number
  y: number
  height: number
  visible: boolean
}

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'overflowWrap',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'tabSize',
  'textIndent',
  'textTransform',
  'wordSpacing',
] as const

const TYPING_IDLE_MS = 520

/**
 * Tracks the active caret coordinates inside a <textarea> using an off-screen mirror div
 * so we can render a smooth-gliding, modern blinking caret overlay.
 * Automatically falls back to the native caret during IME composition (e.g. Vietnamese Telex/VNI),
 * active text selection ranges, disabled state, or prefers-reduced-motion.
 */
export function useSmoothCaret(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  value: string,
  disabled: boolean,
) {
  const [coords, setCoords] = useState<CaretCoords>({
    x: 0,
    y: 0,
    height: 20,
    visible: false,
  })
  const [isFocused, setIsFocused] = useState(false)
  const [isTyping, setIsTyping] = useState(false)
  const [isComposing, setIsComposing] = useState(false)
  const [hasSelection, setHasSelection] = useState(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)
  const [hasPlacedOnce, setHasPlacedOnce] = useState(false)

  const mirrorRef = useRef<HTMLDivElement | null>(null)
  const typingTimerRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastValueRef = useRef(value)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setPrefersReducedMotion(mq.matches)
    const handleChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches)
    mq.addEventListener?.('change', handleChange)
    return () => mq.removeEventListener?.('change', handleChange)
  }, [])

  const measureCaret = useCallback(() => {
    const el = textareaRef.current
    if (!el || disabled || prefersReducedMotion) {
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }

    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? 0
    const selecting = start !== end
    setHasSelection(selecting)

    if (selecting || isComposing || document.activeElement !== el) {
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }

    let mirror = mirrorRef.current
    if (!mirror) {
      mirror = document.createElement('div')
      mirror.setAttribute('aria-hidden', 'true')
      Object.assign(mirror.style, {
        position: 'fixed',
        top: '-9999px',
        left: '-9999px',
        visibility: 'hidden',
        pointerEvents: 'none',
        whiteSpace: 'pre-wrap',
        wordWrap: 'break-word',
        overflow: 'hidden',
      })
      document.body.appendChild(mirror)
      mirrorRef.current = mirror
    }

    const computed = window.getComputedStyle(el)
    for (const prop of MIRROR_STYLE_PROPS) {
      mirror.style[prop] = computed[prop]
    }
    mirror.style.width = `${el.clientWidth}px`

    const textBefore = el.value.slice(0, start)
    mirror.textContent = textBefore

    const marker = document.createElement('span')
    marker.textContent = '\u200b'
    mirror.appendChild(marker)

    const parsedLineHeight = parseFloat(computed.lineHeight)
    const parsedFontSize = parseFloat(computed.fontSize) || 14
    const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : parsedFontSize * 1.45
    const caretHeight = Math.max(15, Math.min(22, Math.round(parsedFontSize * 1.32)))
    const verticalOffset = (lineHeight - caretHeight) / 2

    const x = Math.max(0, Math.min(el.clientWidth - 2, marker.offsetLeft - el.scrollLeft))
    const rawY = marker.offsetTop - el.scrollTop + verticalOffset
    const visible = rawY + caretHeight > 0 && rawY < el.clientHeight

    setCoords({
      x: Math.round(x * 10) / 10,
      y: Math.round(rawY * 10) / 10,
      height: caretHeight,
      visible,
    })
    setHasPlacedOnce(true)
  }, [disabled, isComposing, prefersReducedMotion, textareaRef])

  const scheduleMeasure = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null
      measureCaret()
    })
  }, [measureCaret])

  const markTyping = useCallback(() => {
    setIsTyping(true)
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current)
    }
    typingTimerRef.current = window.setTimeout(() => {
      setIsTyping(false)
      typingTimerRef.current = null
    }, TYPING_IDLE_MS)
  }, [])

  useLayoutEffect(() => {
    if (value !== lastValueRef.current) {
      lastValueRef.current = value
      if (isFocused && !disabled) {
        markTyping()
      }
    }
    measureCaret()
  }, [disabled, isFocused, markTyping, measureCaret, value])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return

    const onFocus = () => {
      setIsFocused(true)
      setHasPlacedOnce(false)
      scheduleMeasure()
    }
    const onBlur = () => {
      setIsFocused(false)
      setIsTyping(false)
      setHasPlacedOnce(false)
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev))
    }
    const onCompositionStart = () => {
      setIsComposing(true)
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev))
    }
    const onCompositionEnd = () => {
      setIsComposing(false)
      markTyping()
      scheduleMeasure()
    }
    const onInteraction = () => scheduleMeasure()

    el.addEventListener('focus', onFocus)
    el.addEventListener('blur', onBlur)
    el.addEventListener('click', onInteraction)
    el.addEventListener('keyup', onInteraction)
    el.addEventListener('keydown', onInteraction)
    el.addEventListener('select', onInteraction)
    el.addEventListener('scroll', onInteraction)
    el.addEventListener('compositionstart', onCompositionStart)
    el.addEventListener('compositionend', onCompositionEnd)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleMeasure)
      ro.observe(el)
    }

    return () => {
      el.removeEventListener('focus', onFocus)
      el.removeEventListener('blur', onBlur)
      el.removeEventListener('click', onInteraction)
      el.removeEventListener('keyup', onInteraction)
      el.removeEventListener('keydown', onInteraction)
      el.removeEventListener('select', onInteraction)
      el.removeEventListener('scroll', onInteraction)
      el.removeEventListener('compositionstart', onCompositionStart)
      el.removeEventListener('compositionend', onCompositionEnd)
      ro?.disconnect()
    }
  }, [markTyping, scheduleMeasure, textareaRef])

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current)
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
      }
      if (mirrorRef.current) {
        mirrorRef.current.remove()
        mirrorRef.current = null
      }
    }
  }, [])

  const useCustomCaret = Boolean(
    isFocused &&
      !disabled &&
      !isComposing &&
      !hasSelection &&
      !prefersReducedMotion &&
      coords.visible,
  )

  return {
    caretCoords: coords,
    isFocused,
    isTyping,
    useCustomCaret,
    hasPlacedOnce,
    scheduleMeasure,
  }
}
