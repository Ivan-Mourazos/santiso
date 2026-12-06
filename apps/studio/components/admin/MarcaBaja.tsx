export function MarcaBaja({ marca }: { marca?: { texto: string; duda: boolean } }) {
  if (!marca) return null;
  return (
    <small
      style={{
        color: marca.duda ? "var(--aviso-texto)" : "var(--ui-danger)",
        background: "var(--relleno)",
        borderRadius: 8,
        padding: "2px 6px",
      }}
    >
      {marca.duda ? "△ Duda · " : "⊗ "}
      {marca.texto}
    </small>
  );
}
