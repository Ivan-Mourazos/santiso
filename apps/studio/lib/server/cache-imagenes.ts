/** Caché por proceso. Los PNG pueden pesar varios MB: se limita el total de bytes. */
export class CacheImagenes {
  private entradas = new Map<string, { bytes: Buffer; vence: number }>();
  private ocupados = 0;
  constructor(
    private limite: number,
    private duracion = Infinity,
  ) {}

  leer(clave: string) {
    const entrada = this.entradas.get(clave);
    if (!entrada) return;
    this.entradas.delete(clave);
    if (entrada.vence <= Date.now()) {
      this.ocupados -= entrada.bytes.length;
      return;
    }
    this.entradas.set(clave, entrada);
    return entrada.bytes;
  }

  guardar(clave: string, bytes: Buffer) {
    if (bytes.length > this.limite) return;
    const anterior = this.entradas.get(clave);
    if (anterior) {
      this.ocupados -= anterior.bytes.length;
      this.entradas.delete(clave);
    }
    this.entradas.set(clave, { bytes, vence: Date.now() + this.duracion });
    this.ocupados += bytes.length;
    for (const [id, entrada] of this.entradas) {
      if (this.ocupados <= this.limite) break;
      this.entradas.delete(id);
      this.ocupados -= entrada.bytes.length;
    }
  }
}
