import type { ServiceType } from './types';

/** Tipos das respostas do painel administrativo (/admin/*). */
export interface AdminOverview {
  active7: number;
  active30: number;
  activeLines: number;
  openReports: number;
  averageRating: number | null;
  pendingPhotos: number;
  openSuggestions: number;
  upcomingMaintenance: number;
}

export interface AdminLine {
  id: number;
  code: string;
  name: string;
  origin: string;
  destination: string;
  serviceType: ServiceType;
  status: 'active' | 'inactive';
  color: string;
  headwayMin: number;
  firstDeparture: string;
  lastDeparture: string;
  archivedAt: string | null;
  updatedAt: string;
  stopsCount: number;
}
export interface AdminLineStop {
  stopId: number;
  offsetMin: number;
  code: string;
  name: string;
  lat: number;
  lng: number;
}
export interface AdminLineDetail extends AdminLine {
  shape: [number, number][];
  stops: AdminLineStop[];
}
export interface LineImpact {
  favorites: number;
  trips: number;
  ratings: number;
  reports: number;
  proximity: number;
  alerts: number;
  total: number;
  action: 'delete' | 'archive';
}

export interface AdminStop {
  id: number;
  code: string;
  name: string;
  lat: number;
  lng: number;
  zoneId: number | null;
  linesCount: number;
}

export interface Maintenance {
  id: number;
  line: { id: number; code: string; name: string; color: string };
  title: string;
  message: string;
  startsAt: string;
  endsAt: string;
  state: 'upcoming' | 'active' | 'ended';
  author: string | null;
  createdAt: string;
}

export interface Announcement {
  id: number;
  title: string;
  message: string;
  audience: 'all' | 'line_favorites';
  line: { id: number; code: string; name: string } | null;
  recipients: number;
  author: string | null;
  createdAt: string;
}

export interface AdminFareZone {
  id: number;
  code: string;
  name: string;
  fareCents: number;
  stopsCount: number;
}

export type DayValue = { date: string; value: number };
export interface UsageReport {
  from: string;
  to: string;
  kpis: {
    active7: number;
    active30: number;
    users: number;
    qrScans: number;
    voiceSearches: number;
    lineSearches: number;
    boardingSuccessRate: number | null;
    boardingFeedbacks: number;
  };
  activeByDay: DayValue[];
  signupsByDay: DayValue[];
  plansByDay: DayValue[];
  topLines: { lineId: number; code: string; name: string; searches: number; views: number }[];
}
export interface RatingsReport {
  from: string;
  to: string;
  kpis: { average: number | null; ratings: number; reports: number };
  byLine: { lineId: number; code: string; name: string; color: string; average: number; count: number }[];
  worstLines: { lineId: number; code: string; name: string; color: string; average: number; count: number }[];
  distribution: { score: number; count: number }[];
  weekly: { week: string; average: number; count: number }[];
  reportsByCategory: { category: string; label: string; count: number }[];
}

export interface ModReport {
  id: string;
  protocol: string;
  line: { id: number; code: string; name: string; color: string } | null;
  stop: { id: number; name: string } | null;
  category: string;
  categoryLabel: string;
  description: string | null;
  status: 'received' | 'in_review' | 'resolved' | 'dismissed';
  statusLabel: string;
  author: string | null;
  people: number;
  photoId: string | null;
  createdAt: string;
}
export interface ModPhoto {
  id: string;
  stop: { id: number; code: string; name: string };
  kind: 'photo' | 'damage';
  description: string | null;
  status: 'pending' | 'approved' | 'rejected';
  author: string | null;
  lat: number | null;
  lng: number | null;
  imageDataUrl: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  actor: { name: string | null; email: string } | null;
  createdAt: string;
}

export interface ImportResult {
  dryRun: boolean;
  applied: boolean;
  summary: {
    paradas: { criar: number; atualizar: number; inalterado: number };
    linhas: { criar: number; atualizar: number; inalterado: number };
    trajetos: number;
  };
  errors: { arquivo: string; linha: number; campo: string | null; mensagem: string }[];
  totalErrors: number;
}
