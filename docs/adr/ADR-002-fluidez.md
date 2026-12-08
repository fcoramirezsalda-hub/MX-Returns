# ADR-002: Fluidez de la app (menos espera al navegar y al escanear)

**Estado:** Propuesto
**Fecha:** 08/12/2026
**Decide:** Francisco

## Contexto

Francisco reporta que la app tiene una demora considerable al navegar. La app es una página (GitHub Pages) que habla con una aplicación web de Apps Script, y esta lee y escribe en la hoja "Escaneo de Retornos".

### Dónde espera hoy la pantalla

| Momento | Llamadas al servidor en serie | ¿La pantalla espera? |
|---|---|---|
| Abrir la app | `appInicio` y luego `appEntrega` (si hay una entrega guardada en el teléfono) | Sí, las dos |
| Tocar la paquetería (paso 2) | `appAbrirEntrega` | Sí |
| Cada escaneo (paso 3) | `appEscanear`, una lectura a la vez | No bloquea la entrada, pero cada resultado (verde, amarillo o rojo) llega después de una ida y vuelta completa, y la cola se atrasa si se escanea rápido |
| Corregir destinatario o paquetería | `appActualizar` | El cambio se ve al volver la respuesta |
| Cerrar la entrega (paso 4) | `appCerrarEntrega` | Sí |

Cada ida y vuelta a Apps Script tiene un costo fijo que no depende de nuestro código. El `doPost` responde con una redirección (dos peticiones), y la primera llamada después de un rato sin uso arranca en frío. Valores típicos de Apps Script, **no medidos en este proyecto**: 0.7 a 1.5 s en caliente y 2 a 5 s en frío.

### Lo que hace el servidor en cada llamada

Se midió con `tests/hoja-simulada.js` y un Registro del tamaño del real (840 filas). Son llamadas a la hoja; cada una cuesta tiempo en Apps Script.

| Operación | Lecturas | Escrituras | Celdas leídas |
|---|---:|---:|---:|
| `appInicio` (abrir la app) | 9 | 0 | 7,279 |
| `appEntrega` (retomar) | 2 | 0 | 418 |
| `appEscanear` (caché del modelo llena) | 7 | 14 | 7,235 |
| `appEscanear` (caché del modelo vacía, cada 5 min) | 10 | 17 | 2,671 + reconstruir el modelo |
| `appActualizar` (cambiar destinatario) | 5 | 2 | 10,077 |
| `appCerrarEntrega` | 2 | 0 | 9,218 |

Hallazgos:

1. **`appInicio` hace trabajo que la pantalla ya no usa.** Con el Bloque 3 se quitaron racks y bolsas, pero `appInicio` sigue calculando el resumen de racks: lee todo Registro y la pestaña Bolsas.
2. **Cada escaneo hace 14 escrituras separadas** (una por celda o grupo de celdas). También lee Registro completo de A a U para buscar duplicados y el `rid`, y lee la columna K completa para el siguiente ID. Todo esto crece con cada fila.
3. **El escaneo todavía consulta racks** (`rackValido`, `mapaRacks` para `racksSugeridos`) aunque la pantalla ya no los manda ni los muestra.
4. **El modelo ML se reconstruye cada 5 minutos** dentro de un escaneo (`CACHE_MODELO` dura 300 s). Ese escaneo es notablemente más lento.
5. **La hoja tiene 15 pestañas que dependen de Registro**: una por paquetería, "Racks BringGo" y "MX Wharehouse". Si usan fórmulas sobre columnas completas de Registro, cada escaneo las recalcula. Esto está por confirmar en la hoja.
6. **La pantalla espera al servidor para cambiar de paso.** Al abrir la app hace dos llamadas seguidas antes de mostrar algo útil, y al tocar una paquetería espera a que se cree la entrega.

### Restricciones

- Reglas de `CLAUDE.md`: el servidor cuenta; cada lectura lleva `rid`; las escrituras van dentro de `LockService`; nunca se escribe en D, G, I y P.
- La hoja "Escaneo de Retornos" sigue siendo la base de datos. Francisco no quiere pestañas nuevas.
- Se publica pegando el código en Apps Script (no hay clasp). Los cambios deben ser pocos archivos y fáciles de revisar.

## Decisión

**Opción A: optimizar dentro de la arquitectura actual (Apps Script + Sheets), en dos fases, midiendo antes y después.**

- **Fase 1, servidor:** menos llamadas a la hoja por operación.
- **Fase 1, pantalla:** que la navegación no espere al servidor cuando no hace falta.
- **Fase 2:** mandar varias lecturas en una sola petición cuando se escanea rápido, solo si la medición muestra que la cola se atrasa.

Se vuelve a evaluar la Opción C (otro backend) solo si, después de la Fase 1, la mediana de una ida y vuelta de escaneo sigue arriba de 1.5 s.

## Opciones consideradas

### Opción A: optimizar Apps Script + Sheets y la pantalla

| Dimensión | Evaluación |
|---|---|
| Complejidad | Baja a media |
| Costo | $0 |
| Escalabilidad | Suficiente para el volumen actual (cientos de paquetes al día). Las lecturas de Registro siguen creciendo con las filas, pero mucho menos. |
| Familiaridad | Alta: mismo código, mismas pruebas, misma forma de publicar |

**Pros:**
- Ataca las causas medidas.
- Respeta todas las reglas.
- Se puede publicar en partes.
- Las pruebas existentes cubren el comportamiento.

**Cons:**
- No quita el costo fijo de Apps Script: el arranque en frío y la redirección.
- Mejora, pero no llega a sentirse instantáneo.

### Opción B: guardar primero en el teléfono y sincronizar después

