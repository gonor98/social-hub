// Reportes semanales y mensuales por marca. Funciones PURAS: arman los números,
// las acciones sugeridas (reglas) y el markdown. El resumen en prosa lo puede
// escribir un modelo gratis (lib/reports-run.ts) o una plantilla.
//
// Ojo con la analítica: cada sincronización guarda en metric_snapshots una
// VENTANA MÓVIL (p. ej. alcance de los últimos 30 días) por red y fecha. Por
// eso el reporte toma la ÚLTIMA foto dentro del periodo y la compara con la
// última foto antes de que empezara; no suma días.

import { weeklyTarget } from "./autopilot";
import { WEEKDAY_NAMES, addDays, hhmm } from "./tz";
import { PLATFORM_SPECS, isPlatform } from "./platform-specs";
import type { BestTimesResult, PostPerformance, PublishedPostLite } from "./best-times";
import type { SnapshotRow } from "./hub-data";
import type { BrandProfile, Platform } from "./types";

export type ReportPeriod = "semana" | "mes";

export interface PeriodRange {
  period: ReportPeriod;
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
  days: number;
}

/** Semana = los 7 días que terminan ayer; mes = los 30 días que terminan ayer. */
export function periodRange(period: ReportPeriod, todayYmd: string): PeriodRange {
  const days = period === "mes" ? 30 : 7;
  const to = addDays(todayYmd, -1);
  return { period, from: addDays(to, -(days - 1)), to, days };
}

export interface PlatformReport {
  platform: Platform;
  label: string;
  followers: number | null;
  followers_delta: number | null;
  reach: number | null;
  reach_prev: number | null;
  impressions: number | null;
  clicks: number | null;
  snapshot_date: string | null;
  posts_published: number;
  posts_target: number;
}

export interface ReportPost {
  id: string;
  platform: Platform;
  text: string;
  published_at: string;
  vs_median: number | null;
}

export interface BrandReport {
  brand_id: string;
  brand_name: string;
  range: PeriodRange;
  platforms: PlatformReport[];
  totals: {
    followers: number | null;
    followers_delta: number | null;
    reach: number | null;
    posts_published: number;
    drafts_waiting: number;
    inbox_high_priority: number;
  };
  best_posts: ReportPost[];
  facts: string[];
  actions: string[];
  summary: string;
  generated_by: { provider: string; model: string };
}

export interface ReportInput {
  brand: { id: string; name: string };
  profile: BrandProfile;
  range: PeriodRange;
  platforms: Platform[];
  snapshots: SnapshotRow[];
  published: PublishedPostLite[];
  performance: PostPerformance[];
  bestTimes: Partial<Record<Platform, BestTimesResult>>;
  draftsWaiting: number;
  inboxHighPriority: number;
  recycleCount: number;
}

function lastOf(rows: SnapshotRow[], pick: (r: SnapshotRow) => number | null): { value: number | null; date: string | null } {
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = pick(rows[i]);
    if (v !== null && v !== undefined) return { value: v, date: rows[i].date };
  }
  return { value: null, date: null };
}

function fmt(n: number | null): string {
  return n === null ? "s/d" : Math.round(n).toLocaleString("es-MX");
}

function signed(n: number | null): string {
  if (n === null) return "s/d";
  return `${n > 0 ? "+" : ""}${Math.round(n).toLocaleString("es-MX")}`;
}

function sum(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
}

