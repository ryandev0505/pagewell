import { useEffect } from 'react'
import { create } from 'zustand'
import type { UpdateStatus } from '@shared/types'

const useUpdateStore = create<{ status: UpdateStatus | null }>(() => ({ status: null }))

let subscribed = false

/** What the main process last found out about new versions (null until it answers). */
export function useUpdateStatus(): UpdateStatus | null {
  useEffect(() => {
    if (subscribed) return
    subscribed = true
    window.folio.onUpdateStatus((status) => useUpdateStore.setState({ status }))
    void window.folio.getUpdateStatus().then((status) => {
      // an event that arrived first is newer
      if (!useUpdateStore.getState().status) useUpdateStore.setState({ status })
    })
  }, [])
  return useUpdateStore((s) => s.status)
}

export async function checkForUpdatesNow(): Promise<void> {
  useUpdateStore.setState({ status: await window.folio.checkForUpdates() })
}
