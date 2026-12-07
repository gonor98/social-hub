// Tipos mínimos de `web-push` (el paquete no los trae y no se agrega @types).
// Solo lo que usa lib/push.ts y las pruebas.

declare module "web-push" {
  export interface PushSubscription {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }

  export interface SendOptions {
    vapidDetails?: { subject: string; publicKey: string; privateKey: string };
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    topic?: string;
    timeout?: number;
  }

  const webpush: {
    sendNotification(
      subscription: PushSubscription,
      payload?: string | null,
      options?: SendOptions
    ): Promise<{ statusCode: number; body: string; headers: Record<string, string> }>;
    generateVAPIDKeys(): { publicKey: string; privateKey: string };
  };

  export default webpush;
}
