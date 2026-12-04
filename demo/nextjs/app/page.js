import { settings } from '../lib/settings.js'

export const dynamic = 'force-dynamic' // read at every request

export default function Page() {
  const { greeting, dark } = settings.get()
  return (
    <main style={dark ? { background: '#111', color: '#eee', padding: 24 } : { padding: 24 }}>
      <h1>{greeting}</h1>
      <a href="/tunables/" style={{ color: 'inherit' }}>Settings</a>
    </main>
  )
}
