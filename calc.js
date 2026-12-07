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
        nombre: '', sueldo: 0, quincena: 0, diaQuincena: 15, sumarCuotas: true, colchon: 3,
        inicio: mesActual(hoy), ultimoRespaldo: null, configurado: false
      },
      categorias: CATEGORIAS_BASE.map(([nombre, emoji]) => ({ id: nuevoId(), nombre, emoji, tope: 0 })),
      fijos: [], deudas: [], adicionales: [], pagos: {}, movs: [], ingresos: {}, metas: [], aportes: []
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
    for (const k of ['fijos', 'deudas', 'movs', 'adicionales', 'metas', 'aportes']) s[k] = Array.isArray(e[k]) ? e[k] : [];
    for (const k of ['pagos', 'ingresos']) s[k] = e[k] && typeof e[k] === 'object' ? e[k] : {};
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
    ingresosMes, movsMes, resumenMes, analisisMes, consejos, resumenAhorro, estadoDeuda, sugerirTopes, csvMovs, fmtCLP, parseMonto
  };
})(typeof window !== 'undefined' ? window : globalThis);
