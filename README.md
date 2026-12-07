# Gastos: app personal para el iPhone

Reemplaza a la planilla «Gastos y Ahorro» (`proyectos/gastos/`). Es una app web instalable
(PWA): HTML + JS sin dependencias ni build. Se agrega a la pantalla de inicio del iPhone y funciona sin internet.

**Los datos viven solo en el teléfono** (localStorage de la app instalada). El código no trae
ningún dato personal, así que se puede alojar en un sitio público (GitHub Pages). Los datos
iniciales van aparte, en un archivo `.json` en OneDrive, y se cargan una vez desde la app.

## Qué hace

| Pantalla | Para qué |
|---|---|
| Inicio | Cuánto te queda para el día a día y cuánto por día hasta fin de mes; cuentas por pagar; avance por categoría contra su tope |
| + | Anotar un gasto: monto, categoría, y opcionalmente descripción, fecha, medio de pago y nota |
| Gastos | Lista del mes agrupada por día, con filtro por categoría. Se toca un gasto para editarlo o borrarlo |
| Cuentas | Cuentas fijas del mes (se marcan pagadas con el monto real) y deudas en cuotas |
| Ahorro | Meta del mes, lo apartado de verdad, total ahorrado y fondo de emergencia |
| Ajustes (⚙) | Sueldo, quincena, meta, categorías y topes, respaldo, CSV para Excel |

**Disponible para el día a día = ingresos − cuentas fijas y cuotas − meta de ahorro.**
Las mismas reglas de la planilla:
- La quincena es parte del mismo sueldo, no un ingreso extra. Solo se muestra como aviso.
- Las cuotas de una deuda aparecen solas cada mes y se apagan después de la última. Cuando
  una termina, su cuota se suma a la meta de ahorro (se puede desactivar en Ajustes).
- Que una cuenta esté pagada depende del mes: marcarla pagada en diciembre no la deja pagada en enero.
- Una cuenta fija que se da de baja deja de cobrarse desde el mes elegido, y el historial anterior no cambia.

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
