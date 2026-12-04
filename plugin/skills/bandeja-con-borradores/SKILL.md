---
name: bandeja-con-borradores
description: Revisa el Inbox de Social Hub y deja respuestas en BORRADOR para cada conversación pendiente; nunca envía. Úsala con "revisa la bandeja", "contesta los mensajes", "inbox", "DMs pendientes" o "seguimiento de leads".
---

# Bandeja con borradores

Objetivo: que cada conversación pendiente tenga una respuesta propuesta lista para que Gonzalo o Nat la revisen y la envíen ellos. Tú no envías nada, no das likes y no comentas.

## Pasos

1. `list_brands` y luego `list_accounts` de cada marca (o de la marca que pidan).
2. Por cuenta conectada, `list_inbox` con su `account_id`.
3. Ordena: primero sin leer y con seguimiento pendiente; luego el resto.
4. Por conversación pendiente, redacta una respuesta y guárdala con `draft_inbox_reply` (`thread_id`, `text`). Solo guarda el borrador.

## Cómo redactar

- En el idioma del contacto, tono de la marca, breve y útil.
- No prometas precios, descuentos, fechas de entrega ni disponibilidad que no estén en los datos de la marca. Si falta el dato, el borrador dice que Gonzalo o Nat lo confirman.
- No pidas contraseñas, datos de tarjeta ni documentos sensibles.
- Si es queja, amenaza, tema legal o de dinero: no redactes respuesta; márcalo para Gonzalo.
- Spam o bots: no respondas; anótalo.

## Cierre (obligatorio)

- Lista de conversaciones con borrador (cuenta, contacto, primera línea del borrador).
- Lista de conversaciones que Gonzalo debe atender en persona y por qué.
- **Qué debe aprobar Gonzalo o Nat:** abrir **Inbox**, revisar cada borrador, corregirlo si hace falta y dar ellos el clic de enviar.
