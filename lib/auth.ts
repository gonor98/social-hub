// Autenticación de Social Hub: personas con rol (owner, aprobador, editor,
// lector), agentes y cron. Este archivo junta todo para las rutas (Node):
//   - lib/session.ts: cookie firmada, bearer de agentes/cron, AGENT_RULES y
//     CRON_RULES. No usa la base; es lo único que importa el middleware (Edge).
//   - lib/users.ts: lista blanca, usuarios, roles y marcas vigentes (base).
//   - lib/roles.ts: qué puede hacer cada rol.
//
// Quién puede qué:
//   - owner / aprobador (persona con sesión): aprueban, programan, publican,
//     responden la bandeja y conectan cuentas, en sus marcas.
//   - editor: crea y edita borradores. lector: solo ve.
//   - agentes (Bearer MCP_TOKEN): leen y crean/editan borradores. Nunca
//     obtienen una sesión humana.
//   - cron (Bearer CRON_SECRET): solo /api/queue/run, que publica lo que una
//     persona con permiso ya aprobó.
//
// Uso en rutas:
//   const user = await getSessionUser(request.headers);      // persona o null
//   const user = await requireRole(request, ["owner"]);       // o Response 401/403
//   if (user instanceof Response) return user;
//   const denied = await requireOwner(request);               // owner o aprobador
//   if (denied) return denied;

export * from "./session";
export {
  allowedEmails,
  approverCanPublish,
  brandForbiddenResponse,
  callerBrandScope,
  callerCanEdit,
  callerCanSeeBrand,
  denyBrandAccess,
  getCaller,
  getSessionUser,
  isEmailAllowed,
  isOwnerEmail,
  normalizeEmail,
  ownerEmails,
  readOnlyResponse,
  requireApproverForBrand,
  requireBrandWrite,
  requireCaller,
  requireOwner,
  requireRole,
  unauthorizedResponse,
  type Caller,
  type SessionUser,
} from "./users";
export {
  APPROVER_ROLES,
  EDITOR_ROLES,
  ROLES,
  ROLE_LABELS,
  brandAllowed,
  brandScope,
  canApprove,
  canEdit,
  type Role,
} from "./roles";
