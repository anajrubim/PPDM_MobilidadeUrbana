import type { TripPlan } from './active-trip';

/** Plano escolhido no planejador ou numa rota personalizada, entregue à tela Viagem ativa (F-02). */
export interface ActiveTripRequest {
  plan: TripPlan;
  /** Pernas de ônibus para registrar a viagem (POST /me/trips/planned) */
  busLegs: { lineId: number; originStopId: number; destStopId: number }[];
  walkMin: number;
  title: string;
}

let current: ActiveTripRequest | null = null;

export const activeTripStore = {
  set: (r: ActiveTripRequest) => {
    current = r;
  },
  get: () => current,
  clear: () => {
    current = null;
  },
};
