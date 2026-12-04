// Whoever reaches this route changes the settings: in a real app check who asks, or keep it off the public address.
import { settings } from '../../../lib/settings.js'

const handle = settings.handler({ basePath: '/tunables' })

export { handle as GET, handle as PUT, handle as DELETE }
