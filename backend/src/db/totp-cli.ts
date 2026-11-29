/** Mostra o código 2FA atual do admin de demonstração (só desenvolvimento): npm run totp */
import { hotp, stepOf } from '../lib/totp.js';
import { DEMO_ADMIN } from './demo-sprint3.js';

const secret = process.argv[2] ?? DEMO_ADMIN.totpSecret;
const step = stepOf(new Date());
const left = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`Código 2FA: ${hotp(secret, step)} (válido por mais ${left} s)`);