export function buildReport(input: ReportInput): Omit<BrandReport, "summary" | "generated_by"> {
  const { range } = input;
  const fromIso = `${range.from}T00:00:00.000Z`;
  const toIso = `${addDays(range.to, 1)}T00:00:00.000Z`;
  const inPeriod = input.published.filter((p) => p.published_at >= fromIso && p.published_at < toIso);
  const weeks = range.days / 7;

  const platformSet = new Set<Platform>(input.platforms);
  for (const s of input.snapshots) if (isPlatform(s.platform)) platformSet.add(s.platform);
  const platforms: PlatformReport[] = Array.from(platformSet).map((platform) => {
    const rows = input.snapshots.filter((s) => s.platform === platform);
    const during = rows.filter((s) => s.date >= range.from && s.date <= range.to);
    const before = rows.filter((s) => s.date < range.from);
    const followers = lastOf(during, (r) => r.followers);
    const followersBefore = lastOf(before, (r) => r.followers);
    const firstFollowers = during.find((r) => r.followers !== null)?.followers ?? null;
    const base = followersBefore.value ?? firstFollowers;
    const reach = lastOf(during, (r) => r.reach);
    return {
      platform,
      label: PLATFORM_SPECS[platform].label,
      followers: followers.value,
      followers_delta: followers.value !== null && base !== null ? followers.value - base : null,
      reach: reach.value,
      reach_prev: lastOf(before, (r) => r.reach).value,
      impressions: lastOf(during, (r) => r.impressions).value,
      clicks: lastOf(during, (r) => r.clicks).value,
      snapshot_date: reach.date ?? followers.date,
      posts_published: inPeriod.filter((p) => p.platforms.includes(platform)).length,
      posts_target: Math.round(weeklyTarget(input.profile, platform) * weeks),
    };
  });

  const perfById = new Map<string, number>();
  for (const p of input.performance) perfById.set(`${p.post_id}|${p.platform}`, p.relative);
  const best_posts: ReportPost[] = inPeriod
    .flatMap((p) =>
      p.platforms.map((platform) => ({
        id: p.id,
        platform,
        text: (p.text ?? "").slice(0, 280),
        published_at: p.published_at,
        vs_median: perfById.get(`${p.id}|${platform}`) ?? null,
      }))
    )
    .sort((a, b) => (b.vs_median ?? -1) - (a.vs_median ?? -1) || b.published_at.localeCompare(a.published_at))
    .slice(0, 3);

  const totals = {
    followers: sum(platforms.map((p) => p.followers)),
    followers_delta: sum(platforms.map((p) => p.followers_delta)),
    reach: sum(platforms.map((p) => p.reach)),
    posts_published: inPeriod.length,
    drafts_waiting: input.draftsWaiting,
    inbox_high_priority: input.inboxHighPriority,
  };

  const label = range.period === "mes" ? "el mes" : "la semana";
  const facts: string[] = [];
  if (input.snapshots.length === 0) facts.push("No hay analítica sincronizada para esta marca");
  else {
    facts.push(`Seguidores: ${fmt(totals.followers)} (${signed(totals.followers_delta)} en ${label})`);
    facts.push(`Alcance (ventana de la última sincronización): ${fmt(totals.reach)}`);
  }
  facts.push(`Posts publicados en ${label}: ${totals.posts_published}`);
  for (const p of platforms) {
    if (p.posts_target > 0 || p.posts_published > 0) {
      facts.push(`${p.label}: ${p.posts_published} de ${p.posts_target} posts objetivo; seguidores ${fmt(p.followers)} (${signed(p.followers_delta)}); alcance ${fmt(p.reach)} vs ${fmt(p.reach_prev)} antes`);
    }
  }
  if (best_posts[0]?.vs_median) facts.push(`Mejor post: ${best_posts[0].vs_median}× la mediana en ${PLATFORM_SPECS[best_posts[0].platform].label}`);
  if (totals.drafts_waiting) facts.push(`Borradores esperando revisión: ${totals.drafts_waiting}`);
  if (totals.inbox_high_priority) facts.push(`Mensajes de prioridad alta sin responder: ${totals.inbox_high_priority}`);

  return { brand_id: input.brand.id, brand_name: input.brand.name, range, platforms, totals, best_posts, facts, actions: suggestActions(input, platforms, best_posts) };
}

