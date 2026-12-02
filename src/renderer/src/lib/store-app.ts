import { useEffect, useState } from 'react'

let storeApp: Promise<boolean> | null = null

/** Whether this is the Microsoft Store version (asked once per window). */
export function useStoreApp(): boolean {
  const [value, setValue] = useState(false)
  useEffect(() => {
    let live = true
    storeApp ??= window.folio.isStoreApp()
    void storeApp.then((v) => live && setValue(v))
    return () => {
      live = false
    }
  }, [])
  return value
}
