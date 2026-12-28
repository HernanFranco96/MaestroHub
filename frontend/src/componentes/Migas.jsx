import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

// Dónde estoy: enlaces hacia arriba y, al final, la página actual. enlaces: [{ to, texto }]
export default function Migas({ enlaces, actual }) {
  return (
    <nav aria-label="Migas" className="flex flex-wrap items-center gap-1 text-sm text-secundario">
      {enlaces.map((e) => (
        <Fragment key={e.to}>
          <Link to={e.to} className="break-all underline underline-offset-2">{e.texto}</Link>
          <ChevronRight aria-hidden="true" size={14} />
        </Fragment>
      ))}
      <span aria-current="page" className="numero">{actual}</span>
    </nav>
  );
}
