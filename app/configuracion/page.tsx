"use client";

// Asistente de configuración: qué está listo y qué falta, con el paso exacto.
// Nunca muestra valores de variables: solo "Lista" / "Falta" y URLs públicas.
// Página protegida por el middleware como las demás (sesión de Gonzalo o Nat).

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import CopyButton from "../../components/CopyButton";
import type { SetupStatus } from "../../lib/setup-status";
import {
  BASE_GUIDES,
  LOGIN_GUIDES,
  NETWORK_GUIDES,
  SECRET_GUIDES,
  type SimpleGuide,
} from "../../lib/setup-guide";

type State = "ok" | "missing" | "warn" | "off" | "unknown";

const STATE_STYLE: Record<State, { label: string; className: string }> = {
  ok: { label: "Lista", className: "bg-emerald-100 text-emerald-900" },
  missing: { label: "Falta", className: "bg-amber-100 text-amber-900" },
  warn: { label: "Revisar", className: "bg-red-100 text-red-900" },
  off: { label: "Apagada", className: "bg-stone-200 text-stone-800" },
  unknown: { label: "Sin revisar", className: "bg-stone-200 text-stone-800" },
};

function Badge({ state }: { state: State }) {
  const s = STATE_STYLE[state];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${s.className}`}>{s.label}</span>;
}

function CopyLine({ value, label }: { value: string; label?: string }) {
  return (
    <div className="mt-2 flex items-center gap-2">
      {label && <span className="shrink-0 text-xs text-stone-500">{label}</span>}
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-stone-100 px-2 py-1 text-xs text-stone-800">
        {value}
      </code>
      <CopyButton value={value} />
    </div>
  );
}

interface RowProps {
  id: string;
  label: string;
  state: State;
  note?: string;
  envVars?: string[];
  steps?: string[];
  link?: { href: string; label: string };
  children?: React.ReactNode;
}

function Row({ id, label, state, note, envVars = [], steps = [], link, children }: RowProps) {
  const open = state !== "ok" && state !== "off";
  return (
    <li id={id} className="scroll-mt-20 rounded-lg border border-stone-300 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-stone-900">{label}</p>
        <Badge state={state} />
      </div>
      {note && <p className="mt-1 text-sm text-stone-600">{note}</p>}
      {children}
      {(steps.length > 0 || envVars.length > 0) && (
        <details className="mt-2 text-sm" open={open}>
          <summary className="cursor-pointer text-stone-600">{open ? "Qué hacer" : "Ver pasos"}</summary>
          {envVars.length > 0 && (
            <p className="mt-2 text-xs text-stone-500">
              Variables: {envVars.map((v) => <code key={v} className="mr-1 rounded bg-stone-100 px-1">{v}</code>)}
            </p>
          )}
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-stone-700">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {link && (
            <a href={link.href} target="_blank" rel="noreferrer noopener" className="mt-2 inline-block font-medium">
              Abrir {link.label} ↗
            </a>
          )}
        </details>
      )}
    </li>
  );
}

function guideRow(g: SimpleGuide, state: State, note?: string) {
  return <Row key={g.id} id={g.id} label={g.label} state={state} note={note} envVars={g.envVars} steps={g.steps} link={g.link} />;
}

const yes = (v: boolean | null | undefined): State => (v === null || v === undefined ? "unknown" : v ? "ok" : "missing");

export default function ConfiguracionPage() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/setup/status", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as SetupStatus & { error?: string };
        if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
        setStatus(data);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo leer el estado."));
  }, []);

  const s = status;
  const states: State[] = s
    ? [
        s.urls.appFromEnv ? "ok" : "missing",
        yes(s.database.configured),
        s.database.configured ? yes(s.database.schemaApplied) : "missing",
        yes(s.secrets.ownerPassword),
        yes(s.secrets.sessionSecret),
        yes(s.secrets.encryptionKey),
        yes(s.secrets.mcpToken),
      ]
    : [];
  const readyCount = states.filter((x) => x === "ok").length;
  const networksReady = s ? NETWORK_GUIDES.filter((g) => s.networks[g.id].ready).length : 0;

  const claudeCmd = s
    ? `claude mcp add --transport http social-hub ${s.urls.mcp} --header "Authorization: Bearer $SOCIAL_HUB_TOKEN"`
    : "";

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-4xl px-4 py-6">
        <h1 className="text-2xl font-bold">Configuración</h1>
        <p className="mt-1 text-sm text-stone-600">
          Lo que está listo y lo que falta, con el paso exacto. Aquí nunca se muestran contraseñas, llaves ni tokens: solo
          si existen. Las variables se cambian en Vercel (Settings &gt; Environment Variables) y luego se vuelve a desplegar.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">{error}</div>
        )}
        {!s && !error && <p className="mt-6 text-sm text-stone-500">Revisando…</p>}

        {s && (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-stone-300 bg-white p-4">
                <p className="text-xs text-stone-500">Lo básico</p>
                <p className="text-2xl font-bold">
                  {readyCount}/{states.length}
                </p>
              </div>
              <div className="rounded-lg border border-stone-300 bg-white p-4">
                <p className="text-xs text-stone-500">Redes listas para conectar</p>
                <p className="text-2xl font-bold">
                  {networksReady}/{NETWORK_GUIDES.length}
                </p>
              </div>
              <div className="rounded-lg border border-stone-300 bg-white p-4">
                <p className="text-xs text-stone-500">Agentes (MCP)</p>
                <p className="text-2xl font-bold">{s.secrets.mcpToken && s.agents.mcpRouteAllowed ? "Listo" : "Falta"}</p>
              </div>
            </div>

            <h2 className="mt-8 text-lg font-semibold">1. Base</h2>
            <ul className="mt-2 space-y-3">
              <Row
                id={BASE_GUIDES.appUrl.id}
                label={BASE_GUIDES.appUrl.label}
                state={!s.urls.appFromEnv ? "missing" : s.urls.appMatchesRequest === false ? "warn" : "ok"}
                note={
                  s.urls.appMatchesRequest === false
                    ? "NEXT_PUBLIC_APP_URL apunta a otro dominio que el que estás usando: los callbacks regresarán allá."
                    : undefined
                }
                envVars={BASE_GUIDES.appUrl.envVars}
                steps={BASE_GUIDES.appUrl.steps}
                link={BASE_GUIDES.appUrl.link}
              >
                <CopyLine value={s.urls.app} />
              </Row>
              {guideRow(
                BASE_GUIDES.database,
                !s.database.configured ? "missing" : s.database.reachable === false ? "warn" : "ok",
                s.database.reachable === false ? "La variable existe, pero la base no respondió. Revisa la cadena de conexión o que el proyecto no esté pausado." : undefined
              )}
              {guideRow(
                BASE_GUIDES.schema,
                !s.database.configured || s.database.reachable === false ? "unknown" : yes(s.database.schemaApplied)
              )}
            </ul>

            <h2 className="mt-8 text-lg font-semibold">2. Seguridad</h2>
            <ul className="mt-2 space-y-3">
              {guideRow(SECRET_GUIDES.ownerPassword, yes(s.secrets.ownerPassword))}
              {guideRow(SECRET_GUIDES.sessionSecret, yes(s.secrets.sessionSecret))}
              {guideRow(
                SECRET_GUIDES.encryptionKey,
                yes(s.secrets.encryptionKey),
                s.secrets.encryptionKey ? undefined : "Falta o no es válida (64 caracteres hex, no un solo byte repetido)."
              )}
              {guideRow(SECRET_GUIDES.mcpToken, yes(s.secrets.mcpToken))}
              {guideRow(
                SECRET_GUIDES.cronSecret,
                !s.secrets.cronSecret ? "missing" : s.secrets.cronDistinct === false ? "warn" : "ok",
                s.secrets.cronDistinct === false ? "CRON_SECRET es igual a MCP_TOKEN: deben ser distintos." : undefined
              )}
            </ul>

            <h2 className="mt-8 text-lg font-semibold">3. Inicio de sesión</h2>
            <ul className="mt-2 space-y-3">
              <Row
                id="login-contrasena"
                label="Entrar con contraseña"
                state={yes(s.login.password)}
                note="Usa OWNER_PASSWORD y SESSION_SECRET (arriba)."
              />
              {/* Google y correo siempre se muestran (gratis, con sus pasos); Apple solo si ya se usa (cuesta). */}
              {(["google", "email", "apple"] as const).map((m) =>
                m === "apple" && s.login[m] === null ? null : guideRow(LOGIN_GUIDES[m], yes(s.login[m] === true))
              )}
            </ul>

            <h2 className="mt-8 text-lg font-semibold">4. Redes sociales</h2>
            <p className="mt-1 text-sm text-stone-600">
              Cada red necesita su app de desarrollador (gratis). Pega la URL de callback exacta en su consola. Después
              conecta las cuentas de cada marca en{" "}
              <a href="/cuentas" className="font-medium">
                Cuentas
              </a>
              .
            </p>
            <ul className="mt-2 space-y-3">
              {NETWORK_GUIDES.map((g) => {
                const n = s.networks[g.id];
                const state: State =
                  g.id === "x" && !s.extras.xPaidApiAllowed ? "off" : n.configured ? "ok" : "missing";
                return (
                  <Row
                    key={g.id}
                    id={`red-${g.id}`}
                    label={g.label}
                    state={state}
                    note={
                      g.id === "x" && !s.extras.xPaidApiAllowed
                        ? "Apagada por costo. Solo Gonzalo puede activarla (X_PAID_API_OK=true)."
                        : undefined
                    }
                    envVars={g.envVars}
                    steps={g.steps}
                    link={{ href: g.consoleUrl, label: g.consoleLabel }}
                  >
                    <CopyLine value={n.callbackUrl} label="Callback" />
                  </Row>
                );
              })}
              <Row
                id="laboratorio-youtube"
                label="Laboratorio de YouTube (búsqueda de videos)"
                state={s.extras.youtubeLabApiKey ? "ok" : "missing"}
                note="Opcional. Una API key de Google Cloud restringida a YouTube Data API v3."
                envVars={["YOUTUBE_API_KEY"]}
                steps={["En Google Cloud > Credenciales crea una clave de API, restríngela a YouTube Data API v3 y pégala en YOUTUBE_API_KEY."]}
                link={{ href: "https://console.cloud.google.com/apis/credentials", label: "Google Cloud" }}
              />
            </ul>

            <h2 className="mt-8 text-lg font-semibold">5. Agentes (MCP remoto)</h2>
            <ul className="mt-2 space-y-3">
              <Row
                id="mcp"
                label="MCP de Social Hub"
                state={!s.secrets.mcpToken ? "missing" : s.agents.mcpRouteAllowed ? "ok" : "warn"}
                note={
                  !s.agents.mcpRouteAllowed
                    ? "La ruta /api/mcp existe, pero el middleware todavía no deja pasar el token de agentes: falta agregar /api/mcp a las reglas de agentes (lib/auth.ts)."
                    : "Claude Code, Claude.ai, Codex, Gemini CLI, Hermes y OpenClaw se conectan aquí con el token de agentes. Solo leen y dejan borradores."
                }
                steps={[
                  "En tu computadora define la variable SOCIAL_HUB_TOKEN con el mismo valor que MCP_TOKEN (nunca la pegues en un chat).",
                  "Claude Code: corre el comando de abajo. Otros agentes: ver docs/CONEXION-MCP.md.",
                ]}
              >
                <CopyLine value={s.urls.mcp} label="URL" />
                <CopyLine value={claudeCmd} label="Claude Code" />
                <CopyLine value="/plugin marketplace add gonor98/social-hub" label="Plugin" />
              </Row>
            </ul>

            <h2 className="mt-8 text-lg font-semibold">6. App en el teléfono</h2>
            <ul className="mt-2 space-y-3">
              <Row
                id="instalar"
                label="Instalar Social Hub como app"
                state="ok"
                note="Android y Chrome/Edge: botón «Instalar app» abajo a la derecha (o menú ⋮ > Instalar app). iPhone/iPad: en Safari, Compartir > Agregar a pantalla de inicio."
              />
              <Row
                id="avisos-push"
                label="Avisos push para aprobar desde el celular"
                state={s.push.configured ? "ok" : "missing"}
                note={
                  s.push.configured
                    ? "Listos. Cada persona que aprueba los activa en /cola con «Activar avisos» en su dispositivo (en iPhone, desde la app instalada)."
                    : "Opcional y gratis. Sin estas llaves todo funciona igual; solo no llegan avisos de borradores nuevos."
                }
                envVars={["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]}
                steps={[
                  "En tu computadora corre «npx web-push generate-vapid-keys» y guarda las dos llaves.",
                  "Pega la pública en VAPID_PUBLIC_KEY y la privada en VAPID_PRIVATE_KEY (solo en Vercel, nunca en un chat).",
                  "VAPID_SUBJECT es tu contacto: «mailto:tu@correo.com» o la URL de la app. Vuelve a desplegar.",
                ]}
              />
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
