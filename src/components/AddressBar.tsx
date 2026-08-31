import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Lock, Search } from 'lucide-react'
import { selectActiveTab, selectView, useStore } from '../store/useStore'

/**
 * Editable address bar. It mirrors the live URL except while the user is typing —
 * a navigation mid-edit must not yank the text out from under them.
 */
export function AddressBar() {
  const { t } = useTranslation()
  const tab = useStore(selectActiveTab)
  const view = useStore(selectView)
  const openSite = useStore((s) => s.openSite)
  const [value, setValue] = useState('')
  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const url = tab?.url ?? ''

  // On the homepage the field is a blank entry point, not a mirror of the last
  // page that happened to be loaded.
  useEffect(() => {
    if (!editing) setValue(view === 'home' ? '' : url)
  }, [url, editing, view])

  const secure = view === 'browser' && url.startsWith('https://')

  return (
    <form
      style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}
      onSubmit={(e) => {
        e.preventDefault()
        if (!value.trim()) return
        // Typing a URL leaves the homepage, so this goes through the store rather
        // than straight to the browser IPC.
        void openSite(value)
        inputRef.current?.blur()
      }}
    >
      <span
        style={{
          position: 'absolute',
          insetInlineStart: 10,
          display: 'flex',
          color: 'rgb(var(--ink-faint))',
          pointerEvents: 'none',
        }}
      >
        {view === 'browser' && tab?.isLoading ? (
          <Loader2 size={13} className="gspin" />
        ) : secure ? (
          <Lock size={13} />
        ) : (
          <Search size={13} />
        )}
      </span>
      <input
        ref={inputRef}
        className="gfield"
        style={{ paddingInlineStart: 30, textAlign: 'start' }}
        value={value}
        spellCheck={false}
        placeholder={t('toolbar.searchOrEnterUrl')}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => {
          setEditing(true)
          e.target.select()
        }}
        onBlur={() => {
          setEditing(false)
          setValue(view === 'home' ? '' : url)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setEditing(false)
            setValue(view === 'home' ? '' : url)
            inputRef.current?.blur()
          }
        }}
      />
    </form>
  )
}
