/* Cálculos de la app de gastos. Sin DOM: se prueba con node (test/calc.test.js).
   Montos en pesos enteros. Meses como "AAAA-MM". Fechas como "AAAA-MM-DD". */
(function (root) {
  'use strict';

  const VERSION_DATOS = 2;

  // nombre, emoji, peso para repartir el disponible
  const CATEGORIAS_BASE = [
    ['Transporte', '🚌', 60], ['Comida fuera / delivery', '🍔', 70], ['Mercado extra', '🛒', 30],
    ['Salud y farmacia', '💊', 20], ['Cuidado personal', '🧴', 25], ['Salidas y entretención', '🎉', 70],
    ['Ropa y calzado', '👕', 30], ['Hogar', '🏠', 20], ['Suscripciones y apps', '📱', 10],
    ['Regalos', '🎁', 20], ['Imprevistos', '⚡', 40], ['Otros', '•', 20]
  ];
  const TIPOS_FIJO = ['Vivienda', 'Servicios básicos', 'Telecomunicaciones', 'Alimentación',
    'Transporte', 'Seguros', 'Suscripciones', 'Salud', 'Educación', 'Otros fijos'];
  const MEDIOS = ['Débito', 'Apple Pay (débito)', 'Crédito', 'Efectivo', 'Transferencia'];

  // ------------------------------------------------------------ fechas
  const pad = n => String(n).padStart(2, '0');
  const hoyISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const mesDe = fecha => fecha.slice(0, 7);
  const mesActual = (d = new Date()) => mesDe(hoyISO(d));
  function sumarMeses(mes, n) {
    let [a, m] = mes.split('-').map(Number);
    m += n; a += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    return `${a}-${pad(m)}`;
  }
  function mesesEntre(desde, hasta) {            // inclusive
    const [a1, m1] = desde.split('-').map(Number), [a2, m2] = hasta.split('-').map(Number);
    return (a2 - a1) * 12 + (m2 - m1) + 1;
  }
  function diasDelMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    return new Date(a, m, 0).getDate();
  }
  const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function nombreMes(mes, conAnio = true) {
    const [a, m] = mes.split('-').map(Number);
    const n = NOMBRES_MES[m - 1];
    return (n[0].toUpperCase() + n.slice(1)) + (conAnio ? ' ' + a : '');
  }

  // ------------------------------------------------------------ estado
  let _sec = 0;
  const nuevoId = () => Date.now().toString(36) + (++_sec).toString(36) + Math.random().toString(36).slice(2, 6);

  function estadoVacio(hoy = new Date()) {
    return {
      v: VERSION_DATOS,
      config: {
        nombre: '', sueldo: 0, quincena: 0, diaQuincena: 15, diaPago: 0, sumarCuotas: true, colchon: 3,
        inicio: mesActual(hoy), ultimoRespaldo: null, configurado: false
      },
      categorias: CATEGORIAS_BASE.map(([nombre, emoji]) => ({ id: nuevoId(), nombre, emoji, tope: 0 })),
      fijos: [], deudas: [], adicionales: [], pagos: {}, movs: [], ingresos: {}, metas: [], aportes: [],
      retos: [], seguimiento: { revision: null, cierre: null, avisoPago: null },
      sueldos: {}, favoritos: [], importados: []
    };
  }

  /** v1 tenía una sola meta mensual (config.meta) y lo apartado por mes en `ahorro`. */
  function migrarV1(s, e) {
    const ah = e.ahorro || {}, cfg = e.config || {};
    const meses = Object.keys(ah).filter(m => ah[m] > 0);
    if (cfg.meta > 0 || cfg.ahorroInicial > 0 || meses.length) {
      const m = { id: nuevoId(), nombre: 'Ahorro mensual', emoji: '🐷', objetivo: 0, aporte: cfg.meta || 0,
        saldoInicial: cfg.ahorroInicial || 0, fecha: null, desde: s.config.inicio, hasta: null, principal: true };
      s.metas.push(m);
      meses.sort().forEach(mes => s.aportes.push({ id: nuevoId(), meta: m.id, fecha: mes + '-01', monto: ah[mes], nota: '' }));
    }
    delete s.ahorro; delete s.config.meta; delete s.config.ahorroInicial;
    s.config.configurado = true;
  }

  /** Completa campos faltantes y migra versiones viejas. Lanza Error si no es un respaldo válido. */
  function normalizar(e) {
    if (!e || typeof e !== 'object' || !e.config || !Array.isArray(e.categorias))
      throw new Error('El archivo no es un respaldo de esta app.');
    if (e.v > VERSION_DATOS) throw new Error('El respaldo es de una versión más nueva de la app.');
    const base = estadoVacio();
    const s = Object.assign({}, base, e);
    s.config = Object.assign({}, base.config, e.config);
    for (const k of ['fijos', 'deudas', 'movs', 'adicionales', 'metas', 'aportes', 'retos', 'favoritos']) s[k] = Array.isArray(e[k]) ? e[k] : [];
    s.sueldos = e.sueldos && typeof e.sueldos === 'object' ? e.sueldos : {};
    s.importados = Array.isArray(e.importados) ? e.importados.slice(-3000) : [];
    s.seguimiento = Object.assign({}, base.seguimiento, e.seguimiento || {});
    for (const k of ['pagos', 'ingresos']) s[k] = e[k] && typeof e[k] === 'object' ? e[k] : {};
    s.favoritos.forEach(f => { f.id = f.id || nuevoId(); f.monto = Math.round(Number(f.monto) || 0); });
    if (!e.v || e.v < 2) migrarV1(s, e);
    s.v = VERSION_DATOS;
    s.categorias.forEach(c => { c.id = c.id || nuevoId(); c.tope = Number(c.tope) || 0; c.emoji = c.emoji || '•'; });
    s.fijos.forEach(f => { f.id = f.id || nuevoId(); f.desde = f.desde || s.config.inicio; f.hasta = f.hasta || null; });
    s.deudas.forEach(d => { d.id = d.id || nuevoId(); d.inicio = d.inicio || null; d.fin = d.fin || null; });
    s.adicionales.forEach(a => { a.id = a.id || nuevoId(); a.monto = Math.round(Number(a.monto) || 0); });
    s.metas.forEach(m => {
      m.id = m.id || nuevoId(); m.emoji = m.emoji || '🎯';
      for (const k of ['objetivo', 'aporte', 'saldoInicial']) m[k] = Math.round(Number(m[k]) || 0);
      m.desde = m.desde || s.config.inicio; m.hasta = m.hasta || null; m.fecha = m.fecha || null; m.principal = !!m.principal;
    });
    s.aportes.forEach(a => { a.id = a.id || nuevoId(); a.monto = Math.round(Number(a.monto) || 0); });
    s.movs.forEach(m => { m.id = m.id || nuevoId(); m.monto = Math.round(Number(m.monto) || 0); });
    return s;
  }

  // ------------------------------------------------------------ cuentas del mes
  const vigente = (desde, hasta, mes) => (!desde || mes >= desde) && (!hasta || mes <= hasta);

  /** Cuentas fijas + cuotas vigentes + gastos adicionales del mes, con su estado de pago. */
  function cuentasMes(s, mes) {
    const pagos = s.pagos[mes] || {};
    const fijos = s.fijos.filter(f => vigente(f.desde, f.hasta, mes))
      .map(f => ({ key: 'f:' + f.id, ref: f, clase: 'fijo', nombre: f.nombre, tipo: f.tipo, plan: f.monto, dia: f.dia || null }));
    const cuotas = s.deudas.filter(d => vigente(d.inicio, d.fin, mes))
      .map(d => ({ key: 'd:' + d.id, ref: d, clase: 'cuota', nombre: d.nombre, tipo: 'Cuota', plan: d.cuota, dia: d.dia || null }));
    const adic = s.adicionales.filter(a => a.mes === mes)
      .map(a => ({ key: 'a:' + a.id, ref: a, clase: 'adicional', nombre: a.nombre, tipo: 'Gasto adicional', plan: a.monto, dia: null }));
    return fijos.concat(cuotas, adic).map(c => {
      const p = pagos[c.key] || null;
      return Object.assign(c, { esCuota: c.clase === 'cuota', pago: p, monto: p && p.monto != null ? p.monto : c.plan });
    });
  }

  /** Cuotas de deudas que terminaron antes de este mes (dentro del período de la app). */
  function cuotasLiberadas(s, mes) {
    return s.deudas.filter(d => d.fin && d.fin < mes && d.fin >= s.config.inicio);
  }

  // ------------------------------------------------------------ ahorro
  /** Saldo de una meta: inicial + aportes (− retiros) con fecha anterior a `antesDe` (o todos). */
  function saldoMeta(s, m, antesDe) {
    return m.saldoInicial + s.aportes.filter(a => a.meta === m.id && (!antesDe || a.fecha < antesDe))
      .reduce((t, a) => t + a.monto, 0);
  }

  /** Lo que corresponde apartar en el mes para cada meta. */
  function detalleMetas(s, mes) {
    const items = s.metas.filter(m => vigente(m.desde, m.hasta, mes)).map(m => {
      const saldo = saldoMeta(s, m, mes + '-01');
      const falta = m.objetivo > 0 ? Math.max(0, m.objetivo - saldo) : Infinity;
      return { meta: m, completa: falta === 0, monto: Math.min(m.aporte, falta), extra: 0 };
    });
    if (s.config.sumarCuotas) {
      const lib = cuotasLiberadas(s, mes).reduce((t, d) => t + d.cuota, 0);
      const p = items.find(i => i.meta.principal && !i.completa) || items.find(i => !i.completa);
      if (lib && p) { p.extra = lib; p.monto += lib; }
    }
    return items;
  }
  const metaMes = (s, mes) => detalleMetas(s, mes).reduce((t, i) => t + i.monto, 0);
  const aportesMes = (s, mes, metaId) => s.aportes
    .filter(a => mesDe(a.fecha) === mes && (!metaId || a.meta === metaId)).reduce((t, a) => t + a.monto, 0);

  function resumenAhorro(s, mes, hoy = new Date()) {
    const ref = mesActual(hoy) > mes ? mesActual(hoy) : mes;
    const det = detalleMetas(s, mes);
    const metas = s.metas.map(m => {
      const saldo = saldoMeta(s, m);
      const falta = m.objetivo > 0 ? Math.max(0, m.objetivo - saldo) : null;
      const d = det.find(i => i.meta === m);
      const r = { meta: m, saldo, falta, pct: m.objetivo > 0 ? Math.min(1, saldo / m.objetivo) : null,
        activa: vigente(m.desde, m.hasta, mes), delMes: d ? d.monto : 0, extra: d ? d.extra : 0,
        aportadoMes: aportesMes(s, mes, m.id), llegaEn: null, necesario: null };
      if (falta > 0 && m.aporte > 0) r.llegaEn = sumarMeses(ref, Math.ceil(falta / m.aporte) - 1);
      if (falta > 0 && m.fecha) {
        const n = m.fecha >= ref ? mesesEntre(ref, m.fecha) : 0;
        r.necesario = n > 0 ? Math.ceil(falta / n) : falta;
      }
      return r;
    });
    const filas = [];
    for (let m = s.config.inicio; m <= mes; m = sumarMeses(m, 1)) {
      const hay = s.aportes.some(a => mesDe(a.fecha) === m);
      filas.push({ mes: m, meta: metaMes(s, m), apartado: hay ? aportesMes(s, m) : null });
    }
    const reg = filas.filter(f => f.apartado != null);
    return {
      metas, total: metas.reduce((t, x) => t + x.saldo, 0), filas: filas.reverse(),
      cumplidos: reg.filter(f => f.apartado >= f.meta).length, registrados: reg.length,
      movimientos: s.aportes.filter(a => mesDe(a.fecha) === mes).sort((a, b) => b.fecha.localeCompare(a.fecha))
    };
  }

  // ------------------------------------------------------------ resumen del mes
  function ingresosMes(s, mes) {
    const im = s.ingresos[mes] || {}, reg = (s.sueldos || {})[mes];
    const sueldo = reg && reg.liquido != null ? reg.liquido : im.sueldo != null ? im.sueldo : s.config.sueldo;
    const extras = (im.extras || []).reduce((t, x) => t + x.monto, 0);
    return { sueldo, extras, total: sueldo + extras, lista: im.extras || [], registro: reg || null, recibido: !!(reg && reg.fecha) };
  }

  const movsMes = (s, mes) => s.movs.filter(m => mesDe(m.fecha) === mes)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));

  /** Todo lo que muestra el Inicio para un mes. `hoy` se inyecta para poder probarlo. */
  function resumenMes(s, mes, hoy = new Date()) {
    const ing = ingresosMes(s, mes);
    const cuentas = cuentasMes(s, mes);
    const suma = cl => cuentas.filter(c => c.clase === cl).reduce((t, c) => t + c.monto, 0);
    const totalCuentas = cuentas.reduce((t, c) => t + c.monto, 0);
    const pagadas = cuentas.filter(c => c.pago);
    const metas = detalleMetas(s, mes);
    const meta = metas.reduce((t, i) => t + i.monto, 0);
    const disponible = ing.total - totalCuentas - meta;          // para el día a día
    const movs = movsMes(s, mes);
    const gastado = movs.reduce((t, m) => t + m.monto, 0);
    const restante = disponible - gastado;

    const porCat = s.categorias.map(c => {
      const g = movs.filter(m => m.cat === c.id).reduce((t, m) => t + m.monto, 0);
      return { cat: c, gastado: g, tope: c.tope, pct: c.tope > 0 ? g / c.tope : (g > 0 ? Infinity : 0) };
    });
    const sinCat = movs.filter(m => !s.categorias.some(c => c.id === m.cat)).reduce((t, m) => t + m.monto, 0);
    if (sinCat) porCat.push({ cat: { id: '', nombre: 'Sin categoría', emoji: '?' }, gastado: sinCat, tope: 0, pct: Infinity });

    const hoyS = hoyISO(hoy), mesHoy = mesDe(hoyS);
    let estado = 'pasado', diasRestantes = 0;
    if (mes === mesHoy) { estado = 'actual'; diasRestantes = diasDelMes(mes) - Number(hoyS.slice(8)) + 1; }
    else if (mes > mesHoy) { estado = 'futuro'; diasRestantes = diasDelMes(mes); }
    const porDia = diasRestantes > 0 ? Math.floor(Math.max(restante, 0) / diasRestantes) : 0;
    // límite de hoy: lo que queda (sumando lo ya gastado hoy) repartido en los días que faltan, incluido hoy
    const gastadoHoy = estado === 'actual' ? movs.filter(m => m.fecha === hoyS).reduce((t, m) => t + m.monto, 0) : 0;
    const presupuestoHoy = estado === 'actual' ? Math.floor(Math.max(0, restante + gastadoHoy) / diasRestantes) : 0;
    const hayAportes = s.aportes.some(a => mesDe(a.fecha) === mes);

    return {
      mes, estado, ingresos: ing, cuentas,
      totalFijos: suma('fijo'), totalCuotas: suma('cuota'), totalAdicionales: suma('adicional'), totalCuentas,
      pagadas: pagadas.length, pendientes: cuentas.length - pagadas.length,
      montoPendiente: cuentas.filter(c => !c.pago).reduce((t, c) => t + c.monto, 0),
      metas, meta, apartado: hayAportes ? aportesMes(s, mes) : null,
      disponible, gastado, restante, diasRestantes, porDia, porCat, gastadoHoy, presupuestoHoy, quedaHoy: presupuestoHoy - gastadoHoy,
      totalTopes: s.categorias.reduce((t, c) => t + c.tope, 0)
    };
  }

  /** Detalle para la pestaña Análisis de Gastos. */
  function analisisMes(s, mes, hoy = new Date()) {
    const movs = movsMes(s, mes), prev = movsMes(s, sumarMeses(mes, -1));
    const total = movs.reduce((t, m) => t + m.monto, 0), totalPrev = prev.reduce((t, m) => t + m.monto, 0);
    const sumaPor = (lista, f) => lista.reduce((o, m) => { const k = f(m); o[k] = (o[k] || 0) + m.monto; return o; }, {});
    const gCat = sumaPor(movs, m => m.cat), gCatPrev = sumaPor(prev, m => m.cat), nCat = {};
    movs.forEach(m => { nCat[m.cat] = (nCat[m.cat] || 0) + 1; });
    const porCat = s.categorias.map(c => ({ cat: c, gastado: gCat[c.id] || 0, prev: gCatPrev[c.id] || 0, n: nCat[c.id] || 0, tope: c.tope }))
      .filter(x => x.gastado || x.prev).sort((a, b) => b.gastado - a.gastado);
    const gMed = sumaPor(movs, m => m.medio || 'Sin medio');
    const porMedio = Object.keys(gMed).map(k => ({ medio: k, gastado: gMed[k] })).sort((a, b) => b.gastado - a.gastado);
    const hoyS = hoyISO(hoy);
    const dias = mes === mesDe(hoyS) ? Number(hoyS.slice(8)) : (mes < mesDe(hoyS) ? diasDelMes(mes) : 0);
    const historial = [];
    for (let i = 5; i >= 0; i--) {
      const m = sumarMeses(mes, -i), r = resumenMes(s, m, hoy);
      historial.push({ mes: m, ingresos: r.ingresos.total, cuentas: r.totalCuentas, variable: r.gastado,
        ahorro: r.apartado || 0, disponible: r.disponible });
    }
    return {
      total, totalPrev, n: movs.length, porCat, porMedio, top: movs.slice().sort((a, b) => b.monto - a.monto).slice(0, 5),
      promedioDiario: dias ? Math.round(total / dias) : 0, dias, historial
    };
  }

  // ------------------------------------------------------------ consejos para ahorrar
  /** Mensajes del asistente para el Inicio, del más importante al menos. Cada uno: {id, emoji, titulo, texto, accion?}. */
  function consejos(s, mes, hoy = new Date()) {
    const r = resumenMes(s, mes, hoy), out = [];
    const activas = s.metas.filter(m => vigente(m.desde, m.hasta, mes));
    const total = s.metas.reduce((t, m) => t + saldoMeta(s, m), 0);
    const ap = r.apartado || 0;
    if (r.estado === 'pasado') {
      if (r.restante > 0 && activas.length) out.push({ id: 'sobrante', emoji: '🎁', titulo: `Te sobraron ${fmtCLP(r.restante)} en ${nombreMes(mes, false).toLowerCase()}`,
        texto: 'Si todavía los tienes, pásalos a tu ahorro: es plata que ya no necesitaste.', accion: { act: 'pasar-sobrante', label: 'Pasarlos a mi ahorro', monto: r.restante } });
      return out;
    }
    if (r.estado === 'futuro') return out;
    const dia = Number(hoyISO(hoy).slice(8)), dm = diasDelMes(mes);
    if (!s.metas.some(m => !m.hasta)) {
      const sug = Math.max(10000, Math.round(r.ingresos.total * 0.05 / 5000) * 5000);
      out.push({ id: 'sin-meta', emoji: '🌱', titulo: 'Empecemos tu ahorro',
        texto: `Crea una meta, aunque sea chica. Con ${fmtCLP(sug)} al mes, en un año juntas ${fmtCLP(sug * 12)}. Lo importante es partir.`,
        accion: { act: 'nueva-meta', label: 'Crear mi primera meta' } });
    } else if (r.meta > 0 && ap < r.meta) {
      out.push({ id: 'pagate', emoji: '💪', titulo: `Págate primero: aparta ${fmtCLP(r.meta - ap)}`,
        texto: ap > 0 ? `Ya llevas ${fmtCLP(ap)} este mes. Termina de apartarlo antes de gastar en otra cosa.`
          : 'Apártalo apenas te paguen, en otra cuenta, antes de gastar. Lo que no ves, no lo gastas.',
        accion: { act: 'aportar', label: 'Ya lo aparté' } });
    } else if (r.meta > 0) {
      out.push({ id: 'meta-ok', emoji: '🎉', titulo: '¡Tu ahorro del mes está listo!', texto: `Apartaste ${fmtCLP(ap)} este mes y llevas ${fmtCLP(total)} ahorrados en total. Así se hace.` });
    }
    if (r.restante < 0) {
      out.push({ id: 'pasado', emoji: '🧯', titulo: 'Este mes te pasaste', texto: `Vas ${fmtCLP(-r.restante)} sobre lo disponible. Para no tocar tu ahorro, intenta tener días sin gastos lo que queda del mes.` });
    } else if (r.disponible > 0 && dia >= 3 && r.gastado > r.disponible * (dia / dm) * 1.15) {
      out.push({ id: 'ritmo', emoji: '🐢', titulo: 'Vas un poco rápido',
        texto: `Llevas el ${Math.round(r.gastado / r.disponible * 100)}% de tu plata del mes y van el ${Math.round(dia / dm * 100)}% de los días. Si gastas hasta ${fmtCLP(r.porDia)} al día, llegas bien.` });
    }
    const sobre = r.porCat.filter(x => x.tope > 0 && x.gastado > x.tope).sort((a, b) => (b.gastado - b.tope) - (a.gastado - a.tope));
    if (sobre.length) out.push({ id: 'tope', emoji: '⚠️', titulo: `${sobre[0].cat.nombre} pasó su tope`,
      texto: `Vas ${fmtCLP(sobre[0].gastado - sobre[0].tope)} sobre lo que te propusiste${sobre.length > 1 ? ` (y ${sobre.length - 1} categoría${sobre.length > 2 ? 's' : ''} más)` : ''}. ¿Le bajamos un poco esta semana?` });
    const chicos = movsMes(s, mes).filter(m => m.monto <= 5000);
    if (chicos.length >= 5) {
      const tc = chicos.reduce((t, m) => t + m.monto, 0);
      out.push({ id: 'hormiga', emoji: '🐜', titulo: `Gastos hormiga: ${fmtCLP(tc)}`,
        texto: `${chicos.length} gastos de menos de $5.000 este mes. Parecen poco, pero a este ritmo son unos ${fmtCLP(Math.round(tc / dia * 365 / 1000) * 1000)} al año.` });
    }
    const conGasto = new Set(movsMes(s, mes).map(m => m.fecha)).size;
    const sinGasto = dia - [...new Set(movsMes(s, mes).map(m => m.fecha))].filter(f => f <= hoyISO(hoy)).length;
    if (conGasto && sinGasto >= 2) out.push({ id: 'sin-gastos', emoji: '⭐', titulo: `${sinGasto} días sin gastar este mes`, texto: 'Cada día sin gastos es plata que se queda contigo. ¡Sigue así!' });
    if (r.restante > 0 && dia >= 7 && r.gastado > 0) {
      const proy = Math.round((r.disponible - r.gastado / dia * dm) / 1000) * 1000;
      if (proy >= 10000) out.push({ id: 'proyeccion', emoji: '📈', titulo: `Si sigues así, te sobran ${fmtCLP(proy)}`, texto: 'A fin de mes pásalos a tu ahorro y avanzas más rápido.' });
    }
    return out;
  }

  // ------------------------------------------------------------ seguimiento: límite diario, racha, retos
  function sumarDias(fecha, n) {
    const d = new Date(fecha + 'T12:00:00'); d.setDate(d.getDate() + n); return hoyISO(d);
  }
  /** Lunes de la semana de una fecha. */
  function lunesDe(fecha) {
    const d = new Date(fecha + 'T12:00:00'); const w = (d.getDay() + 6) % 7; return sumarDias(fecha, -w);
  }

  /** Día a día del mes hasta `hastaDia`: límite que tenía cada día (como lo calcula el Inicio) y si se cumplió. */
  function cumplimientoDias(s, mes, hastaDia) {
    const r = resumenMes(s, mes, new Date(0));
    const dm = diasDelMes(mes), porFecha = {};
    movsMes(s, mes).forEach(m => { porFecha[m.fecha] = (porFecha[m.fecha] || 0) + m.monto; });
    const out = []; let acum = 0;
    for (let d = 1; d <= Math.min(hastaDia, dm); d++) {
      const f = `${mes}-${pad(d)}`, g = porFecha[f] || 0;
      const limite = Math.floor(Math.max(0, r.disponible - acum) / (dm - d + 1));
      out.push({ fecha: f, gastado: g, limite, ok: g <= limite });
      acum += g;
    }
    return out;
  }
  /** Días seguidos (hasta ayer) cumpliendo el límite diario. Solo cuenta desde que hay gastos anotados. */
  function racha(s, hoy = new Date()) {
    if (!s.movs.length) return 0;
    const primero = s.movs.reduce((a, m) => m.fecha < a ? m.fecha : a, '9999');
    let f = sumarDias(hoyISO(hoy), -1), n = 0, cache = {};
    while (f >= primero && mesDe(f) >= s.config.inicio) {
      const mes = mesDe(f);
      cache[mes] = cache[mes] || cumplimientoDias(s, mes, 31);
      const d = cache[mes][Number(f.slice(8)) - 1];
      if (!d || !d.ok) break;
      n++; f = sumarDias(f, -1);
    }
    return n;
  }
  function diasDeSemana(lunes) { return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)); }
  function cumplimientoSemana(s, lunes, hoy = new Date()) {
    const hoyS = hoyISO(hoy), cache = {};
    return diasDeSemana(lunes).filter(f => f <= hoyS).map(f => {
      const mes = mesDe(f);
      cache[mes] = cache[mes] || cumplimientoDias(s, mes, 31);
      return cache[mes][Number(f.slice(8)) - 1];
    });
  }

  /** Resumen de una semana (lunes a domingo). */
  function resumenSemana(s, lunes, hoy = new Date()) {
    const dias = diasDeSemana(lunes), fin = dias[6];
    const movs = s.movs.filter(m => m.fecha >= lunes && m.fecha <= fin);
    const gastado = movs.reduce((t, m) => t + m.monto, 0);
    const dc = cumplimientoSemana(s, lunes, hoy);
    const porCat = {};
    movs.forEach(m => { porCat[m.cat] = (porCat[m.cat] || 0) + m.monto; });
    const top = Object.keys(porCat).sort((a, b) => porCat[b] - porCat[a])[0];
    const conGasto = new Set(movs.map(m => m.fecha));
    return {
      lunes, fin, gastado, n: movs.length, limite: dc.reduce((t, d) => t + d.limite, 0),
      diasOk: dc.filter(d => d.ok).length, diasContados: dc.length,
      sinGasto: dc.filter(d => !conGasto.has(d.fecha)).length,
      topCat: top ? { cat: s.categorias.find(c => c.id === top) || { nombre: 'Sin categoría', emoji: '?' }, gastado: porCat[top] } : null,
      chicos: movs.filter(m => m.monto <= 5000).length
    };
  }

  /** Retos posibles para la semana que parte el `lunes`, según las 4 semanas anteriores. */
  function proponerRetos(s, lunes) {
    const out = [], desde = sumarDias(lunes, -28);
    const prev = s.movs.filter(m => m.fecha >= desde && m.fecha < lunes);
    const porCat = {};
    prev.forEach(m => { porCat[m.cat] = (porCat[m.cat] || 0) + m.monto; });
    const cats = Object.keys(porCat).map(id => ({ cat: s.categorias.find(c => c.id === id), sem: porCat[id] / 4 }))
      .filter(x => x.cat && x.sem >= 5000).sort((a, b) => b.sem - a.sem);
    if (cats[0]) {
      const monto = Math.max(1000, Math.round(cats[0].sem * 0.8 / 1000) * 1000);
      out.push({ tipo: 'cat', cat: cats[0].cat.id, monto, titulo: `Máximo ${fmtCLP(monto)} en ${cats[0].cat.nombre}`,
        detalle: `Sueles gastar unos ${fmtCLP(Math.round(cats[0].sem / 1000) * 1000)} a la semana: es un 20% menos.` });
    }
    const pas = resumenSemana(s, sumarDias(lunes, -7), new Date(sumarDias(lunes, -1) + 'T23:00:00'));
    const n = pas.sinGasto >= 2 ? 3 : 2;
    out.push({ tipo: 'sin-gasto', n, titulo: `${n} días sin gastar`, detalle: 'Días en que no gastas nada del día a día. Cocinar en casa y no pasar por el kiosco ayuda.' });
    out.push({ tipo: 'limite', n: 5, titulo: 'Cumplir tu límite diario 5 de 7 días', detalle: 'El límite es el «Hoy puedes gastar» del Inicio.' });
    if (pas.chicos >= 3) {
      const m = Math.max(1, pas.chicos - 2);
      out.push({ tipo: 'hormiga', n: m, titulo: `Máximo ${m} gasto${m > 1 ? 's' : ''} hormiga`, detalle: `La semana pasada tuviste ${pas.chicos} gastos de menos de $5.000.` });
    }
    return out;
  }

  /** Avance de un reto. `estado`: 'en-curso' | 'cumplido' | 'fallado'. */
  function evaluarReto(s, reto, hoy = new Date()) {
    const hoyS = hoyISO(hoy), fin = sumarDias(reto.semana, 6), terminado = hoyS > fin;
    const sem = resumenSemana(s, reto.semana, hoy);
    let valor, objetivo = reto.n, ok, texto, pctAvance;
    if (reto.tipo === 'cat') {
      valor = s.movs.filter(m => m.cat === reto.cat && m.fecha >= reto.semana && m.fecha <= fin).reduce((t, m) => t + m.monto, 0);
      objetivo = reto.monto; ok = valor <= objetivo; pctAvance = objetivo ? valor / objetivo : 1;
      texto = `${fmtCLP(valor)} de ${fmtCLP(objetivo)}`;
      return { valor, objetivo, pct: Math.min(1, pctAvance), texto, terminado, estado: !ok ? 'fallado' : terminado ? 'cumplido' : 'en-curso', alerta: pctAvance >= 0.8 };
    }
    if (reto.tipo === 'hormiga') {
      valor = sem.chicos; ok = valor <= objetivo;
      return { valor, objetivo, pct: Math.min(1, objetivo ? valor / objetivo : 1), texto: `${valor} de máximo ${objetivo}`, terminado,
        estado: !ok ? 'fallado' : terminado ? 'cumplido' : 'en-curso', alerta: valor >= objetivo };
    }
    // retos por días: solo cuentan los días ya terminados (hasta ayer), salvo que la semana haya terminado
    const corte = terminado ? new Date(fin + 'T23:00:00') : new Date(sumarDias(hoyS, -1) + 'T23:00:00');
    const hecho = hoyS > reto.semana ? resumenSemana(s, reto.semana, corte) : { sinGasto: 0, diasOk: 0 };
    valor = reto.tipo === 'sin-gasto' ? hecho.sinGasto : hecho.diasOk;
    const restantes = terminado ? 0 : diasDeSemana(reto.semana).filter(f => f >= hoyS).length;
    const estado = valor >= objetivo ? 'cumplido' : (valor + restantes < objetivo || terminado) ? 'fallado' : 'en-curso';
    return { valor, objetivo, pct: Math.min(1, valor / objetivo), texto: `${Math.min(valor, objetivo)} de ${objetivo} días`, terminado, estado, alerta: false };
  }
  const retoDeSemana = (s, lunes) => s.retos.find(r => r.semana === lunes) || null;
  function rachaRetos(s, hoy = new Date()) {
    const lunesHoy = lunesDe(hoyISO(hoy));
    const pasados = s.retos.filter(r => r.semana < lunesHoy).sort((a, b) => b.semana.localeCompare(a.semana));
    let n = 0;
    for (const r of pasados) { if (evaluarReto(s, r, hoy).estado === 'cumplido') n++; else break; }
    return { racha: n, cumplidos: pasados.filter(r => evaluarReto(s, r, hoy).estado === 'cumplido').length, total: pasados.length };
  }

  /** Qué chequeo mostrar al abrir la app (uno a la vez): cierre de mes, revisión semanal o día de pago. */
  function chequeoPendiente(s, hoy = new Date()) {
    const hoyS = hoyISO(hoy), mes = mesDe(hoyS), seg = s.seguimiento || {};
    const ant = sumarMeses(mes, -1);
    const hayDatos = (desde, hasta) => s.movs.some(m => m.fecha >= desde && m.fecha <= hasta) || s.aportes.some(a => a.fecha >= desde && a.fecha <= hasta);
    if (ant >= s.config.inicio && (!seg.cierre || seg.cierre < ant) && hayDatos(ant + '-01', ant + '-31')) return { tipo: 'cierre', mes: ant };
    const lunes = lunesDe(hoyS), lunesAnt = sumarDias(lunes, -7);
    if ((!seg.revision || seg.revision < lunes) && (hayDatos(lunesAnt, sumarDias(lunes, -1)) || retoDeSemana(s, lunesAnt))) return { tipo: 'semana', lunes };
    const dia = Number(hoyS.slice(8)), dp = s.config.diaPago || 0;
    const ventana = dp === 0 || dp >= 25 ? dia <= 5 : dia >= dp && dia <= dp + 5;
    const r = resumenMes(s, mes, hoy);
    if (ventana && seg.avisoPago !== mes && r.meta > 0 && (r.apartado || 0) < r.meta) return { tipo: 'pago', mes, falta: r.meta - (r.apartado || 0) };
    return null;
  }

  /** Diagnóstico para «Mi plan»: promedio de los meses cerrados (hasta 3) o el plan del mes actual. */
  function diagnostico(s, hoy = new Date()) {
    const mes = mesActual(hoy);
    let meses = [];
    for (let m = sumarMeses(mes, -1); m >= s.config.inicio && meses.length < 3; m = sumarMeses(m, -1))
      if (s.movs.some(x => mesDe(x.fecha) === m)) meses.push(m);
    const base = meses.length ? 'real' : 'plan';
    if (!meses.length) meses = [mes];
    const prom = f => Math.round(meses.reduce((t, m) => t + f(resumenMes(s, m, hoy)), 0) / meses.length);
    const ingresos = prom(r => r.ingresos.total);
    const necesidades = prom(r => r.totalCuentas);
    const ahorro = base === 'real' ? prom(r => r.apartado || 0) : prom(r => r.meta);
    const variable = base === 'real' ? prom(r => r.gastado) : Math.max(0, ingresos - necesidades - ahorro);
    const pc = x => ingresos ? x / ingresos : 0;
    const catProm = s.categorias.map(c => ({ cat: c, prom: Math.round(meses.reduce((t, m) =>
      t + movsMes(s, m).filter(x => x.cat === c.id).reduce((a, x) => a + x.monto, 0), 0) / meses.length) }))
      .filter(x => x.prom > 0).sort((a, b) => b.prom - a.prom);
    const recortes = catProm.slice(0, 3).map(x => ({ cat: x.cat, prom: x.prom, ahorro: Math.round(x.prom * 0.2 / 1000) * 1000 }));
    const total = s.metas.reduce((t, m) => t + saldoMeta(s, m), 0);
    const r = resumenMes(s, mes, hoy);
    const tasaPlan = pc(r.meta);
    const u = s.config.ultimoRespaldo ? (hoy - new Date(s.config.ultimoRespaldo)) / 864e5 : Infinity;
    const pasos = [
      { ok: s.metas.some(m => !m.hasta), texto: 'Tener al menos una meta de ahorro', act: 'nueva-meta' },
      { ok: tasaPlan >= 0.1, texto: 'Apartar al menos el 10% del sueldo cada mes', act: 'ir-ahorro' },
      { ok: s.metas.some(m => /emergencia/i.test(m.nombre) && !m.hasta), texto: 'Armar un fondo de emergencia (3 meses de cuentas)', act: 'nueva-meta' },
      { ok: (r.apartado || 0) >= r.meta && r.meta > 0, texto: 'Apartar el ahorro de este mes', act: 'aportar' },
      { ok: r.totalTopes > 0 && r.totalTopes <= r.disponible, texto: 'Ponerle topes al día a día que te alcancen', act: 'ir-ajustes' },
      { ok: !!retoDeSemana(s, lunesDe(hoyISO(hoy))), texto: 'Tener un reto esta semana', act: 'revision' },
      { ok: tasaPlan >= 0.2, texto: 'Llegar al 20% de ahorro', act: 'ir-ahorro' },
      { ok: u < 14, texto: 'Respaldo de tus datos al día', act: 'ir-ajustes' }
    ];
    return { base, meses, ingresos, necesidades, variable, ahorro, pNec: pc(necesidades), pVar: pc(variable), pAho: pc(ahorro),
      recortes, total, aporteMes: r.meta, proyeccion12: total + r.meta * 12, pasos };
  }

  // ------------------------------------------------------------ sueldos
  /** Historial de sueldos mes a mes (del más reciente al más antiguo). */
  function historialSueldos(s, hasta) {
    const filas = [];
    for (let m = s.config.inicio; m <= hasta; m = sumarMeses(m, 1)) {
      const r = (s.sueldos || {})[m] || null, ing = ingresosMes(s, m);
      filas.push({ mes: m, registro: r, liquido: ing.sueldo, recibido: !!(r && r.fecha), esperado: s.config.sueldo,
        bruto: r && r.bruto || 0, descuentos: r && r.descuentos || 0, extras: ing.extras });
    }
    filas.forEach((f, i) => { const p = filas[i - 1]; f.dif = p && f.recibido && p.recibido ? f.liquido - p.liquido : null; });
    const anio = hasta.slice(0, 4), delAnio = filas.filter(f => f.mes.startsWith(anio) && f.recibido);
    return { filas: filas.reverse(), totalAnio: delAnio.reduce((t, f) => t + f.liquido + f.extras, 0), mesesAnio: delAnio.length, anio };
  }

  // ------------------------------------------------------------ buscar
  const normal = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  /** Filtra gastos. f = {q, desde, hasta (fechas), cat, medio, min, max}. */
  function buscarMovs(s, f) {
    const q = normal(f.q), nomCat = id => (s.categorias.find(c => c.id === id) || {}).nombre || '';
    const lista = s.movs.filter(m =>
      (!f.desde || m.fecha >= f.desde) && (!f.hasta || m.fecha <= f.hasta) &&
      (!f.cat || m.cat === f.cat) && (!f.medio || m.medio === f.medio) &&
      (!(f.min > 0) || m.monto >= f.min) && (!(f.max > 0) || m.monto <= f.max) &&
      (!q || q.split(/\s+/).every(p => normal(m.desc + ' ' + (m.nota || '') + ' ' + nomCat(m.cat)).includes(p)))
    ).sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));
    const total = lista.reduce((t, m) => t + m.monto, 0);
    const pc = {};
    lista.forEach(m => { pc[m.cat] = pc[m.cat] || { total: 0, n: 0 }; pc[m.cat].total += m.monto; pc[m.cat].n++; });
    const porCat = Object.keys(pc).map(id => ({ cat: s.categorias.find(c => c.id === id) || { id, nombre: 'Sin categoría', emoji: '?' }, ...pc[id] }))
      .sort((a, b) => b.total - a.total);
    const meses = new Set(lista.map(m => mesDe(m.fecha))).size;
    return { lista, total, n: lista.length, promedio: lista.length ? Math.round(total / lista.length) : 0,
      porMes: meses ? Math.round(total / meses) : 0, meses, porCat };
  }

  // ------------------------------------------------------------ anotar rápido
  const PALABRAS_CAT = {
    'Transporte': 'uber didi cabify taxi bip metro micro bencina combustible estacionamiento peaje colectivo bus pasaje copec shell aramco petrobras enex autopista tag movilidad',
    'Comida fuera / delivery': 'almuerzo comida cena desayuno once rappi pedidosya delivery sushi pizza completo cafe starbucks mcdonald mcdonalds burger hamburguesa restaurant restorant colacion empanada kfc dominos doggis juan maestro dunkin tarragona telepizza papa johns wendys subway sushi bar cafeteria',
    'Mercado extra': 'super supermercado lider jumbo unimarc tottus isabel feria verdura verduras pan almacen minimarket acuenta oxxo ok market express mayorista bodega kiosco quiosco negocio botilleria',
    'Salud y farmacia': 'farmacia remedio remedios cruz verde salcobrand ahumada doctor medico dentista examen consulta simi clinica',
    'Cuidado personal': 'peluqueria corte barberia perfume crema shampoo manicure',
    'Salidas y entretencion': 'cine carrete bar cerveza copete copas entrada concierto disco juego fiesta pub cinemark cineplanet hoyts puntoticket ticketmaster',
    'Ropa y calzado': 'ropa polera zapatillas zapatos pantalon chaqueta poleron calcetines zara bershka adidas nike',
    'Hogar': 'hogar casa sodimac easy limpieza detergente mueble ferreteria homecenter construmart',
    'Suscripciones y apps': 'netflix spotify disney hbo youtube icloud prime suscripcion app apple',
    'Regalos': 'regalo regalos cumpleanos',
    'Imprevistos': 'imprevisto multa reparacion arreglo'
  };
  const NUM_PAL = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
    once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100 };
  /** «gasté 5 lucas en almuerzo con débito» -> {monto: 5000, desc: 'Almuerzo', cat, medio}. Lo que no reconoce queda null. */
  function interpretarFrase(s, texto) {
    let t = normal(texto).replace(/\$/g, ' ');
    let monto = null;
    let m = t.match(/(\d[\d.]*)(?:,\d+)?\s*(mil|lucas?|k)?\b/);
    if (m) {
      let n = Number(m[1].replace(/\./g, ''));
      if (m[2] && n < 100000) n *= 1000;
      monto = n; t = t.replace(m[0], ' ');
    } else if ((m = t.match(/\b(media|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|cincuenta|cien)\s+(mil|lucas?|luca)\b/))) {
      monto = m[1] === 'media' ? 500 : NUM_PAL[m[1]] * 1000; t = t.replace(m[0], ' ');
    } else if ((m = t.match(/\b(media|una)\s+luca\b/))) {
      monto = m[1] === 'media' ? 500 : 1000; t = t.replace(m[0], ' ');
    }
    let medio = null;
    if (/\b(apple ?pay|con el (celular|telefono|reloj))\b/.test(t)) {
      medio = 'Apple Pay (débito)';
      t = t.replace(/(con|por|en)?\s*(el )?(apple ?pay|celular|telefono|reloj)(\s*(de |con )?(tarjeta de )?debito)?/, ' ');
    }
    const md = medio ? null : t.match(/\b(debito|credito|efectivo|transferencia)\b/);
    if (md) { medio = MEDIOS.find(x => normal(x) === md[1]); t = t.replace(new RegExp('(con|en|por)?\\s*(tarjeta( de)?)?\\s*' + md[1]), ' '); }
    t = t.replace(/\b(gaste|pague|compre|fueron|fue|son|pesos|peso|en|de|el|la|los|las|un|una|por|con|para|hoy|ayer)\b/g, ' ').replace(/\s+/g, ' ').trim();
    let cat = null, desc = t ? t[0].toUpperCase() + t.slice(1) : '';
    if (t) {
      // 1) un gasto anterior con la misma descripción
      const prev = s.movs.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).find(x => x.desc && normal(x.desc) === t)
        || s.movs.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).find(x => x.desc && t.includes(normal(x.desc)) && normal(x.desc).length >= 3);
      if (prev) { cat = prev.cat; medio = medio || prev.medio; desc = prev.desc; }
      // 2) palabras clave
      if (!cat) for (const [nom, pal] of Object.entries(PALABRAS_CAT)) {
        if (pal.split(' ').some(w => new RegExp('\\b' + w + '\\b').test(t))) {
          const c = s.categorias.find(x => normal(x.nombre) === normal(nom));
          if (c) { cat = c.id; break; }
        }
      }
      // 3) el nombre de una categoría
      if (!cat) { const c = s.categorias.find(x => t.includes(normal(x.nombre).split(/[ /]/)[0])); if (c) cat = c.id; }
    }
    return { monto, desc, cat, medio };
  }

  // ------------------------------------------------------------ compras de Apple Pay (archivo del atajo)
  const MESES_TXT = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
  /** «5990», «5.990», «$5.990,00», «CLP 5990.00», «1,234.50» -> pesos enteros (sin decimales). */
  function montoTexto(x) {
    let v = String(x || '').replace(/[^\d.,]/g, '');
    v = v.replace(/[.,]\d{1,2}$/, '');            // decimales
    v = v.replace(/[.,]/g, '');
    return v ? Number(v) : NaN;
  }
  /** «2026-12-09 10:14», «09-12-2026», «9/12/2026», «9 dic 2026, 10:14» -> «2026-12-09». */
  function fechaTexto(x) {
    const t = normal(x);
    let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = t.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${pad(m[2])}-${pad(m[1])}`;
    m = t.match(/(\d{1,2})\s*(?:de\s*)?([a-z]{3})[a-z]*\.?\s*(?:de\s*)?(\d{4})/);
    if (m && MESES_TXT[m[2]]) return `${m[3]}-${pad(MESES_TXT[m[2]])}-${pad(m[1])}`;
    return null;
  }
  const bonito = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/(^|[\s\-/.*])([a-zà-ÿ])/g, (a, b, c) => b + c.toUpperCase());
  /** Lee el archivo que llena el atajo: una compra por línea, «fecha;monto;comercio;tarjeta». */
  function leerComprasApplePay(texto) {
    return String(texto || '').replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const p = l.split(';').map(x => x.trim());
      if (p.length < 3) return null;
      const fecha = fechaTexto(p[0]), monto = montoTexto(p[1]);
      const tarjeta = p.length >= 4 ? p[p.length - 1] : '';
      const comercio = p.slice(2, p.length >= 4 ? p.length - 1 : p.length).join(';');
      if (!fecha || !(monto > 0) || !comercio) return null;
      return { fecha, monto, comercio, tarjeta, clave: `${fecha}|${monto}|${normal(comercio)}|${(p[0].match(/\d{1,2}:\d{2}/) || [''])[0]}` };
    }).filter(Boolean);
  }
  /** Compras nuevas (no importadas antes) con la categoría y el medio adivinados. */
  function candidatosApplePay(s, compras) {
    const ya = new Set(s.importados || []), vistas = new Set();
    const nuevas = [], repetidas = [];
    compras.forEach(c => {
      if (ya.has(c.clave) || vistas.has(c.clave)) return repetidas.push(c);
      vistas.add(c.clave);
      const desc = bonito(c.comercio);
      const prev = s.movs.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).find(m => m.desc && normal(m.desc) === normal(desc));
      let cat = prev ? prev.cat : null;
      if (!cat) cat = interpretarFrase(s, c.comercio).cat;
      const medio = /cr[eé]dit|cmr|visa\s*cr|master\s*cr/i.test(c.tarjeta) ? 'Crédito' : 'Apple Pay (débito)';
      nuevas.push(Object.assign({}, c, { desc: prev ? prev.desc : desc, cat: cat || '', medio, aprendida: !!prev }));
    });
    return { nuevas: nuevas.sort((a, b) => b.fecha.localeCompare(a.fecha)), repetidas: repetidas.length };
  }

  /** Gastos que se repiten (misma descripción, categoría y monto) en los últimos 90 días y que no son favoritos. */
  function sugerirRapidos(s, hoy = new Date()) {
    const desde = sumarDias(hoyISO(hoy), -90), g = {};
    s.movs.filter(m => m.fecha >= desde && m.desc).forEach(m => {
      const k = normal(m.desc) + '|' + m.cat + '|' + m.monto;
      g[k] = g[k] || { desc: m.desc, cat: m.cat, monto: m.monto, medio: m.medio, n: 0, ult: '' };
      g[k].n++; if (m.fecha > g[k].ult) { g[k].ult = m.fecha; g[k].medio = m.medio; }
    });
    const fav = new Set((s.favoritos || []).map(f => normal(f.desc) + '|' + f.cat + '|' + f.monto));
    return Object.keys(g).filter(k => g[k].n >= 2 && !fav.has(k)).map(k => g[k])
      .sort((a, b) => b.n - a.n || b.ult.localeCompare(a.ult)).slice(0, 6);
  }

  // ------------------------------------------------------------ deudas
  function estadoDeuda(d, mes) {
    const r = { cuotasRestantes: null, saldo: null, terminada: false, pagadas: null, total: null };
    if (d.fin) {
      r.terminada = mes > d.fin;
      r.cuotasRestantes = r.terminada ? 0 : mesesEntre(d.inicio && d.inicio > mes ? d.inicio : mes, d.fin);
      r.saldo = r.cuotasRestantes * d.cuota;
      if (d.inicio) {
        r.total = mesesEntre(d.inicio, d.fin);
        r.pagadas = r.total - r.cuotasRestantes;
      }
    }
    return r;
  }

  // ------------------------------------------------------------ topes sugeridos
  /** Reparte el 90% de lo disponible entre las categorías, según su peso (el 10% queda de colchón). */
  function sugerirTopes(s, disponible) {
    const peso = c => { const b = CATEGORIAS_BASE.find(x => x[0] === c.nombre); return b ? b[2] : 20; };
    const total = s.categorias.reduce((t, c) => t + peso(c), 0);
    const reparto = Math.max(0, disponible) * 0.9;
    const out = {};
    s.categorias.forEach(c => { out[c.id] = total ? Math.floor(reparto * peso(c) / total / 1000) * 1000 : 0; });
    return out;
  }

  // ------------------------------------------------------------ exportar
  function csvMovs(s, desde, hasta) {
    const cat = id => (s.categorias.find(c => c.id === id) || {}).nombre || '';
    const q = v => { v = String(v == null ? '' : v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const fecha = f => f.slice(8, 10) + '-' + f.slice(5, 7) + '-' + f.slice(0, 4);
    const filas = s.movs.filter(m => (!desde || mesDe(m.fecha) >= desde) && (!hasta || mesDe(m.fecha) <= hasta))
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map(m => [fecha(m.fecha), m.desc, cat(m.cat), m.monto, m.medio, m.nota].map(q).join(';'));
    return '﻿' + ['Fecha;Descripción;Categoría;Monto;Medio de pago;Nota'].concat(filas).join('\r\n') + '\r\n';
  }

  // ------------------------------------------------------------ formato
  const fmtCLP = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-CL');
  /** "15.000", "15000", "$15.000", "15 lucas" -> 15000. Devuelve NaN si no hay número. */
  function parseMonto(txt) {
    if (typeof txt === 'number') return Math.round(txt);
    const t = String(txt || '').toLowerCase();
    const mil = /\b(lucas?|mil|k)\b/.test(t);
    const d = t.replace(/[^\d]/g, '');
    if (!d) return NaN;
    return Number(d) * (mil ? 1000 : 1);
  }

  root.Calc = {
    VERSION_DATOS, CATEGORIAS_BASE, TIPOS_FIJO, MEDIOS,
    hoyISO, mesDe, mesActual, sumarMeses, mesesEntre, diasDelMes, nombreMes, nuevoId,
    estadoVacio, normalizar, cuentasMes, cuotasLiberadas, saldoMeta, detalleMetas, metaMes, aportesMes,
    ingresosMes, movsMes, resumenMes, analisisMes, consejos, sumarDias, lunesDe, cumplimientoDias, racha, resumenSemana,
    proponerRetos, evaluarReto, retoDeSemana, rachaRetos, chequeoPendiente, diagnostico,
    historialSueldos, buscarMovs, interpretarFrase, sugerirRapidos, normal, leerComprasApplePay, candidatosApplePay, montoTexto, fechaTexto, resumenAhorro, estadoDeuda, sugerirTopes, csvMovs, fmtCLP, parseMonto
  };
})(typeof window !== 'undefined' ? window : globalThis);
