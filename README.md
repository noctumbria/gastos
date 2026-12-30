# Gastos: app personal para el iPhone

Reemplaza a la planilla «Gastos y Ahorro» (`proyectos/gastos/`). Es una app web instalable
(PWA): HTML + JS sin dependencias ni build. Se agrega a la pantalla de inicio del iPhone y funciona sin internet.

**Los datos viven solo en el teléfono** (localStorage de la app instalada). El código no trae
ningún dato personal, así que se puede alojar en un sitio público (GitHub Pages). Los datos
iniciales van aparte, en un archivo `.json` en OneDrive, y se cargan una vez desde la app.

## Qué hace (v4)

Desde la v4 la regla es **lo mínimo en pantalla**: tres pantallas, el botón + y «Más». No se abre
ninguna ventana sola.

| Pantalla | Para qué |
|---|---|
| Inicio | Cuánto puedes gastar hoy y cuánto queda en el mes · anotar con una frase («3 lucas bodega») o de un toque lo que se repite · los próximos 4 pagos · «Tu mes en simple» (sueldo − pagos − ahorro − gastos) |
| Pagos → Este mes | Lista única de fijos, cuotas y pagos de una vez, ordenada por vencimiento. El círculo marca pagado (con Deshacer); el nombre abre el monto real, la fecha y los meses anteriores. Lo que quedó sin marcar el mes pasado sigue apareciendo |
| Pagos → Mis cuotas | Por compra: cuántas llevas pagadas, cuánto falta en plata y en qué mes termina. Se agregan como «cuota 3 de 12» |
| + | Monto, en qué y categoría (se adivina por lo que escribes). Fecha, medio de pago, nota y «gasto rápido» van en «Más opciones» |
| Gastos | Total contra lo disponible, por día o por categoría (con límites y los últimos 6 meses) y un buscador en todos los meses |
| Más | Sueldo e historial · Ahorro · Límites por categoría · Gastos rápidos · Privacidad (PIN y Face ID) · Respaldo |

**Se quitó en la v4** (está en el historial de git, última versión v3.0.0): retos, racha, consejos, «Mi plan»,
ventanas al abrir, Inicio personalizable, filtros avanzados del buscador, importar Apple Pay y el buzón de GitHub.
Los datos de esas funciones no se borran del teléfono.

**Un pago sin marcar del mes anterior** solo se reclama si ese mes se marcó al menos uno, y nunca para una deuda
agregada después (`deudas[].creado`). El número de cuota sale del calendario; la del mes suma al marcarla.

**Disponible para el día a día = ingresos − cuentas fijas − cuotas − gastos adicionales − aportes a metas.**
Reglas que vienen de la planilla:
- La quincena es parte del mismo sueldo, no un ingreso extra. Solo se muestra como aviso.
- Las cuotas de una deuda aparecen solas cada mes y se apagan después de la última. Cuando
  una termina, su cuota se suma a la meta *principal* (se puede desactivar en Más → Ahorro).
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
pierden: en Más → Respaldo → **Guardar respaldo**, guardar el respaldo en OneDrive de vez en cuando
(el Inicio avisa si pasan 30 días sin hacerlo).

## Trampas

- Probar en un PC con `file://` sirve para la interfaz, pero el service worker solo se
  registra con https o en `localhost`.
- Chrome sin ventana no baja de ~500 px de ancho: para capturas en tamaño iPhone, poner la
  página dentro de un iframe de 390 px.
- Los campos se guardan con cada «input», nunca con «change»: en el iPhone tocar un botón no le quita el foco al campo.
- Excel en español: el CSV va separado por `;` y con BOM, si no las tildes y las columnas se rompen.
