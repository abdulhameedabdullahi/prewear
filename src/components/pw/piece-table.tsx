import type { PieceMatrix } from "@/lib/sizes";

/** Pieces to cut, by size (rows) and colour (columns), with totals. Used on MAKE and the production sheet. */
export function PieceTable({ matrix, caption = "Pieces to cut, by size and colour" }: { matrix: PieceMatrix; caption?: string }) {
  if (!matrix.total) return <p className="body-sm text-muted">No paid pieces yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="body-sm w-full text-left tabular-nums">
        <caption className="caption mb-1 text-left text-muted">{caption}</caption>
        <thead className="text-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">
              Size
            </th>
            {matrix.colours.map((c) => (
              <th key={c} scope="col" className="py-1 pr-3 font-medium">
                {c}
              </th>
            ))}
            <th scope="col" className="py-1 font-semibold">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {matrix.sizes.map((s) => (
            <tr key={s} className="border-t border-line">
              <th scope="row" className="py-1.5 pr-3 font-semibold">
                {s}
              </th>
              {matrix.colours.map((c) => (
                <td key={c} className="py-1.5 pr-3">
                  {matrix.cells[s]?.[c] ?? "–"}
                </td>
              ))}
              <td className="py-1.5 font-semibold">{matrix.sizeTotals[s]}</td>
            </tr>
          ))}
          <tr className="border-t border-line-strong font-semibold">
            <th scope="row" className="py-1.5 pr-3">
              Total
            </th>
            {matrix.colours.map((c) => (
              <td key={c} className="py-1.5 pr-3">
                {matrix.colourTotals[c]}
              </td>
            ))}
            <td className="py-1.5">{matrix.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