La pantalla guarda cada lectura en el teléfono (IndexedDB) y la manda en segundo plano.

| Dimensión | Evaluación |
|---|---|
| Complejidad | Alta |
| Costo | $0 |
| Escalabilidad | Buena |
| Familiaridad | Baja |

**Pros:**
- La pantalla nunca espera.
- Funciona sin señal.

**Cons:**
- **Rompe "el servidor es quien cuenta":** el conteo en pantalla sería local hasta sincronizar.
- Los duplicados entre dos teléfonos se detectan tarde.
- Hay conflictos al cerrar una entrega con lecturas sin sincronizar.
- Hay mucho código nuevo que probar.

### Opción C: otro backend (servidor propio con base de datos) y Sheets solo como reporte

| Dimensión | Evaluación |
|---|---|
| Complejidad | Alta |
| Costo | Bajo pero no cero (hosting y base de datos), más mantener credenciales |
| Escalabilidad | Alta; idas y vueltas de 100 a 300 ms |
| Familiaridad | Baja: otra plataforma, otra forma de publicar |

**Pros:**
- Quita el costo fijo de Apps Script.
- Respuestas rápidas y estables.

**Cons:**
- Es reescribir el servidor.
- Hay que sincronizar con Sheets para reportes, las pestañas por paquetería y el Eyoyo.
- Hay nuevas credenciales que cuidar.
- Francisco quiere la hoja como base.

## Análisis de compromisos

- **A contra C:** C da la mejor latencia, pero cambia la plataforma completa y deja la hoja como copia. Las mediciones muestran mucho trabajo innecesario dentro de nuestro propio código: un escaneo hace 21 llamadas a la hoja y el inicio lee más de 7,000 celdas que ya no se usan. Ese trabajo se puede quitar sin cambiar de plataforma. Se elige A primero, y C queda condicionada a una medición.
- **A contra B:** B se siente más rápida, pero contradice la regla de que el servidor cuenta y complica duplicados y cierres. De A se toma solo la parte segura: navegar sin esperar cuando el resultado no cambia lo que se guarda. Por ejemplo, mostrar el paso 3 mientras se crea la entrega, con las lecturas en la cola actual hasta tener el ID.
- **Medir primero:** los tiempos reales de Apps Script no se han medido en este proyecto (la URL `/exec` no está en la sesión). La Fase 1 empieza agregando la medición para comparar antes y después con números reales.

## Consecuencias

- **Más fácil:**
  - La app abre al instante con los datos guardados en el teléfono.
  - Tocar una paquetería lleva directo al escaneo.
  - Cada escaneo hace muchas menos llamadas a la hoja.
- **Más difícil:**
  - La pantalla debe manejar el caso "la entrega aún no tiene ID" (lecturas en cola hasta que llegue).
  - El siguiente ID depende de `ULTIMO_ID` en Propiedades. La app y el Eyoyo ya lo usan, pero hay que cuidar que nadie edite K a mano.
- **Por revisar:**
  - Las fórmulas de las 15 pestañas que dependen de Registro (hallazgo 5). Si recalculan columnas completas, conviene acotarlas; es un cambio en la hoja que decide Francisco.
  - Volver a evaluar la Opción C con los números de la Fase 1.

## Acciones

**Fase 0. Medir (antes de cambiar nada)**
1. [ ] Cada respuesta del servidor incluye cuánto tardó dentro de Apps Script, y la pantalla guarda la ida y vuelta de cada llamada. Así se separa "servidor lento" de "red o Apps Script lentos". Mostrarlo en una vista oculta (por ejemplo, tocando 5 veces el título).
2. [ ] Un día de uso real y anotar la mediana y el peor caso de `appInicio`, `appAbrirEntrega` y `appEscanear`.

**Fase 1. Servidor**

3. [ ] `appInicio` devuelve solo operadores, destinatarios y paqueterías. Ya no lee Registro ni Bolsas.
4. [ ] `appEscanear`:
   - escribe la fila en bloques contiguos que saltan D, G, I y P (unas 5 escrituras en vez de 14);
   - el formato de texto de B, O y T se pone una sola vez a la columna, no en cada fila;
   - no consulta racks cuando no llega un rack.
5. [ ] El duplicado y el `rid` se buscan leyendo solo las columnas necesarias (B, K, L, T y U) y no A:U. El siguiente ID sale de `ULTIMO_ID` sin leer toda la columna K.
6. [ ] El modelo ML lo reconstruye solo el reentrenamiento en segundo plano y la caché dura más (se invalida igual al aprender). Así ningún escaneo carga con la reconstrucción.
7. [ ] Pruebas: contar llamadas a la hoja por operación en `npm test`, para que no vuelvan a crecer sin darnos cuenta.

**Fase 1. Pantalla**

8. [ ] La configuración (operadores, paqueterías) se guarda en el teléfono y la app abre con ella al instante. Se actualiza en segundo plano.
9. [ ] Al abrir, `appInicio` y `appEntrega` van en paralelo y no una tras otra.
10. [ ] Tocar una paquetería muestra el paso 3 de inmediato. Las lecturas esperan en la cola hasta que llegue el ID de la entrega. Si falla la apertura, se avisa y se vuelve al paso 2 sin perder lecturas.

**Fase 2 (solo si la medición lo pide)**

11. [ ] `appEscanearVarios`: cuando hay 2 o más lecturas en cola, se mandan juntas. Es una petición, un bloqueo y una lectura de Registro, y cada lectura conserva su `rid`.
12. [ ] Revisar con Francisco las fórmulas de las pestañas por paquetería.
13. [ ] Si la mediana de escaneo sigue arriba de 1.5 s, escribir el ADR para la Opción C.