/** Qué hacer la próxima semana, por reglas (sirve sin modelo de IA). */
export function suggestActions(input: ReportInput, platforms: PlatformReport[], best: ReportPost[]): string[] {
  const out: string[] = [];
  if (input.snapshots.length === 0) out.push("Conecta las cuentas y corre la sincronización de analítica para medir de verdad.");
  const behind = platforms.filter((p) => p.posts_target > 0 && p.posts_published < p.posts_target);
  if (behind.length) {
    out.push(`Completa la frecuencia en ${behind.map((p) => `${p.label} (${p.posts_published}/${p.posts_target})`).join(", ")}: usa Autopiloto → Generar semana y revisa los borradores.`);
  }
  for (const p of platforms.slice(0, 3)) {
    const slot = input.bestTimes[p.platform]?.slots[0];
    if (slot) out.push(`En ${p.label}, propón lo más importante el ${WEEKDAY_NAMES[slot.weekday]} a las ${hhmm(slot.hour)}.`);
  }
  if (best[0]?.vs_median && best[0].vs_median > 1) out.push("Repite el formato y el tema del mejor post con un gancho nuevo.");
  const down = platforms.filter((p) => (p.followers_delta ?? 0) < 0);
  if (down.length) out.push(`Bajaron seguidores en ${down.map((p) => p.label).join(", ")}: revisa qué se publicó y responde comentarios pendientes.`);
  if (input.draftsWaiting) out.push(`Revisa y aprueba (o descarta) los ${input.draftsWaiting} borradores en la Cola.`);
  if (input.inboxHighPriority) out.push(`Contesta los ${input.inboxHighPriority} mensajes de prioridad alta en el Inbox (los borradores ya están listos).`);
  if (input.recycleCount) out.push(`Hay ${input.recycleCount} posts viejos que funcionaron: recíclalos desde Autopiloto.`);
  return out.slice(0, 6);
}

export function reportToMarkdown(r: BrandReport): string {
  const lines: string[] = [];
  const titulo = r.range.period === "mes" ? "Reporte mensual" : "Reporte semanal";
  lines.push(`# ${titulo}: ${r.brand_name}`, "", `Periodo: ${r.range.from} a ${r.range.to}`, "");
  lines.push("## Resumen", "", r.summary, "", `_Redactado por: ${r.generated_by.provider} (${r.generated_by.model})._`, "");
  lines.push("## Números", "");
  lines.push(`- Seguidores: ${fmt(r.totals.followers)} (${signed(r.totals.followers_delta)})`);
  lines.push(`- Alcance (última sincronización): ${fmt(r.totals.reach)}`);
  lines.push(`- Posts publicados: ${r.totals.posts_published}`);
  lines.push(`- Borradores esperando revisión: ${r.totals.drafts_waiting}`);
  lines.push(`- Mensajes de prioridad alta: ${r.totals.inbox_high_priority}`, "");
  if (r.platforms.length) {
    lines.push("| Red | Seguidores | Cambio | Alcance | Alcance antes | Posts / objetivo |", "|---|---|---|---|---|---|");
    for (const p of r.platforms) {
      lines.push(`| ${p.label} | ${fmt(p.followers)} | ${signed(p.followers_delta)} | ${fmt(p.reach)} | ${fmt(p.reach_prev)} | ${p.posts_published} / ${p.posts_target} |`);
    }
    lines.push("");
  }
  lines.push("## Mejores posts", "");
  if (r.best_posts.length === 0) lines.push("Sin posts publicados en el periodo.");
  for (const p of r.best_posts) {
    const perf = p.vs_median ? ` · ${p.vs_median}× la mediana` : "";
    lines.push(`- **${PLATFORM_SPECS[p.platform].label}** ${p.published_at.slice(0, 10)}${perf}: ${p.text.replace(/\s+/g, " ").slice(0, 200)}`);
  }
  lines.push("", "## Qué hacer la próxima semana", "");
  r.actions.forEach((a, i) => lines.push(`${i + 1}. ${a}`));
  lines.push("", "_El alcance viene de ventanas móviles de la analítica oficial (Meta, YouTube, TikTok, GA4); es aproximado._");
  return lines.join("\n");
}
