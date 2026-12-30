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
  function sumarDias(fecha, n) {
    const [a, m, d] = fecha.split('-').map(Number);
    return hoyISO(new Date(a, m - 1, d + n));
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

  /** Avance de una deuda contando si la cuota de este mes ya está marcada como pagada. */
  function avanceDeuda(s, d, mes) {
    const e = estadoDeuda(d, mes), empezada = !d.inicio || d.inicio <= mes;
    const pagadaMes = empezada && !e.terminada && !!(s.pagos[mes] || {})['d:' + d.id];
    const k = pagadaMes ? 1 : 0;
    const restantes = e.cuotasRestantes == null ? null : e.cuotasRestantes - k;
    return { terminada: e.terminada, empezada, pagadaMes, total: e.total,
      numero: e.pagadas != null && empezada && !e.terminada ? e.pagadas + 1 : null,      // la cuota que toca este mes
      hechas: e.pagadas == null ? null : e.pagadas + k,
      restantes, saldo: restantes == null ? null : restantes * d.cuota };
  }

  // ------------------------------------------------------------ seguimiento de pagos
  /** pagada | vencida | hoy | pronto (7 días) | pendiente. Solo el mes en curso tiene vencidas. */
  function estadoPago(c, mes, hoy = new Date()) {
    if (c.pago) return { estado: 'pagada', faltan: null, dia: c.dia };
    if (!c.dia) return { estado: 'pendiente', faltan: null, dia: null };
    const dia = Math.min(c.dia, diasDelMes(mes));                   // «vence el 31» en un mes de 30
    if (mes !== mesActual(hoy)) return { estado: 'pendiente', faltan: null, dia };
    const faltan = dia - hoy.getDate();
    return { estado: faltan < 0 ? 'vencida' : faltan === 0 ? 'hoy' : faltan <= 7 ? 'pronto' : 'pendiente', faltan, dia };
  }
  /** Pagos sin marcar, primero los que vencen antes; los que no tienen día van al final. */
  const porPagar = (s, mes) => cuentasMes(s, mes).filter(c => !c.pago).sort((a, b) => (a.dia || 99) - (b.dia || 99));
  /** Lo que quedó sin marcar el mes anterior. Si ese mes no se marcó nada, no se estaba usando: no molesta. */
  function sinMarcarAntes(s, mes) {
    const prev = sumarMeses(mes, -1);
    if (prev < s.config.inicio || !Object.keys(s.pagos[prev] || {}).length) return { mes: prev, lista: [] };
    // una deuda que se agregó después (aunque ya fuera en la cuota 3) no se reclama hacia atrás
    return { mes: prev, lista: porPagar(s, prev).filter(c => !(c.ref.creado > prev)) };
  }
  /** Los últimos montos pagados de una cuenta, del más reciente al más antiguo. */
  const historialPago = (s, key, n = 6) => Object.keys(s.pagos).filter(m => (s.pagos[m] || {})[key]).sort().reverse().slice(0, n)
    .map(m => ({ mes: m, monto: s.pagos[m][key].monto, fecha: s.pagos[m][key].fecha }));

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
    hoyISO, mesDe, mesActual, sumarMeses, sumarDias, mesesEntre, diasDelMes, nombreMes, nuevoId,
    estadoVacio, normalizar, cuentasMes, cuotasLiberadas, saldoMeta, detalleMetas, metaMes, aportesMes,
    ingresosMes, movsMes, resumenMes, analisisMes, historialSueldos, buscarMovs, interpretarFrase, sugerirRapidos, normal,
    resumenAhorro, estadoDeuda, avanceDeuda, estadoPago, porPagar, sinMarcarAntes, historialPago,
    sugerirTopes, csvMovs, fmtCLP, parseMonto
  };
})(typeof window !== 'undefined' ? window : globalThis);
