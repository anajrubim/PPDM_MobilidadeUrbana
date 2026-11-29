/** US49 — valores de recarga simulada (R$ 10 a R$ 200, mesmos limites da API). */
export const RECHARGE_OPTIONS = [1000, 2000, 5000, 10000, 20000];

/** Só os dígitos do número lido ou digitado (máx. 20). */
export function cardDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 20);
}

export const isValidCardNumber = (d: string) => /^\d{8,20}$/.test(d);
