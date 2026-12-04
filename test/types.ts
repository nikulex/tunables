// Compiled only: what the values are typed as.
import { createTunables, t } from '../src/index.js'

const s = await createTunables({
  schema: { n: t.int(), g: t.group({ color: t.enum(['blue', 'red']), tags: t.set(t.string()) }) },
})
const n: number = s.get().n
const color: 'blue' | 'red' = s.get().g.color
const tags: readonly string[] = s.get().g.tags
// @ts-expect-error not a key of the schema
s.get().missing
// @ts-expect-error not one of the values
const wrong: 'green' = s.get().g.color
// @ts-expect-error the values cannot be written to
s.get().n = 1
// @ts-expect-error a default has to be one of the values
t.enum(['a', 'b'], { default: 'c' })
export { n, color, tags, wrong }
