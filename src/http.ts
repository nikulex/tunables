import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { InvalidValue, type Shape } from './schema.js'
import { renderPage, PAGE_HEADERS } from './page.js'
import { UnknownKey, Changed, type Tunables } from './tunables.js'

export interface HandlerOptions {
  /** Where the handler is mounted ("/tunables"; default: at the root). */
  basePath?: string
  /** false: only the API, the page is somewhere else (tuneboard). */
  page?: boolean
}

export type NodeHandler = (request: IncomingMessage, response: ServerResponse) => void

const MAX_BODY = 1 << 16

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  })
}

const failure = (status: number, error: string) => json(status, { error })

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Why a request is refused, or nothing. A write must not come from a page of another host. */
function guard(request: Request, token: string, write: boolean): Response | undefined {
  if (token) {
    const given = /^Bearer (.*)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    if (given === undefined || !timingSafeEqual(digest(given), digest(token))) return failure(401, 'missing or wrong token')
  }
  const origin = request.headers.get('origin')
  if (write && origin) {
    const host = request.headers.get('host') ?? new URL(request.url).host
    if (!URL.canParse(origin) || new URL(origin).host !== host) return failure(403, 'cross-origin write') // canParse: Node 20
  }
  return undefined
}

/** The body as text; undefined when it is longer than allowed, which is not read to the end. */
async function text(request: Request): Promise<string | undefined> {
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    length += chunk.length
    if (length > MAX_BODY) return undefined
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function handler<S extends Shape>(tunables: Tunables<S>, { basePath = '', page = true }: HandlerOptions = {}) {
  const base = basePath.replace(/\/+$/, '')

  async function change(request: Request, key: string): Promise<Response> {
    try {
      if (request.method === 'DELETE') {
        await tunables.reset(key)
      } else {
        if (!request.headers.get('content-type')?.startsWith('application/json')) {
          return failure(415, 'Content-Type must be application/json')
        }
        const body = await text(request)
        let value: unknown
        let rev: string | undefined
        try {
          const parsed: unknown = JSON.parse(body ?? '')
          if (typeof parsed !== 'object' || parsed === null || !('value' in parsed)) throw new SyntaxError('no value')
          value = parsed.value
          if ('rev' in parsed && typeof parsed.rev === 'string') rev = parsed.rev
        } catch (e) {
          if (!(e instanceof SyntaxError)) throw e
          return failure(400, 'body must be {"value": ...}')
        }
        await tunables.set(key, value, { rev })
      }
    } catch (e) {
      if (e instanceof Changed) return failure(409, e.message)
      if (e instanceof UnknownKey) return failure(404, e.message)
      if (e instanceof InvalidValue) return failure(400, e.message)
      tunables.warn(`change of ${key} failed`, e)
      return failure(500, 'could not save the change')
    }
    return json(200, tunables.info(key))
  }

  async function serve(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (base && url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return failure(404, 'not found')
    const path = url.pathname.slice(base.length)
    const reading = request.method === 'GET' || request.method === 'HEAD'

    if (page && reading && (path === '' || path === '/')) {
      // the page asks with relative addresses: its own has to end with a slash
      if (!url.pathname.endsWith('/')) return new Response(null, { status: 308, headers: { Location: `${url.pathname}/${url.search}` } })
      return new Response(await renderPage(tunables), { headers: PAGE_HEADERS })
    }
    const value = /^\/values\/([^/]+)$/.exec(path)
    if (value && (request.method === 'PUT' || request.method === 'DELETE')) {
      let key: string
      try {
        key = decodeURIComponent(value[1]!)
      } catch (e) {
        if (!(e instanceof URIError)) throw e
        return failure(404, 'unknown key')
      }
      return guard(request, tunables.token, true) ?? change(request, key)
    }
    if (reading && (path === '/meta' || path === '/schema')) {
      const refused = guard(request, tunables.token, false)
      if (refused) return refused
      if (path === '/meta') return json(200, tunables.meta())
      const tag = tunables.tag()
      if (request.headers.get('if-none-match') === tag) {
        return new Response(null, { status: 304, headers: { ETag: tag, 'Cache-Control': 'no-store' } })
      }
      return json(200, tunables.schema(), { ETag: tag })
    }
    return failure(404, 'not found')
  }

  return async (request: Request): Promise<Response> => {
    try {
      return await serve(request)
    } catch (e) {
      tunables.warn(`${request.method} ${request.url} failed`, e)
      return failure(500, 'internal error')
    }
  }
}

export function nodeHandler(handle: (request: Request) => Promise<Response>): NodeHandler {
  async function answer(incoming: IncomingMessage, outgoing: ServerResponse) {
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (value !== undefined && !name.startsWith(':')) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
    }
    const method = incoming.method ?? 'GET'
    const init: RequestInit & { duplex?: 'half' } = { method, headers }
    if (method !== 'GET' && method !== 'HEAD') {
      init.body = incoming as unknown as ReadableStream
      init.duplex = 'half'
    }
    // the host of the request is only used from its header: the address here just has to parse
    // Express cuts the path it is mounted at off url, the whole one is in originalUrl
    const path = (incoming as IncomingMessage & { originalUrl?: string }).originalUrl ?? incoming.url ?? '/'
    const response = await handle(new Request(`http://localhost${path}`, init))
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(Buffer.from(await response.arrayBuffer()))
  }
  return (incoming, outgoing) => {
    answer(incoming, outgoing).catch(e => {
      console.warn('tunables: cannot answer', e)
      if (!outgoing.headersSent) outgoing.writeHead(400)
      outgoing.end()
    })
  }
}
