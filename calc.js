/* Cálculos de la app de gastos. Sin DOM: se prueba con node (test/calc.test.js).
   Montos en pesos enteros. Meses como "AAAA-MM". Fechas como "AAAA-MM-DD". */
(function (root) {
  'use strict';

  const VERSION_DATOS = 1;

  const CATEGORIAS_BASE = [
    ['Transporte', '🚌'], ['Comida fuera / delivery', '🍔'], ['Mercado extra', '🛒'],
    ['Salud y farmacia', '💊'], ['Cuidado personal', '🧴'], ['Salidas y entretención', '🎉'],
    ['Ropa y calzado', '👕'], ['Hogar', '🏠'], ['Suscripciones y apps', '📱'],
    ['Regalos', '🎁'], ['Imprevistos', '⚡'], ['Otros', '•']
  ];
  const TIPOS_FIJO = ['Vivienda', 'Servicios básicos', 'Telecomunicaciones', 'Alimentación',
    'Transporte', 'Seguros', 'Suscripciones', 'Salud', 'Educación', 'Otros fijos'];
  const MEDIOS = ['Débito', 'Crédito', 'Efectivo', 'Transferencia'];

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
  function mesesEntre(desde, hasta) {            // inclusive; [] si desde > hasta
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
        sueldo: 0, quincena: 0, diaQuincena: 15, meta: 0, sumarCuotas: true,
        colchon: 3, inicio: mesActual(hoy), ahorroInicial: 0, ultimoRespaldo: null
      },
      categorias: CATEGORIAS_BASE.map(([nombre, emoji]) => ({ id: nuevoId(), nombre, emoji, tope: 0 })),
      fijos: [], deudas: [], pagos: {}, movs: [], ingresos: {}, ahorro: {}
    };
  }

  /** Completa campos faltantes y descarta lo que no sirve. Lanza Error si no es un respaldo válido. */
  function normalizar(e) {
    if (!e || typeof e !== 'object' || !e.config || !Array.isArray(e.categorias))
      throw new Error('El archivo no es un respaldo de esta app.');
    if (e.v > VERSION_DATOS) throw new Error('El respaldo es de una versión más nueva de la app.');
    const base = estadoVacio();
    const s = Object.assign({}, base, e);
    s.v = VERSION_DATOS;
    s.config = Object.assign({}, base.config, e.config);
    for (const k of ['fijos', 'deudas', 'movs']) s[k] = Array.isArray(e[k]) ? e[k] : [];
    for (const k of ['pagos', 'ingresos', 'ahorro']) s[k] = e[k] && typeof e[k] === 'object' ? e[k] : {};
    s.categorias.forEach(c => { c.id = c.id || nuevoId(); c.tope = Number(c.tope) || 0; c.emoji = c.emoji || '•'; });
    s.fijos.forEach(f => { f.id = f.id || nuevoId(); f.desde = f.desde || s.config.inicio; f.hasta = f.hasta || null; });
    s.deudas.forEach(d => { d.id = d.id || nuevoId(); d.inicio = d.inicio || null; d.fin = d.fin || null; });
    s.movs.forEach(m => { m.id = m.id || nuevoId(); m.monto = Math.round(Number(m.monto) || 0); });
    return s;
  }

  // ------------------------------------------------------------ cuentas del mes
  const vigente = (desde, hasta, mes) => (!desde || mes >= desde) && (!hasta || mes <= hasta);

  /** Fijos del hogar + cuotas de deudas vigentes en el mes, con su estado de pago. */
  function cuentasMes(s, mes) {
    const pagos = s.pagos[mes] || {};
    const fijos = s.fijos.filter(f => vigente(f.desde, f.hasta, mes))
      .map(f => ({ key: 'f:' + f.id, ref: f, esCuota: false, nombre: f.nombre, tipo: f.tipo, plan: f.monto, dia: f.dia || null }));
    const cuotas = s.deudas.filter(d => vigente(d.inicio, d.fin, mes))
      .map(d => ({ key: 'd:' + d.id, ref: d, esCuota: true, nombre: d.nombre, tipo: 'Deudas y cuotas', plan: d.cuota, dia: d.dia || null }));
    return fijos.concat(cuotas).map(c => {
      const p = pagos[c.key] || null;
      return Object.assign(c, { pago: p, monto: p && p.monto != null ? p.monto : c.plan });
    });
  }

  /** Cuotas de deudas que terminaron antes de este mes (dentro del período de la app). */
  function cuotasLiberadas(s, mes) {
    return s.deudas.filter(d => d.fin && d.fin < mes && d.fin >= s.config.inicio);
  }

  function metaMes(s, mes) {
    const extra = s.config.sumarCuotas ? cuotasLiberadas(s, mes).reduce((t, d) => t + d.cuota, 0) : 0;
    return s.config.meta + extra;
  }

  function ingresosMes(s, mes) {
    const im = s.ingresos[mes] || {};
    const sueldo = im.sueldo != null ? im.sueldo : s.config.sueldo;
    const extras = (im.extras || []).reduce((t, x) => t + x.monto, 0);
    return { sueldo, extras, total: sueldo + extras, lista: im.extras || [] };
  }

  const movsMes = (s, mes) => s.movs.filter(m => mesDe(m.fecha) === mes)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));

  /** Todo lo que muestra el Inicio para un mes. `hoy` se inyecta para poder probarlo. */
  function resumenMes(s, mes, hoy = new Date()) {
    const ing = ingresosMes(s, mes);
    const cuentas = cuentasMes(s, mes);
    const totalFijos = cuentas.reduce((t, c) => t + c.monto, 0);
    const totalCuotas = cuentas.filter(c => c.esCuota).reduce((t, c) => t + c.monto, 0);
    const pagadas = cuentas.filter(c => c.pago);
    const meta = metaMes(s, mes);
    const disponible = ing.total - totalFijos - meta;          // para el día a día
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

    const apartado = s.ahorro[mes];
    return {
      mes, estado, ingresos: ing, cuentas, totalFijos, totalCuotas,
      pagadas: pagadas.length, pendientes: cuentas.length - pagadas.length,
      montoPendiente: cuentas.filter(c => !c.pago).reduce((t, c) => t + c.monto, 0),
      meta, apartado: apartado == null ? null : apartado,
      disponible, gastado, restante, diasRestantes, porDia, porCat,
      totalTopes: s.categorias.reduce((t, c) => t + c.tope, 0)
    };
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

  // ------------------------------------------------------------ ahorro
  function resumenAhorro(s, hasta) {
    const meses = [];
    for (let m = s.config.inicio; m <= hasta; m = sumarMeses(m, 1)) meses.push(m);
    const filas = meses.map(m => ({ mes: m, meta: metaMes(s, m), apartado: s.ahorro[m] == null ? null : s.ahorro[m] }));
    const acumulado = s.config.ahorroInicial + filas.reduce((t, f) => t + (f.apartado || 0), 0);
    const fijosMes = cuentasMes(s, hasta).reduce((t, c) => t + c.monto, 0);
    const objetivoFondo = s.config.colchon * fijosMes;
    const conRegistro = filas.filter(f => f.apartado != null);
    const cumplidos = conRegistro.filter(f => f.apartado >= f.meta).length;
    return { filas: filas.reverse(), acumulado, objetivoFondo, fijosMes, cumplidos, registrados: conRegistro.length };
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
    estadoVacio, normalizar, cuentasMes, cuotasLiberadas, metaMes, ingresosMes, movsMes,
    resumenMes, estadoDeuda, resumenAhorro, csvMovs, fmtCLP, parseMonto
  };
})(typeof window !== 'undefined' ? window : globalThis);
