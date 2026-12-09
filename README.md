# Gastos: app personal para el iPhone

Reemplaza a la planilla «Gastos y Ahorro» (`proyectos/gastos/`). Es una app web instalable
(PWA): HTML + JS sin dependencias ni build. Se agrega a la pantalla de inicio del iPhone y funciona sin internet.

**Los datos viven solo en el teléfono** (localStorage de la app instalada). El código no trae
ningún dato personal, así que se puede alojar en un sitio público (GitHub Pages). Los datos
iniciales van aparte, en un archivo `.json` en OneDrive, y se cargan una vez desde la app.

## Qué hace

| Pantalla | Para qué |
|---|---|
| Asistente | Arma todo desde cero en el teléfono: sueldo, cuentas fijas, deudas, metas de ahorro y topes por categoría (con reparto automático). Se vuelve a abrir desde Ajustes sin perder datos |
| Inicio | Saludo con tu nombre (se guarda solo en el teléfono, nunca en el código) · **cuánto puedes gastar hoy** · *Tu asistente de ahorro*: págate primero, ritmo de gasto, topes pasados, gastos hormiga, días sin gastar, proyección y sobrante del mes anterior al ahorro · cuánto te queda en el mes; cómo se reparte la plata (cuentas, cuotas, adicionales, ahorro, gastado); cuentas por pagar; avance por categoría |
| + | Anotar un gasto: monto, categoría, y opcionalmente descripción, fecha, medio de pago y nota |
| Gastos | **Lista** del mes por día con filtro por categoría · **Análisis**: comparación con el mes anterior, promedio diario, por categoría contra el tope, por medio de pago, gastos más grandes y los últimos 6 meses |
| Cuentas | **Este mes** (marcar pagadas con el monto real) · **Fijas** (agregar, dar de baja desde un mes, eliminar del todo) · **Deudas** en cuotas · **Adicionales**: gastos puntuales de un mes, con opción de repetir cada año |
| Ahorro | Varias metas, cada una con aporte mensual, objetivo y fecha opcionales: avance, cuándo llegas a este ritmo y cuánto necesitas al mes para llegar a tiempo. Aportes y retiros |
| Seguimiento (al abrir) | Uno por vez, y cada uno sale una sola vez: **cierre de mes** (resumen y sobrante al ahorro) → **revisión semanal** (cómo te fue la semana y un reto para la nueva) → **día de pago** (aparta el ahorro primero). Sin notificaciones: una PWA sin servidor no puede mandarlas |
| Tu semana | Racha 🔥 de días cumpliendo el límite diario y el reto de la semana con su avance |
| Mi plan | Proyección a 12 meses, reparto 50/30/20, dónde recortar (−20% en las categorías más altas) y pasos con botón para hacerlos |
| Anotar rápido | Gastos favoritos de un toque (Inicio y +), sugerencias de lo que se repite, frase escrita o dictada con el micrófono del teclado («5 lucas almuerzo») y autocompletado de descripciones. *No hay atajo de Siri: en iOS un atajo abre Safari, que guarda sus datos aparte de la app instalada* |
| Buscar | Gastos → 🔍 Buscar: texto (descripción, nota y categoría), rango de fechas, categoría, medio de pago y montos; total, promedio y por mes |
| Mis sueldos | Registro del sueldo de cada mes (pago, adelanto, fechas, bruto y descuentos opcionales) e historial; el registro reemplaza al sueldo base en ese mes |
| Privacidad | 👁️ ocultar montos; PIN con Face ID opcional (WebAuthn). El candado es de la interfaz: los datos siguen sin cifrar en el teléfono. El PIN vive en `gastos-app.v1.bloqueo`, fuera del estado, así que no viaja en los respaldos |
| Apple Pay automático | Una automatización de Atajos de iOS (disparador «Transacción») agrega cada compra a `iCloud Drive/Atajos/Gastos/applepay.txt` como `fecha;monto;comercio;tarjeta`. «📥 Importar compras de Apple Pay» lo lee, adivina la categoría por el comercio (aprende de lo anotado), deja revisar y guarda las claves en `importados` para no repetir. La guía para crear el atajo está en Ajustes |
| Buzón automático | Opcional: el atajo además crea un *issue* (`POST /repos/<usuario>/<buzón>/issues` con `title` = la misma línea) en un repo **privado**. Al abrir la app y al volver a ella, se leen los issues abiertos, se anotan las compras nuevas (sin categoría → «Otros» y marcadas «elige categoría») y se cierran. La llave (fine-grained, solo *Issues: read/write* en ese repo) vive en `gastos-app.v1.buzon`, fuera del estado y de los respaldos |
| Inicio (v3) | Corto por defecto: anotar, «Hoy puedes gastar», un consejo, gastos rápidos y últimos gastos. El resto va en «Ver más del mes»; en Ajustes → Personalizar inicio se elige qué se ve siempre (`config.seccionesInicio`). Guía «Tus primeros pasos» hasta completarla u ocultarla. Fuera del mes actual se muestra todo, con aviso «Volver a hoy» |
| Ajustes (⚙) | Índice de 8 grupos, cada uno en su pantalla: Tú y tu sueldo · Ahorro · Categorías y topes · Gastos rápidos · Personalizar inicio · Privacidad · Respaldo y datos · Avanzado |
| Pantallas vacías | Explican qué hacer y traen un botón (Análisis, Gastos, Cuentas fijas, categorías, gastos rápidos) |
| Ajustes (⚙) (detalle) | Sueldo, quincena, categorías y topes, respaldo, CSV para Excel |

