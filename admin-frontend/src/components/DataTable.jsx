// A table on desktop, one card per row on phones (index.css, .dd-table). Each
// cell takes its column's heading as a label, so pages keep writing plain tables.
import React, { useLayoutEffect, useRef } from "react";

export default function DataTable({ className = "", children, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const table = ref.current;
    const heads = [...(table.tHead?.rows[table.tHead.rows.length - 1]?.cells || [])].map((c) => c.textContent.trim());
    for (const body of table.tBodies) {
      for (const row of body.rows) {
        let col = 0;
        for (const cell of row.cells) {
          const label = cell.colSpan > 1 ? "" : heads[col] || "";
          if (cell.dataset.label !== label) cell.dataset.label = label;
          col += cell.colSpan;
        }
      }
    }
  });
  return (
    <table ref={ref} className={`dd-table ${className}`} {...rest}>
      {children}
    </table>
  );
}
