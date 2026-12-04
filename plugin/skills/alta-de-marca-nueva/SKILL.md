---
name: alta-de-marca-nueva
description: Prepara la ficha de una marca nueva para Social Hub (voz, públicos, pilares, redes y primeros borradores) y la checklist que Gonzalo o Nat siguen para darla de alta y conectar sus cuentas. Úsala con "marca nueva", "da de alta", "agrega una marca" o "nuevo proyecto en redes".
---

# Alta de marca nueva

El MCP no crea marcas ni conecta cuentas: eso lo hacen Gonzalo o Nat en la web, con su sesión. Tu trabajo es dejar todo listo para que el alta les tome minutos. Ningún agente crea cuentas en redes ni escribe contraseñas.

## Pasos

1. `list_brands` para confirmar que la marca no existe ya (busca nombre y slug parecidos).
2. Pregunta solo lo indispensable que no sepas: nombre, a qué se dedica, a quién le vende, en qué redes quiere estar.
3. Redacta la **ficha de marca** en el chat:
   - Nombre, slug sugerido (minúsculas con guiones) y color sugerido en hexadecimal.
   - Voz: 3 adjetivos, palabras que sí y palabras que no.
   - Públicos: 2 o 3 perfiles concretos.
   - Pilares de contenido: 3 a 5, con un ejemplo de pieza cada uno.
   - Redes recomendadas y por qué (Instagram, Facebook, TikTok, YouTube, LinkedIn; X solo si Gonzalo aprobó su costo).
   - Primeras 6 ideas de publicación con gancho y formato.
4. **Checklist para Gonzalo o Nat** (pásala tal cual):
   1. En **Marcas**, crear la marca con el nombre, slug y color de la ficha.
   2. En **Configuración**, revisar que cada red que van a usar diga "Lista". Si dice "Falta", seguir el paso que ahí aparece (consola del desarrollador y URL de callback para copiar).
   3. En **Cuentas**, elegir la marca y pulsar **Conectar** en cada red. El inicio de sesión en cada red lo hacen ellos.
5. Si la marca ya existe en Social Hub (o cuando Gonzalo confirme que la creó), crea con `create_post` las 6 ideas como borradores usando su `brand_id` y solo cuentas `connected`.

## Cierre (obligatorio)

- La ficha de marca.
- La checklist de alta.
- **Qué debe aprobar o hacer Gonzalo o Nat:** crear la marca en **Marcas**, conectar las cuentas en **Cuentas** con su propio inicio de sesión y, cuando existan, revisar y aprobar los borradores en **Cola**.
