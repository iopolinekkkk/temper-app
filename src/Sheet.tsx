import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    const viewport = window.visualViewport
    function resize() {
      if (viewport) {
        el.style.maxHeight = `calc(${Math.max(150, viewport.height - 48)}px - var(--top-inset) - var(--tg-content-safe-area-inset-top,0px))`
        el.style.bottom = Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + 'px'
      }
    }
    resize()
    viewport?.addEventListener('resize', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      el.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="row">
          <h2>{title}</h2>
          <button className="square" aria-label="Закрыть" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
