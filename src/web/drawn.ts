// What a component draws, its own components drawn too: no DOM needed for stateless views in tests.
export type Drawn = { type: string; props: Record<string, unknown>; children: (Drawn | string)[] }
type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } } | string | number | null

export function draw(node: unknown): (Drawn | string)[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (Array.isArray(node)) return node.flatMap(draw)
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  const { type, props } = node as Exclude<Node, string | number | null>
  if (typeof type === 'function') return draw(type(props))
  return [{ type: String(type), props, children: draw(props.children) }]
}
export const textOf = (nodes: (Drawn | string)[]): string =>
  nodes.map((node) => (typeof node === 'string' ? node : textOf(node.children))).join('')
export const findAll = (nodes: (Drawn | string)[], match: (node: Drawn) => boolean): Drawn[] =>
  nodes.flatMap((node) =>
    typeof node === 'string' ? [] : [...(match(node) ? [node] : []), ...findAll(node.children, match)]
  )
export const withClass = (name: string) => (node: Drawn) =>
  String(node.props.class ?? '')
    .split(' ')
    .includes(name)
