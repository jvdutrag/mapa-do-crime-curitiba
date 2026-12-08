export type View = "mapa" | "ranking";

interface Props {
  view: View;
  onChange: (view: View) => void;
}

const VIEWS: { id: View; label: string }[] = [
  { id: "mapa", label: "Mapa" },
  { id: "ranking", label: "Por bairro" },
];

export function ViewSwitch({ view, onChange }: Props) {
  return (
    <nav className="view-switch" aria-label="Visualização">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          className="view-switch__btn"
          aria-current={view === v.id ? "page" : undefined}
          onClick={() => onChange(v.id)}
        >
          {v.label}
        </button>
      ))}
    </nav>
  );
}
