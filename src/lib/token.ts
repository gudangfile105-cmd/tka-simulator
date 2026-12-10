import { randomBytes } from "node:crypto";

/** Token ujian acak, mis. "A1B2C3D4". */
export function makeToken(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}
