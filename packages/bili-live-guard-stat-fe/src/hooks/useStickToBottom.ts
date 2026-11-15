import { useEffect, useRef, type RefObject } from 'react'

export function useStickToBottom(signature: string): {
  ref: RefObject<HTMLDivElement | null>
  onScroll: () => void
} {
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const onScroll = () => {
    const node = ref.current
    if (!node) return
    stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48
  }

  useEffect(() => {
    const node = ref.current
    if (node && stick.current) node.scrollTop = node.scrollHeight
  }, [signature])

  return { ref, onScroll }
}
