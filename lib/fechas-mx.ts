// Fechas especiales de México para el autopiloto y el calendario.
// Fijas, móviles por regla (tercer lunes, etc.) y aproximadas (Hot Sale,
// regreso a clases): las aproximadas lo dicen en `approx` para revisarlas.

import { addDays, weekdayOf } from "./tz";

export interface SpecialDate {
  date: string; // YYYY-MM-DD
  name: string;
  /** Ángulo de contenido sugerido (sin prometer nada que la marca no ofrezca). */
  idea: string;
  approx?: boolean;
}

type Rule = (year: number) => SpecialDate[];

function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** n-ésimo día de la semana (0=domingo) de un mes; n=-1 = el último. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = ymd(year, month, 1);
    const offset = (weekday - weekdayOf(first) + 7) % 7;
    return addDays(first, offset + 7 * (n - 1));
  }
  const nextMonth = month === 12 ? ymd(year + 1, 1, 1) : ymd(year, month + 1, 1);
  const last = addDays(nextMonth, -1);
  const back = (weekdayOf(last) - weekday + 7) % 7;
  return addDays(last, -back);
}

const fixed = (month: number, day: number, name: string, idea: string): Rule => (year) => [
  { date: ymd(year, month, day), name, idea },
];

const RULES: Rule[] = [
  fixed(1, 1, "Año Nuevo", "Propósitos del año aplicados a tu tema; checklist para empezar."),
  fixed(1, 6, "Día de Reyes", "Rosca, regalos y tradición; un 'regalo' de valor (tip o recurso)."),
  (y) => [{ date: nthWeekday(y, 2, 1, 1), name: "Día de la Constitución (puente)", idea: "Puente largo: contenido ligero o planeación del mes." }],
  fixed(2, 14, "Día del Amor y la Amistad", "Lo que 'amas' de tu tema; colaboración o historia de clientes."),
  fixed(3, 8, "Día Internacional de la Mujer", "Reconoce a mujeres reales de tu comunidad; nada de promociones."),
  (y) => [{ date: nthWeekday(y, 3, 1, 3), name: "Natalicio de Benito Juárez (puente)", idea: "Puente largo: contenido ligero o resumen del trimestre." }],
  fixed(4, 30, "Día del Niño", "Educación o anécdotas de infancia ligadas a tu tema."),
  fixed(5, 1, "Día del Trabajo", "Detrás de cámaras del equipo; consejos de trabajo."),
  fixed(5, 10, "Día de las Madres", "Historias reales y agradecimiento; regalo útil si aplica."),
  fixed(5, 15, "Día del Maestro", "Lo que aprendiste de un maestro; enseña algo en 60 s."),
  (y) => [{ date: nthWeekday(y, 5, 1, -1), name: "Hot Sale (inicio aprox.)", idea: "Si hay oferta real, anúnciala claro; si no, guía para comprar mejor.", approx: true }],
  (y) => [{ date: nthWeekday(y, 6, 0, 3), name: "Día del Padre", idea: "Historias reales y agradecimiento; regalo útil si aplica." }],
  (y) => [{ date: nthWeekday(y, 8, 1, 3), name: "Regreso a clases (aprox.)", idea: "Organización, presupuesto y rutinas para empezar el ciclo.", approx: true }],
  fixed(9, 15, "Noche Mexicana / Grito", "Orgullo mexicano ligado a tu marca; contenido festivo."),
  fixed(9, 16, "Día de la Independencia", "Hecho en México: proveedores, clientes o equipo local."),
  fixed(11, 1, "Día de Muertos (1)", "Ofrenda temática de tu marca; tradición y memoria."),
  fixed(11, 2, "Día de Muertos (2)", "Calaverita literaria de tu tema; cierre de la temporada."),
  (y) => {
    // El Buen Fin va de viernes a lunes del puente de la Revolución (tercer lunes).
    const monday = nthWeekday(y, 11, 1, 3);
    return [
      { date: addDays(monday, -3), name: "Buen Fin (inicio)", idea: "Si hay oferta real, dila clara y con vigencia; si no, guía para no caer en trampas." },
      { date: monday, name: "Revolución Mexicana / último día del Buen Fin", idea: "Último día de ofertas o contenido ligero del puente." },
    ];
  },
  fixed(12, 12, "Día de la Virgen de Guadalupe", "Tradición y respeto; mejor contenido ligero que venta."),
  fixed(12, 24, "Nochebuena", "Mensaje de cierre y agradecimiento; horarios de fin de año."),
  fixed(12, 31, "Fin de año", "Resumen del año y aprendizajes; lo que viene."),
];

/** Fechas especiales entre dos días (incluidos), ordenadas. */
export function specialDatesBetween(from: string, to: string): SpecialDate[] {
  const y1 = Number(from.slice(0, 4));
  const y2 = Number(to.slice(0, 4));
  const out: SpecialDate[] = [];
  for (let y = y1; y <= y2; y++) {
    for (const rule of RULES) {
      for (const d of rule(y)) if (d.date >= from && d.date <= to) out.push(d);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
