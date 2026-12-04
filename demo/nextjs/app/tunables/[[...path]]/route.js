import { settings } from '../../../lib/settings.js'

const handle = settings.handler({ basePath: '/tunables' })

export { handle as GET, handle as PUT, handle as DELETE }