**Disponible para el día a día = ingresos − cuentas fijas − cuotas − gastos adicionales − aportes a metas.**
Reglas que vienen de la planilla:
- La quincena es parte del mismo sueldo, no un ingreso extra. Solo se muestra como aviso.
- Las cuotas de una deuda aparecen solas cada mes y se apagan después de la última. Cuando
  una termina, su cuota se suma a la meta *principal* (se puede desactivar en Ajustes).
- Que una cuenta esté pagada depende del mes: marcarla pagada en diciembre no la deja pagada en enero.
- Una cuenta fija o una meta que se da de baja deja de contar desde el mes elegido, y el historial anterior no cambia.
- Una meta con objetivo deja de pedir aporte cuando se cumple, y el último mes pide solo lo que falta.

**Formato de datos:** versión 2. Un respaldo de la versión 1 (una sola meta en `config.meta`)
se convierte solo al cargarlo: queda como la meta «Ahorro mensual» con sus aportes.

## Archivos

`index.html` · `styles.css` · `calc.js` (todos los cálculos, sin DOM) · `app.js` (interfaz) ·
`sw.js` (sin internet) · `manifest.webmanifest` · `icons/` · `test/` (local, fuera del repo)

```bash
node test/calc.test.js      # pruebas de los cálculos (quedan solo en el PC: usan cifras reales)
```

Al publicar cambios, **subir `VERSION` en `sw.js`** (y `VERSION_APP` en `app.js`). El service
worker busca primero en la red, así que el iPhone toma la versión nueva al abrir la app con señal.

## Publicar en GitHub Pages

1. Crear un repo (por ejemplo `gastos`) y subir esta carpeta tal cual.
2. Settings → Pages → Deploy from a branch → `main` / root.
3. Queda en `https://<usuario>.github.io/gastos/`.

## Instalar en el iPhone

1. Abrir la URL en **Safari** (no en Chrome) → Compartir → **Agregar a inicio**.
2. Abrir la app desde el ícono → **Cargar mis datos** → Archivos → OneDrive → Escritorio →
   `gastos-app-mis-datos.json`. (Si OneDrive no aparece en Archivos: Archivos → Examinar → ⋯ → Editar → activar OneDrive.)

Los datos de la app instalada están separados de los de Safari. Si se borra la app, se
pierden: en Ajustes → **Guardar respaldo**, guardar el respaldo en OneDrive de vez en cuando
(el Inicio avisa si pasan 14 días sin hacerlo).

## Trampas

- Probar en un PC con `file://` sirve para la interfaz, pero el service worker solo se
  registra con https o en `localhost`.
- Chrome sin ventana no baja de ~500 px de ancho: para capturas en tamaño iPhone, poner la
  página dentro de un iframe de 390 px.
- Excel en español: el CSV va separado por `;` y con BOM, si no las tildes y las columnas se rompen.
