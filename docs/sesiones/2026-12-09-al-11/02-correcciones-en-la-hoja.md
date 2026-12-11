# Correcciones en la hoja "Escaneo de Retornos"

Todas las escrituras se hicieron con la API de Sheets (no disparan `onEdit`) y cada cambio quedó en Bitácora con la hora real.

## Fechas y guías (9/12/2026)

- Las entregas E-000007 a E-000009 habían quedado sin fecha en A. Se llenó con la hora de cierre de cada entrega y la columna D volvió a calcular el mes.
- Tres guías de Estafeta se habían guardado con el texto completo del código 2D (dirección, peso). Se corrigieron a la guía de 22 caracteres (R-000946, R-000947, R-000950). La columna O conserva la lectura original.
- Una lectura con dos guías DHL pegadas (R-000954) se separó: la segunda se agregó como R-000962 en la misma entrega.

## Regla de Estafeta

Francisco confirmó que 4 guías "Por identificar" eran de Estafeta (R-000937, R-000938, R-000942, R-000943).

- Se confirmaron en Registro y se agregaron al Catálogo de guías (con sus ceros iniciales).
- La regla de Estafeta en la pestaña Reglas ahora también reconoce:
  - cualquier guía de 22 dígitos;
  - la familia `X0X300…` con letras;
  - la familia `X208709800610T…`.
- Los primeros dígitos (00, 10, 40, 22…) no se usan para decidir. La guía se guarda completa.
- Se probó contra el Catálogo: no choca con otras paqueterías y reconoce 20 guías de Estafeta ya confirmadas que la regla anterior no cubría.

## Duplicados quitados de Registro (10/12/2026)

| Fila quitada | Era el mismo paquete que | Motivo |
| --- | --- | --- |
| R-000969 (E-000011) | R-000967 | PaqueteExpress: guía de 14 y la misma con `001001` |
| R-000970 (E-000012) | R-000964 | PaqueteExpress: guía de 14 y la misma con `001001` |
| R-000996 (E-000014) | R-000973 | El láser leyó el QR `{"ID":"…","T":"LM"}` de la etiqueta |

- Las tres quedaron en Duplicados con su ID original.
- Totales corregidos en Bitácora: E-000011 de 6 a 5, E-000012 de 1 a 0, E-000014 de 1 a 0.
- Al quitar filas, se actualizó la columna "Fila original" de los duplicados que estaban más abajo.
- Se revisó toda la columna B: no había más pares de PaqueteExpress así.

## Revisión de entregas del 10/12/2026

- E-000010 a E-000016 subieron bien: fecha, mes, fórmulas, foto en Drive y totales en Bitácora.
- Los 2D de FedEx (E-000013, 25 paquetes) se guardaron como guía de 34 dígitos.
- E-000014 se subió sin foto y sin motivo.
- El 2D de Estafeta escaneado como prueba todavía no se había subido al terminar la sesión.
