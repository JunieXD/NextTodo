/** A QR code from its rows of modules, `1` dark, with the quiet zone around it; dark on white whatever
 * the theme, as scanners read it best, and larger the more it says. `label` names it for screen readers. */
export function QrCode({ rows, label }: { rows: string[]; label: string }) {
  const size = rows.length + 8;
  const d = rows.flatMap((row, y) => [...row].flatMap((m, x) => (m === "1" ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("");
  return (
    <svg className="qr" style={{ width: Math.max(200, size * 3.5) }} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
