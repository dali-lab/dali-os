import { useCallback, useEffect } from 'react'
import { useToast } from '~/components/ui/toast'
import { buildPageLink, COPY_PAGE_LINK_EVENT, writePageLink } from '~/drive/lib/page-link'

/** Copies the open page's address, for the ⋯ menu, ⌘K and ⌘⇧C in both shells. */
export function useCopyPageLink() {
  const toast = useToast()
  const copy = useCallback(
    async (opts: { native?: boolean; url?: string } = {}) => {
      const url = opts.url ?? buildPageLink(window.location, window.location.origin)
      if (await writePageLink(url, opts)) toast.success('Link copied')
      else toast.error(<span>Couldn&apos;t copy. {url}</span>)
    },
    [toast],
  )
  useEffect(() => {
    const onCopy = (e: Event) => {
      const detail = (e as CustomEvent<{ native?: boolean; url?: string } | undefined>).detail
      void copy({ native: detail?.native === true, url: detail?.url })
    }
    window.addEventListener(COPY_PAGE_LINK_EVENT, onCopy)
    return () => window.removeEventListener(COPY_PAGE_LINK_EVENT, onCopy)
  }, [copy])
  return copy
}
