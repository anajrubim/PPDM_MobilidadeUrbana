import { router } from 'expo-router';
import type { LoginResult, Session } from './types';

/**
 * US55 — passo intermediário do login. O token do 2FA fica só em memória (nunca na URL nem no aparelho).
 */
let pending: { kind: 'verify' | 'setup'; token: string; next: string } | null = null;

export const mfaFlow = {
  get: () => pending,
  clear: () => {
    pending = null;
  },
};

export const isSession = (r: LoginResult): r is Session => 'token' in r;

/** Trata a resposta do login: entra direto, pede o código ou leva o admin para ativar o 2FA. */
export async function continueLogin(
  r: LoginResult,
  signIn: (token: string, user: Session['user']) => Promise<void>,
  next = '/home',
): Promise<void> {
  if (isSession(r)) {
    await signIn(r.token, r.user);
    router.replace(next as never);
    return;
  }
  if ('mfaRequired' in r) {
    pending = { kind: 'verify', token: r.mfaToken, next };
    router.push('/login-mfa');
    return;
  }
  pending = { kind: 'setup', token: r.mfaToken, next };
  router.push('/security?setup=1');
}
