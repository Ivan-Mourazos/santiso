import sharp from "sharp";

const LIMITE_PIXELES = 4096 * 4096;

/** Inundación de cuatro vecinos desde el perímetro. Los blancos encerrados quedan opacos. */
export function quitarFondoBlanco(
  rgb: Uint8Array,
  ancho: number,
  alto: number,
  tolerancia = 30,
): Uint8Array {
  const total = ancho * alto;
  const fondo = new Uint8Array(total);
  const cola = new Int32Array(total);
  let fin = 0;
  function visitar(p: number) {
    if (fondo[p]) return;
    const i = 3 * p;
    const dr = 255 - rgb[i]!;
    const dg = 255 - rgb[i + 1]!;
    const db = 255 - rgb[i + 2]!;
    if (dr * dr + dg * dg + db * db > tolerancia * tolerancia) return;
    fondo[p] = 1;
    cola[fin++] = p;
  }

  for (let x = 0; x < ancho; x++) {
    visitar(x);
    visitar(total - ancho + x);
  }
  for (let y = 1; y < alto - 1; y++) {
    visitar(y * ancho);
    visitar(y * ancho + ancho - 1);
  }
  if (fin < (2 * ancho + 2 * alto - 4) * 0.6) throw new Error("Fondo no limpio.");

  for (let i = 0; i < fin; i++) {
    const p = cola[i]!;
    const x = p % ancho;
    if (x > 0) visitar(p - 1);
    if (x < ancho - 1) visitar(p + 1);
    if (p >= ancho) visitar(p - ancho);
    if (p < total - ancho) visitar(p + ancho);
  }

  const rgba = new Uint8Array(total * 4);
  for (let p = 0; p < total; p++) {
    if (fondo[p]) continue;
    const i = p * 3;
    const j = p * 4;
    const x = p % ancho;
    const frontera =
      (x > 0 && fondo[p - 1]) ||
      (x < ancho - 1 && fondo[p + 1]) ||
      fondo[p - ancho] ||
      fondo[p + ancho];
    const rojo = rgb[i]!;
    const verde = rgb[i + 1]!;
    const azul = rgb[i + 2]!;
    // Invierte la mezcla con blanco solo en la franja contigua al fondo eliminado.
    const alfa = frontera ? 255 - Math.min(rojo, verde, azul) : 255;
    rgba[j + 3] = alfa;
    if (alfa === 0) continue;
    rgba[j] = Math.round(((rojo - (255 - alfa)) * 255) / alfa);
    rgba[j + 1] = Math.round(((verde - (255 - alfa)) * 255) / alfa);
    rgba[j + 2] = Math.round(((azul - (255 - alfa)) * 255) / alfa);
  }

  return rgba;
}

export async function prepararEscudoGenerado(bytes: Uint8Array): Promise<Buffer> {
  const imagen = sharp(bytes, { limitInputPixels: LIMITE_PIXELES });
  const { format, width, height } = await imagen.metadata();
  if ((format !== "png" && format !== "jpeg") || Math.min(width ?? 0, height ?? 0) < 1000) {
    throw new Error("Codex debe entregar un PNG o JPEG de al menos 1000 px por lado.");
  }
  const { data, info } = await imagen
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const limpia = quitarFondoBlanco(data, info.width, info.height);
  if (!limpia.some((valor, i) => i % 4 === 3 && valor > 15)) {
    throw new Error("La imagen generada no contiene un escudo.");
  }
  return sharp(limpia, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
}
