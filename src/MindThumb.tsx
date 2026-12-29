import { colorOf, curvePts, root, smoothD, type MindMap } from './mindmap'

/** A small picture of a mind map: its coloured branches around the middle, for a gallery card. */
export function MindThumb(props: { map: MindMap; icon?: string }) {
  const m = props.map
  const r = root(m)
  const xs = m.nodes.map((n) => n.x)
  const ys = m.nodes.map((n) => n.y)
  const pad = 50
  const x0 = Math.min(...xs) - pad
  const y0 = Math.min(...ys) - pad
  const w = Math.max(...xs) - x0 + pad
  const h = Math.max(...ys) - y0 + pad
  return (
    <svg className="map-thumb" viewBox={`${x0} ${y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {m.nodes
        .filter((n) => n.parent)
        .map((n) => {
          const p = m.nodes.find((x) => x.id === n.parent)!
          const main = p.id === r.id
          const dir = n.x >= p.x ? 1 : -1
          const a = main ? p : { x: p.x + dir * 40, y: p.y + 12 }
          const b = { x: n.x - dir * 40, y: n.y + 12 }
          return (
            <g key={n.id} className={`c${colorOf(m, n.id)}`}>
              <path d={smoothD(curvePts(a, b, 12))} strokeWidth={main ? 14 : 6} />
              <path d={`M${b.x},${b.y}L${n.x + dir * 40},${n.y + 12}`} strokeWidth={main ? 8 : 5} />
            </g>
          )
        })}
      <ellipse cx={r.x} cy={r.y} rx={70} ry={48} className="map-thumb-root" />
      {props.icon && (
        <text x={r.x} y={r.y + 16} textAnchor="middle" fontSize="48">
          {props.icon}
        </text>
      )}
    </svg>
  )
}
