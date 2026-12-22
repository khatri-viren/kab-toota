export type Qa = { q: string; a: string };

/** Native <details> accordion: keyboard and screen-reader support come for free. */
export function Faq({ items }: { items: Qa[] }) {
  return (
    <div className="faq">
      {items.map((it) => (
        <details key={it.q} className="faq-item">
          <summary>
            <span>{it.q}</span>
            <span className="faq-icon" aria-hidden="true" />
          </summary>
          <p>{it.a}</p>
        </details>
      ))}
    </div>
  );
}
