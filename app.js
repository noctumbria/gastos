/* Interfaz de la app de gastos. Todo el estado vive en localStorage del teléfono. */
(function () {
  'use strict';
  const C = window.Calc;
  const CLAVE = 'gastos-app.v1';
  const VERSION_APP = '1.0.0';

  let S = null;                 // estado (ver Calc.estadoVacio)
  let vista = 'inicio';
  let mesSel = C.mesActual();
  let subCuentas = 'fijos';
  let filtroCat = '';
  let deshacer = null;          // copia del estado antes de un borrado

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P = C.fmtCLP;
  const catDe = id => S.categorias.find(c => c.id === id);
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const mesCorto = m => m ? MESES_C[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4) : '';
  const fechaCorta = f => Number(f.slice(8)) + ' ' + MESES_C[Number(f.slice(5, 7)) - 1];

  // ================================================================ persistencia
  function cargar() {
    const t = localStorage.getItem(CLAVE);
    if (!t) return null;
    try { return C.normalizar(JSON.parse(t)); }
    catch (e) {
      // nunca pisar datos que no se pudieron leer: se apartan y se avisa
      localStorage.setItem(CLAVE + '.ilegible.' + Date.now(), t);
      localStorage.removeItem(CLAVE);
      setTimeout(() => toast('No pude leer los datos guardados. Quedaron apartados; restaura un respaldo.'), 300);
      return null;
    }
  }
  function guardar() {
    try {
      const hoy = C.hoyISO();
      if (localStorage.getItem(CLAVE + '.dia') !== hoy) {        // copia del día anterior, por si acaso
        const prev = localStorage.getItem(CLAVE);
        if (prev) localStorage.setItem(CLAVE + '.anterior', prev);
        localStorage.setItem(CLAVE + '.dia', hoy);
      }
      localStorage.setItem(CLAVE, JSON.stringify(S));
    } catch (e) {
      toast('No se pudo guardar: ' + e.message);
    }
  }
  function cambiar(fn, { conDeshacer = false, msg = '' } = {}) {
    if (conDeshacer) deshacer = JSON.stringify(S);
    fn();
    guardar();
    render();
    if (msg) toast(msg, conDeshacer);
  }

  // ================================================================ utilidades de UI
  let toastTimer = null;
  function toast(msg, conBoton = false) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (conBoton ? '<button data-act="deshacer">Deshacer</button>' : '');
    t.classList.add('ver');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('ver'); if (conBoton) deshacer = null; }, conBoton ? 5000 : 2600);
  }

  function abrirHoja(titulo, cuerpo, foco) {
    const h = $('#hoja');
    h.innerHTML = `<div class="hoja-fondo" data-act="cerrar"></div>
      <div class="hoja-panel" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
        <div class="hoja-cab"><h2>${esc(titulo)}</h2><button class="x" data-act="cerrar" aria-label="Cerrar">✕</button></div>
        <div class="hoja-cuerpo">${cuerpo}</div></div>`;
    h.classList.add('ver');
    document.body.classList.add('con-hoja');
    if (foco) { const el = h.querySelector(foco); if (el) el.focus(); }   // en el mismo toque: iOS abre el teclado
  }
  function cerrarHoja() {
    $('#hoja').classList.remove('ver');
    document.body.classList.remove('con-hoja');
    setTimeout(() => { if (!$('#hoja').classList.contains('ver')) $('#hoja').innerHTML = ''; }, 250);
  }

  const campoMonto = (name, valor, extra = '') =>
    `<input class="in-monto" name="${name}" inputmode="numeric" autocomplete="off" placeholder="$0"
       value="${valor ? P(valor) : ''}" ${extra}>`;
  const leerMonto = (form, name) => C.parseMonto(form.elements[name].value);

  async function compartirArchivo(nombre, contenido, tipo) {
    const file = new File([contenido], nombre, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nombre }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = nombre;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return true;
  }

  const ICON = {
    inicio: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    movs: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    cuentas: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    ahorro: '<path d="M12 3v18M17 7.5C17 5.6 14.8 4.5 12 4.5S7 5.6 7 7.5s2.2 2.9 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3"/>',
    ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    mas: '<path d="M12 5v14M5 12h14"/>'
  };
  const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  // ================================================================ render general
  function render() {
    const main = $('#vista');
    if (!S) {
      $('#cab').hidden = true; $('#tabs').hidden = true;
      main.innerHTML = vBienvenida();
      return;
    }
    $('#cab').hidden = false; $('#tabs').hidden = false;
    const conMes = vista !== 'ajustes';
    $('#cab').innerHTML = conMes
      ? `<button class="flecha" data-act="mes" data-d="-1" aria-label="Mes anterior">‹</button>
         <button class="titulo-mes" data-act="mes-hoy">${esc(C.nombreMes(mesSel))}${mesSel === C.mesActual() ? '' : ' <small>volver a hoy</small>'}</button>
         <button class="flecha" data-act="mes" data-d="1" aria-label="Mes siguiente">›</button>
         <button class="engranaje" data-act="ir" data-v="ajustes" aria-label="Ajustes">${ico('ajustes')}</button>`
      : `<button class="flecha" data-act="ir" data-v="inicio" aria-label="Volver">‹</button>
         <span class="titulo-mes">Ajustes</span><span class="flecha"></span><span class="engranaje"></span>`;
    main.innerHTML = ({ inicio: vInicio, movs: vMovs, cuentas: vCuentas, ahorro: vAhorro, ajustes: vAjustes })[vista]();
    document.querySelectorAll('#tabs [data-v]').forEach(b => b.classList.toggle('activa', b.dataset.v === vista));
  }

  function irA(v) { vista = v; render(); window.scrollTo(0, 0); }

  // ================================================================ vistas
  function vBienvenida() {
    return `<div class="bienvenida">
      <div class="logo">$</div>
      <h1>Tus gastos</h1>
      <p>Anota cada gasto en segundos y mira cuánto te queda para el día a día, después de tus cuentas fijas y tu meta de ahorro.</p>
      <p class="chico">Todo queda guardado solo en este teléfono.</p>
      <button class="primario" data-act="importar">Cargar mis datos (archivo .json)</button>
      <button class="secundario" data-act="empezar">Empezar de cero</button>
      <input type="file" id="archivo" accept=".json,application/json" hidden>
    </div>`;
  }

  function vInicio() {
    const r = C.resumenMes(S, mesSel);
    const pct = r.disponible > 0 ? Math.min(100, Math.max(0, r.gastado / r.disponible * 100)) : 100;
    let sub;
    if (r.disponible <= 0) sub = 'Tus cuentas fijas y la meta de ahorro ya cubren todo el ingreso del mes';
    else if (r.estado === 'actual') sub = r.restante > 0
      ? `para el día a día · <b>${P(r.porDia)}</b> por día los próximos ${r.diasRestantes} días`
      : 'Ya usaste todo lo disponible del mes';
    else if (r.estado === 'pasado') sub = r.restante >= 0 ? 'así cerró el mes: te sobró' : 'así cerró el mes';
    else sub = 'proyección del mes';

    const avisoRespaldo = (() => {
      if (!S.movs.length) return '';
      const u = S.config.ultimoRespaldo;
      const dias = u ? Math.floor((Date.now() - new Date(u)) / 864e5) : null;
      if (dias != null && dias < 14) return '';
      return `<button class="aviso" data-act="ir" data-v="ajustes">💾 ${dias == null ? 'Aún no guardas un respaldo' : `Hace ${dias} días que no guardas un respaldo`}. Tócame.</button>`;
    })();

    const q = S.config.quincena;
    let nota = '';
    if (q > 0 && r.estado === 'actual') {
      const dia = Number(C.hoyISO().slice(8));
      nota = dia < S.config.diaQuincena
        ? `El ${S.config.diaQuincena} te adelantan ${P(q)} del sueldo. No es plata extra: ya está contada en tus ingresos.`
        : `Ya te adelantaron ${P(q)}; el resto del sueldo (${P(r.ingresos.sueldo - q)}) llega a fin de mes.`;
    }

    const pend = r.cuentas.filter(c => !c.pago).sort((a, b) => (a.dia || 99) - (b.dia || 99));
    const cats = r.porCat.filter(x => x.tope > 0 || x.gastado > 0).sort((a, b) => b.gastado - a.gastado || b.tope - a.tope);
    const ult = C.movsMes(S, mesSel).slice(0, 5);
    const metaOk = r.apartado != null && r.apartado >= r.meta;

    return `${avisoRespaldo}
    <section class="hero ${r.restante < 0 ? 'neg' : ''}">
      <div class="hero-lbl">${r.restante < 0 ? 'Te pasaste por' : (r.estado === 'pasado' ? 'Te sobró' : 'Te quedan')}</div>
      <div class="hero-monto">${P(Math.abs(r.restante))}</div>
      <div class="hero-sub">${sub}</div>
      <div class="barra ${pct >= 100 ? 'llena' : pct >= 85 ? 'casi' : ''}"><i style="width:${pct}%"></i></div>
      <div class="hero-pie"><span>Gastado ${P(r.gastado)}</span><span>de ${P(Math.max(r.disponible, 0))}</span></div>
    </section>

    <div class="tiles">
      <button class="tile" data-act="ingresos"><span>Ingresos</span><b>${P(r.ingresos.total)}</b>
        <small>${r.ingresos.extras ? '+ ' + P(r.ingresos.extras) + ' extra' : 'sueldo'}</small></button>
      <button class="tile" data-act="ir" data-v="cuentas"><span>Cuentas</span><b>${P(r.totalFijos)}</b>
        <small class="${r.pendientes ? 'pend' : 'ok'}">${r.pendientes ? r.pendientes + ' por pagar' : (r.cuentas.length ? 'todo pagado ✓' : 'sin cuentas')}</small></button>
      <button class="tile" data-act="ahorro-mes"><span>Ahorro</span><b>${P(r.meta)}</b>
        <small class="${metaOk ? 'ok' : 'pend'}">${r.apartado == null ? 'por apartar' : metaOk ? 'apartado ✓' : 'apartaste ' + P(r.apartado)}</small></button>
    </div>
    ${nota ? `<p class="nota">${nota}</p>` : ''}

    ${pend.length ? `<section class="card">
      <div class="card-cab"><h3>Por pagar</h3><span>${P(r.montoPendiente)}</span></div>
      ${pend.slice(0, 5).map(c => `<div class="fila-cuenta">
        <div><b>${esc(c.nombre)}</b><small>${c.dia ? 'vence el ' + c.dia : esc(c.tipo)}</small></div>
        <span class="monto">${P(c.monto)}</span>
        <button class="btn-chico" data-act="pagar" data-k="${c.key}">Pagar</button></div>`).join('')}
      ${pend.length > 5 ? `<button class="link" data-act="ir" data-v="cuentas">Ver las ${pend.length}</button>` : ''}
    </section>` : ''}

    <section class="card">
      <div class="card-cab"><h3>Por categoría</h3><span>${r.totalTopes ? 'topes ' + P(r.totalTopes) : ''}</span></div>
      ${cats.length ? cats.map(x => {
        const p = x.tope > 0 ? Math.min(100, x.gastado / x.tope * 100) : (x.gastado ? 100 : 0);
        const cls = x.tope > 0 && x.gastado > x.tope ? 'llena' : x.pct >= 0.85 && x.tope > 0 ? 'casi' : x.tope === 0 && x.gastado ? 'sin' : '';
        return `<button class="fila-cat" data-act="ver-cat" data-id="${x.cat.id}">
          <span class="emo">${esc(x.cat.emoji)}</span>
          <div class="cat-info"><div class="cat-lin"><span>${esc(x.cat.nombre)}</span>
            <span class="${cls === 'llena' ? 'rojo' : ''}">${P(x.gastado)}${x.tope ? ' <small>/ ' + P(x.tope) + '</small>' : ''}</span></div>
            <div class="barra fina ${cls}"><i style="width:${p}%"></i></div></div></button>`;
      }).join('') : '<p class="vacio">Pon topes a tus categorías en Ajustes para ver cómo vas.</p>'}
    </section>

    <section class="card">
      <div class="card-cab"><h3>Últimos gastos</h3>${ult.length ? '<button class="link" data-act="ir" data-v="movs">Ver todos</button>' : ''}</div>
      ${ult.length ? ult.map(filaMov).join('') : `<p class="vacio">Nada anotado ${r.estado === 'actual' ? 'este mes' : 'en ' + C.nombreMes(mesSel, false).toLowerCase()}. Toca <b>+</b> para anotar un gasto.</p>`}
    </section>`;
  }

  function filaMov(m) {
    const c = catDe(m.cat);
    return `<button class="fila-mov" data-act="editar-mov" data-id="${m.id}">
      <span class="emo">${esc(c ? c.emoji : '?')}</span>
      <div><b>${esc(m.desc || (c ? c.nombre : 'Gasto'))}</b><small>${m.desc && c ? esc(c.nombre) + ' · ' : ''}${esc(m.medio || '')}</small></div>
      <span class="monto">${P(m.monto)}</span></button>`;
  }

  function etiquetaDia(f) {
    const hoy = C.hoyISO(), ayer = C.hoyISO(new Date(Date.now() - 864e5));
    if (f === hoy) return 'Hoy';
    if (f === ayer) return 'Ayer';
    const d = new Date(f + 'T12:00:00');
    return DIAS[d.getDay()] + ' ' + fechaCorta(f);
  }

  function vMovs() {
    let movs = C.movsMes(S, mesSel);
    const usadas = S.categorias.filter(c => movs.some(m => m.cat === c.id));
    if (filtroCat && !usadas.some(c => c.id === filtroCat)) filtroCat = '';
    if (filtroCat) movs = movs.filter(m => m.cat === filtroCat);
    const total = movs.reduce((t, m) => t + m.monto, 0);
    const grupos = [];
    movs.forEach(m => {
      const g = grupos[grupos.length - 1];
      if (g && g.f === m.fecha) g.l.push(m); else grupos.push({ f: m.fecha, l: [m] });
    });
    return `<div class="resumen-lin"><span>${movs.length} gasto${movs.length === 1 ? '' : 's'}${filtroCat ? ' en ' + esc(catDe(filtroCat).nombre) : ''}</span><b>${P(total)}</b></div>
    ${usadas.length > 1 ? `<div class="chips scroll">
      <button class="chip ${filtroCat ? '' : 'sel'}" data-act="filtro" data-id="">Todos</button>
      ${usadas.map(c => `<button class="chip ${filtroCat === c.id ? 'sel' : ''}" data-act="filtro" data-id="${c.id}">${esc(c.emoji)} ${esc(c.nombre)}</button>`).join('')}
    </div>` : ''}
    ${grupos.length ? grupos.map(g => `<section class="card">
      <div class="card-cab"><h3>${etiquetaDia(g.f)}</h3><span>${P(g.l.reduce((t, m) => t + m.monto, 0))}</span></div>
      ${g.l.map(filaMov).join('')}</section>`).join('')
      : `<p class="vacio grande">No hay gastos en ${C.nombreMes(mesSel, false).toLowerCase()}.<br>Toca <b>+</b> para anotar uno.</p>`}`;
  }

  function vCuentas() {
    const seg = `<div class="segmento">
      <button class="${subCuentas === 'fijos' ? 'sel' : ''}" data-act="sub" data-v="fijos">Cuentas fijas</button>
      <button class="${subCuentas === 'deudas' ? 'sel' : ''}" data-act="sub" data-v="deudas">Deudas</button></div>`;
    if (subCuentas === 'fijos') {
      const cs = C.cuentasMes(S, mesSel);
      const total = cs.reduce((t, c) => t + c.monto, 0), pag = cs.filter(c => c.pago).reduce((t, c) => t + c.monto, 0);
      const fila = c => `<button class="fila-cuenta ${c.pago ? 'pagada' : ''}" data-act="cuenta" data-k="${c.key}">
          <span class="check">${c.pago ? '✓' : ''}</span>
          <div><b>${esc(c.nombre)}</b><small>${c.pago ? 'pagada el ' + fechaCorta(c.pago.fecha) : (c.dia ? 'vence el ' + c.dia : esc(c.tipo))}</small></div>
          <span class="monto">${P(c.monto)}${c.pago && c.pago.monto !== c.plan ? `<small>plan ${P(c.plan)}</small>` : ''}</span></button>`;
      const hogar = cs.filter(c => !c.esCuota), cuotas = cs.filter(c => c.esCuota);
      return `${seg}
      <div class="resumen-lin"><span>Pagado ${P(pag)} de ${P(total)}</span><b>${cs.filter(c => c.pago).length}/${cs.length}</b></div>
      <div class="barra"><i style="width:${total ? pag / total * 100 : 0}%"></i></div>
      <section class="card">${hogar.length ? hogar.map(fila).join('') : '<p class="vacio">Sin cuentas fijas este mes.</p>'}
        <button class="link" data-act="nuevo-fijo">+ Nueva cuenta fija</button></section>
      ${cuotas.length ? `<section class="card"><div class="card-cab"><h3>Cuotas</h3><span>${P(cuotas.reduce((t, c) => t + c.monto, 0))}</span></div>
        ${cuotas.map(fila).join('')}</section>` : ''}
      <p class="nota">Toca una cuenta para marcarla pagada. El monto real que anotes reemplaza al plan solo en ese mes.</p>`;
    }
    const ds = S.deudas.slice().sort((a, b) => (a.fin || '9999') .localeCompare(b.fin || '9999'));
    const activas = ds.filter(d => !C.estadoDeuda(d, mesSel).terminada), term = ds.filter(d => C.estadoDeuda(d, mesSel).terminada);
    const totalCuota = activas.filter(d => !d.inicio || d.inicio <= mesSel).reduce((t, d) => t + d.cuota, 0);
    const fila = d => {
      const e = C.estadoDeuda(d, mesSel);
      let det;
      if (e.terminada) det = `terminó en ${mesCorto(d.fin)}${S.config.sumarCuotas && d.fin >= S.config.inicio ? ' · su cuota ahora suma a tu ahorro' : ''}`;
      else if (!d.fin) det = '<span class="pend">falta la fecha de la última cuota</span>';
      else det = `${e.pagadas != null ? `cuota ${e.pagadas + 1} de ${e.total} · ` : ''}quedan ${e.cuotasRestantes} · termina en ${mesCorto(d.fin)}`;
      return `<button class="fila-deuda ${e.terminada ? 'terminada' : ''}" data-act="editar-deuda" data-id="${d.id}">
        <div><b>${esc(d.nombre)}</b><small>${det}</small></div>
        <span class="monto">${P(d.cuota)}<small>${e.saldo ? 'saldo ' + P(e.saldo) : 'al mes'}</small></span></button>`;
    };
    return `${seg}
    <div class="resumen-lin"><span>Pagas en cuotas al mes</span><b>${P(totalCuota)}</b></div>
    <section class="card">${activas.length ? activas.map(fila).join('') : '<p class="vacio">Sin deudas vigentes. 🎉</p>'}
      <button class="link" data-act="nueva-deuda">+ Nueva deuda en cuotas</button></section>
    ${term.length ? `<section class="card"><div class="card-cab"><h3>Terminadas</h3></div>${term.map(fila).join('')}</section>` : ''}
    <p class="nota">Las cuotas aparecen solas en tus cuentas de cada mes y dejan de cobrarse después de la última.</p>`;
  }

  function vAhorro() {
    const r = C.resumenMes(S, mesSel);
    const a = C.resumenAhorro(S, mesSel < S.config.inicio ? S.config.inicio : mesSel);
    const lib = S.config.sumarCuotas ? C.cuotasLiberadas(S, mesSel) : [];
    const pf = a.objetivoFondo ? Math.min(100, a.acumulado / a.objetivoFondo * 100) : 0;
    return `<section class="hero verde">
      <div class="hero-lbl">Meta de ${C.nombreMes(mesSel, false).toLowerCase()}</div>
      <div class="hero-monto">${P(r.meta)}</div>
      <div class="hero-sub">${lib.length ? `incluye ${lib.map(d => `${P(d.cuota)} de ${esc(d.nombre)}, que ya terminó`).join(' y ')}` : 'apártala apenas te paguen, en otra cuenta'}</div>
      <button class="primario claro" data-act="ahorro-mes">${r.apartado == null ? 'Anotar lo que aparté' : `Apartaste ${P(r.apartado)} · cambiar`}</button>
    </section>
    <section class="card">
      <div class="card-cab"><h3>Total ahorrado</h3><b>${P(a.acumulado)}</b></div>
      <div class="cat-lin"><span>Fondo de emergencia · ${S.config.colchon} meses</span><span>${P(a.objetivoFondo)}</span></div>
      <div class="barra verde"><i style="width:${pf}%"></i></div>
      <p class="nota izq">${a.objetivoFondo && a.acumulado >= a.objetivoFondo ? 'Colchón completo ✓. Lo que ahorres de aquí en adelante puede ir a otras metas.' : `Te faltan ${P(Math.max(0, a.objetivoFondo - a.acumulado))} para tu colchón.`}</p>
    </section>
    <section class="card">
      <div class="card-cab"><h3>Mes a mes</h3><span>${a.registrados ? `meta cumplida ${a.cumplidos} de ${a.registrados}` : ''}</span></div>
      ${a.filas.map(f => `<button class="fila-cuenta ${f.apartado != null && f.apartado >= f.meta ? 'pagada' : ''}" data-act="ahorro-mes" data-m="${f.mes}">
        <span class="check">${f.apartado != null && f.apartado >= f.meta ? '✓' : ''}</span>
        <div><b>${C.nombreMes(f.mes)}</b><small>meta ${P(f.meta)}</small></div>
        <span class="monto">${f.apartado == null ? '<small>sin anotar</small>' : P(f.apartado)}</span></button>`).join('')}
    </section>`;
  }

  function vAjustes() {
    const c = S.config;
    const r = C.resumenMes(S, C.mesActual());
    const libre = r.ingresos.total - r.totalFijos - r.meta;
    const u = c.ultimoRespaldo ? new Date(c.ultimoRespaldo) : null;
    const num = (k, lbl, ayuda = '') => `<label class="campo"><span>${lbl}</span>
      <input class="in-monto" data-cfg="${k}" inputmode="numeric" value="${P(c[k])}">${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
    return `<section class="card">
      <div class="card-cab"><h3>Tu sueldo y tu meta</h3></div>
      ${num('sueldo', 'Sueldo líquido mensual', 'Se usa en todos los meses; un mes distinto se cambia tocando «Ingresos» en el Inicio.')}
      ${num('quincena', 'Adelanto de quincena', 'Solo informativo: es parte del mismo sueldo, no se suma ni se resta.')}
      <label class="campo"><span>Día de la quincena</span><input data-cfg="diaQuincena" data-tipo="n" inputmode="numeric" value="${c.diaQuincena}"></label>
      ${num('meta', 'Meta de ahorro mensual', c.sueldo ? `${Math.round(c.meta / c.sueldo * 100)}% del sueldo` : '')}
      <label class="campo switch"><span>Cuando termina una deuda, su cuota pasa al ahorro</span>
        <input type="checkbox" data-cfg="sumarCuotas" ${c.sumarCuotas ? 'checked' : ''}></label>
      ${num('ahorroInicial', 'Lo que ya tenías ahorrado al empezar')}
      <label class="campo"><span>Meses de colchón para emergencias</span><input data-cfg="colchon" data-tipo="n" inputmode="numeric" value="${c.colchon}"></label>
      <label class="campo"><span>Mes en que empezaste a usar la app</span><input type="month" data-cfg="inicio" data-tipo="mes" value="${c.inicio}"></label>
    </section>

    <section class="card">
      <div class="card-cab"><h3>Categorías y topes</h3><span>${P(r.totalTopes)}</span></div>
      <p class="nota izq">Este mes tienes ${P(libre)} para el día a día después de cuentas y ahorro.
        ${r.totalTopes > libre ? '<b class="rojo">Tus topes suman más que eso: bájalos.</b>' : `Quedan ${P(libre - r.totalTopes)} sin asignar.`}</p>
      ${S.categorias.map(k => `<button class="fila-cuenta" data-act="editar-cat" data-id="${k.id}">
        <span class="emo">${esc(k.emoji)}</span><div><b>${esc(k.nombre)}</b></div>
        <span class="monto">${k.tope ? P(k.tope) : '<small>sin tope</small>'}</span></button>`).join('')}
      <button class="link" data-act="nueva-cat">+ Nueva categoría</button>
    </section>

    <section class="card">
      <div class="card-cab"><h3>Respaldo</h3></div>
      <p class="nota izq">Tus datos viven solo en este teléfono. Si borras la app o cambias de iPhone, se pierden: guarda un respaldo en OneDrive o Archivos cada tanto.
        <br><b>${u ? 'Último respaldo: ' + u.toLocaleDateString('es-CL') : 'Todavía no guardas ninguno.'}</b></p>
      <button class="primario" data-act="respaldar">Guardar respaldo</button>
      <button class="secundario" data-act="importar">Restaurar un respaldo</button>
      <button class="secundario" data-act="csv">Exportar gastos para Excel (CSV)</button>
      <input type="file" id="archivo" accept=".json,application/json" hidden>
    </section>

    <section class="card">
      <button class="peligro" data-act="borrar-todo">Borrar todos los datos</button>
      <p class="nota">Versión ${VERSION_APP} · ${S.movs.length} gastos anotados</p>
    </section>`;
  }

  // ================================================================ hojas (formularios)
  function hojaGasto(m) {
    const nuevo = !m;
    m = m || { fecha: mesSel === C.mesActual() ? C.hoyISO() : mesSel + '-01', cat: '', desc: '', monto: 0,
      medio: localStorage.getItem(CLAVE + '.medio') || 'Débito', nota: '' };
    abrirHoja(nuevo ? 'Nuevo gasto' : 'Editar gasto', `<form id="f-gasto" data-id="${m.id || ''}">
      <div class="monto-grande">${campoMonto('monto', m.monto)}</div>
      <div class="chips grilla">${S.categorias.map(c => `<button type="button" class="chip ${m.cat === c.id ? 'sel' : ''}" data-act="elegir" data-campo="cat" data-id="${c.id}">
        <span>${esc(c.emoji)}</span>${esc(c.nombre)}</button>`).join('')}</div>
      <input type="hidden" name="cat" value="${m.cat}">
      <input name="desc" placeholder="¿En qué? (opcional)" value="${esc(m.desc)}" autocomplete="off" enterkeyhint="done">
      <div class="fila2">
        <input type="date" name="fecha" value="${m.fecha}" required>
        <select name="medio">${C.MEDIOS.map(x => `<option ${x === m.medio ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
      <input name="nota" placeholder="Nota (opcional)" value="${esc(m.nota || '')}" autocomplete="off">
      <button class="primario">${nuevo ? 'Guardar gasto' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="borrar-mov" data-id="${m.id}">Eliminar gasto</button>`}
    </form>`, nuevo ? '[name=monto]' : null);
  }

  function hojaCuenta(key) {
    const c = C.cuentasMes(S, mesSel).find(x => x.key === key);
    if (!c) return;
    abrirHoja(c.nombre, `<form id="f-pago" data-k="${key}">
      <p class="nota izq">${esc(c.tipo)} · plan ${P(c.plan)} al mes${c.dia ? ' · vence el ' + c.dia : ''}</p>
      <label class="campo"><span>Monto pagado en ${C.nombreMes(mesSel, false).toLowerCase()}</span>${campoMonto('monto', c.monto)}</label>
      <label class="campo"><span>Fecha de pago</span><input type="date" name="fecha" value="${c.pago ? c.pago.fecha : (mesSel === C.mesActual() ? C.hoyISO() : mesSel + '-' + String(Math.min(c.dia || 1, C.diasDelMes(mesSel))).padStart(2, '0'))}"></label>
      <button class="primario">${c.pago ? 'Guardar cambios' : 'Marcar pagada'}</button>
      ${c.pago ? `<button type="button" class="secundario" data-act="despagar" data-k="${key}">Desmarcar (no está pagada)</button>` : ''}
      <button type="button" class="link" data-act="${c.esCuota ? 'editar-deuda' : 'editar-fijo'}" data-id="${c.ref.id}">Editar ${c.esCuota ? 'la deuda' : 'la cuenta fija'}</button>
    </form>`);
  }

  function hojaFijo(f) {
    const nuevo = !f;
    f = f || { nombre: '', tipo: 'Servicios básicos', monto: 0, dia: '' };
    abrirHoja(nuevo ? 'Nueva cuenta fija' : 'Editar cuenta fija', `<form id="f-fijo" data-id="${f.id || ''}">
      <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(f.nombre)}" required placeholder="Ej.: Luz"></label>
      <label class="campo"><span>Monto mensual</span>${campoMonto('monto', f.monto)}<small>Si varía (luz, agua), pon un promedio y anota el real al pagarla.</small></label>
      <label class="campo"><span>Tipo</span><select name="tipo">${C.TIPOS_FIJO.map(t => `<option ${t === f.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="campo"><span>Día en que vence (opcional)</span><input name="dia" inputmode="numeric" value="${f.dia || ''}" placeholder="Ej.: 5"></label>
      <button class="primario">${nuevo ? `Agregar desde ${C.nombreMes(mesSel, false).toLowerCase()}` : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="quitar-fijo" data-id="${f.id}">Dejar de pagarla desde ${C.nombreMes(mesSel, false).toLowerCase()}</button>
        <p class="nota">Los meses anteriores quedan como estaban.</p>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  function hojaDeuda(d) {
    const nuevo = !d;
    d = d || { nombre: '', cuota: 0, inicio: mesSel, fin: '', dia: '' };
    abrirHoja(nuevo ? 'Nueva deuda en cuotas' : 'Editar deuda', `<form id="f-deuda" data-id="${d.id || ''}">
      <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(d.nombre)}" required placeholder="Ej.: Cuota iPhone"></label>
      <label class="campo"><span>Cuota mensual</span>${campoMonto('cuota', d.cuota)}</label>
      <label class="campo"><span>Mes de la primera cuota</span><input type="month" name="inicio" value="${d.inicio || ''}"><small>Déjalo vacío si no te acuerdas.</small></label>
      <label class="campo"><span>Mes de la última cuota</span><input type="month" name="fin" value="${d.fin || ''}"><small>Con esto la app sabe cuándo te liberas y deja de cobrarla.</small></label>
      <label class="campo"><span>Día en que vence (opcional)</span><input name="dia" inputmode="numeric" value="${d.dia || ''}"></label>
      <button class="primario">${nuevo ? 'Agregar deuda' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="borrar-deuda" data-id="${d.id}">Eliminar deuda</button>
        <p class="nota">Si ya la terminaste de pagar, mejor pon el mes de la última cuota: así queda en el historial y su cuota pasa al ahorro.</p>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  function hojaIngresos() {
    const ing = C.ingresosMes(S, mesSel);
    abrirHoja('Ingresos de ' + C.nombreMes(mesSel, false).toLowerCase(), `<form id="f-ingresos">
      <label class="campo"><span>Sueldo líquido de este mes</span>${campoMonto('sueldo', ing.sueldo)}
        <small>Cambiarlo aquí afecta solo a ${C.nombreMes(mesSel, false).toLowerCase()}. El de todos los meses está en Ajustes.</small></label>
      <button class="primario">Guardar sueldo</button>
    </form>
    <h3 class="sub">Ingresos extra</h3>
    ${ing.lista.map(x => `<div class="fila-cuenta"><div><b>${esc(x.concepto)}</b><small>${fechaCorta(x.fecha)}</small></div>
      <span class="monto">${P(x.monto)}</span><button class="btn-chico gris" data-act="borrar-extra" data-id="${x.id}" aria-label="Eliminar">✕</button></div>`).join('') || '<p class="vacio">Ninguno este mes.</p>'}
    <form id="f-extra" class="caja">
      <select name="concepto">${['Bono / aguinaldo', 'Horas extra', 'Trabajos extra / honorarios', 'Reembolsos y devoluciones', 'Otros ingresos'].map(x => `<option>${x}</option>`).join('')}</select>
      <div class="fila2">${campoMonto('monto', 0)}<button class="secundario">Agregar</button></div>
    </form>`);
  }

  function hojaAhorro(mes) {
    const meta = C.metaMes(S, mes), ap = S.ahorro[mes];
    abrirHoja('Ahorro de ' + C.nombreMes(mes, false).toLowerCase(), `<form id="f-ahorro" data-m="${mes}">
      <p class="nota izq">Meta del mes: <b>${P(meta)}</b></p>
      <label class="campo"><span>Lo que apartaste de verdad</span>${campoMonto('monto', ap == null ? meta : ap)}</label>
      <button class="primario">Guardar</button>
      ${ap != null ? `<button type="button" class="secundario" data-act="borrar-ahorro" data-m="${mes}">Dejar sin anotar</button>` : ''}
    </form>`, '[name=monto]');
  }

  function hojaCategoria(c) {
    const nuevo = !c;
    c = c || { nombre: '', emoji: '•', tope: 0 };
    const usos = nuevo ? 0 : S.movs.filter(m => m.cat === c.id).length;
    abrirHoja(nuevo ? 'Nueva categoría' : 'Editar categoría', `<form id="f-cat" data-id="${c.id || ''}">
      <div class="fila2 emoji-fila"><input name="emoji" value="${esc(c.emoji)}" maxlength="4" aria-label="Emoji">
        <input name="nombre" value="${esc(c.nombre)}" required placeholder="Nombre"></div>
      <label class="campo"><span>Tope mensual</span>${campoMonto('tope', c.tope)}<small>Cuánto te permites gastar en esto al mes. Déjalo en 0 si no quieres tope.</small></label>
      <button class="primario">${nuevo ? 'Agregar' : 'Guardar cambios'}</button>
      ${nuevo ? '' : usos ? `<p class="nota">Tiene ${usos} gasto${usos === 1 ? '' : 's'} anotado${usos === 1 ? '' : 's'}: no se puede eliminar, pero puedes renombrarla.</p>`
        : `<button type="button" class="peligro" data-act="borrar-cat" data-id="${c.id}">Eliminar categoría</button>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  // ================================================================ formularios
  function enviar(form) {
    const id = form.dataset.id;
    const v = n => form.elements[n].value.trim();
    switch (form.id) {
      case 'f-gasto': {
        const monto = leerMonto(form, 'monto');
        if (!(monto > 0)) return toast('Escribe el monto');
        if (!v('cat')) return toast('Elige una categoría');
        if (!v('fecha')) return toast('Falta la fecha');
        const datos = { fecha: v('fecha'), cat: v('cat'), desc: v('desc'), monto, medio: v('medio'), nota: v('nota') };
        localStorage.setItem(CLAVE + '.medio', datos.medio);
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.movs.find(m => m.id === id), datos);
          else S.movs.push(Object.assign({ id: C.nuevoId(), creado: Date.now() }, datos));
          if (C.mesDe(datos.fecha) !== mesSel) mesSel = C.mesDe(datos.fecha);
        }, { msg: id ? 'Gasto actualizado' : `Anotado: ${P(monto)} en ${catDe(datos.cat).nombre}` });
        break;
      }
      case 'f-pago': {
        const monto = leerMonto(form, 'monto');
        if (!(monto >= 0)) return toast('Revisa el monto');
        cerrarHoja();
        cambiar(() => {
          S.pagos[mesSel] = S.pagos[mesSel] || {};
          S.pagos[mesSel][form.dataset.k] = { fecha: v('fecha') || C.hoyISO(), monto };
        }, { msg: 'Cuenta pagada ✓' });
        break;
      }
      case 'f-fijo': {
        const monto = leerMonto(form, 'monto');
        if (!(monto >= 0)) return toast('Revisa el monto');
        const dia = parseInt(v('dia'), 10);
        const datos = { nombre: v('nombre'), tipo: v('tipo'), monto, dia: dia >= 1 && dia <= 31 ? dia : null };
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.fijos.find(f => f.id === id), datos);
          else S.fijos.push(Object.assign({ id: C.nuevoId(), desde: mesSel, hasta: null }, datos));
        }, { msg: id ? 'Cuenta actualizada' : 'Cuenta agregada' });
        break;
      }
      case 'f-deuda': {
        const cuota = leerMonto(form, 'cuota');
        if (!(cuota > 0)) return toast('Escribe la cuota');
        const ini = v('inicio') || null, fin = v('fin') || null;
        if (ini && fin && fin < ini) return toast('La última cuota no puede ser antes de la primera');
        const dia = parseInt(v('dia'), 10);
        const datos = { nombre: v('nombre'), cuota, inicio: ini, fin, dia: dia >= 1 && dia <= 31 ? dia : null };
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.deudas.find(d => d.id === id), datos);
          else S.deudas.push(Object.assign({ id: C.nuevoId() }, datos));
        }, { msg: id ? 'Deuda actualizada' : 'Deuda agregada' });
        break;
      }
      case 'f-ingresos': {
        const sueldo = leerMonto(form, 'sueldo');
        if (!(sueldo >= 0)) return toast('Revisa el monto');
        cambiar(() => {
          S.ingresos[mesSel] = S.ingresos[mesSel] || {};
          if (sueldo === S.config.sueldo) delete S.ingresos[mesSel].sueldo; else S.ingresos[mesSel].sueldo = sueldo;
        }, { msg: 'Sueldo del mes guardado' });
        hojaIngresos();
        break;
      }
      case 'f-extra': {
        const monto = leerMonto(form, 'monto');
        if (!(monto > 0)) return toast('Escribe el monto');
        cambiar(() => {
          S.ingresos[mesSel] = S.ingresos[mesSel] || {};
          (S.ingresos[mesSel].extras = S.ingresos[mesSel].extras || []).push({
            id: C.nuevoId(), concepto: v('concepto'), monto,
            fecha: mesSel === C.mesActual() ? C.hoyISO() : mesSel + '-01'
          });
        }, { msg: 'Ingreso agregado' });
        hojaIngresos();
        break;
      }
      case 'f-ahorro': {
        const monto = leerMonto(form, 'monto');
        if (!(monto >= 0)) return toast('Revisa el monto');
        cerrarHoja();
        cambiar(() => { S.ahorro[form.dataset.m] = monto; }, { msg: 'Ahorro anotado' });
        break;
      }
      case 'f-cat': {
        const datos = { nombre: v('nombre'), emoji: v('emoji') || '•', tope: Math.max(0, leerMonto(form, 'tope') || 0) };
        if (!datos.nombre) return toast('Ponle nombre');
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(catDe(id), datos);
          else S.categorias.push(Object.assign({ id: C.nuevoId() }, datos));
        }, { msg: 'Categoría guardada' });
        break;
      }
    }
  }

  // ================================================================ acciones
  function importar(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let nuevo;
      try { nuevo = C.normalizar(JSON.parse(fr.result)); }
      catch (e) { return toast(e instanceof SyntaxError ? 'El archivo no es un respaldo válido.' : e.message); }
      if (S && !confirm(`Esto reemplaza todo lo que hay en la app por el respaldo (${nuevo.movs.length} gastos). ¿Seguir?`)) return;
      if (S) deshacer = JSON.stringify(S);
      S = nuevo;
      mesSel = C.mesActual(); vista = 'inicio';
      guardar(); render();
      toast('Datos cargados', !!deshacer);
    };
    fr.readAsText(file);
  }

  const acciones = {
    ir: b => irA(b.dataset.v),
    mes: b => { mesSel = C.sumarMeses(mesSel, Number(b.dataset.d)); render(); },
    'mes-hoy': () => { mesSel = C.mesActual(); render(); },
    nuevo: () => hojaGasto(),
    'editar-mov': b => hojaGasto(S.movs.find(m => m.id === b.dataset.id)),
    'borrar-mov': b => {
      cerrarHoja();
      cambiar(() => { S.movs = S.movs.filter(m => m.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Gasto eliminado' });
    },
    elegir: b => {
      const f = b.closest('form');
      f.elements[b.dataset.campo].value = b.dataset.id;
      f.querySelectorAll(`[data-campo="${b.dataset.campo}"]`).forEach(x => x.classList.toggle('sel', x === b));
    },
    filtro: b => { filtroCat = b.dataset.id; render(); },
    'ver-cat': b => { if (b.dataset.id) { filtroCat = b.dataset.id; irA('movs'); } },
    sub: b => { subCuentas = b.dataset.v; render(); },
    pagar: b => hojaCuenta(b.dataset.k),
    cuenta: b => hojaCuenta(b.dataset.k),
    despagar: b => {
      cerrarHoja();
      cambiar(() => { delete S.pagos[mesSel][b.dataset.k]; }, { msg: 'Marcada como pendiente' });
    },
    'nuevo-fijo': () => hojaFijo(),
    'editar-fijo': b => hojaFijo(S.fijos.find(f => f.id === b.dataset.id)),
    'quitar-fijo': b => {
      const f = S.fijos.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => {
        const hasta = C.sumarMeses(mesSel, -1);
        if (hasta < f.desde) {
          S.fijos = S.fijos.filter(x => x !== f);
          Object.values(S.pagos).forEach(p => delete p['f:' + f.id]);
        } else {
          f.hasta = hasta;
          Object.keys(S.pagos).filter(m => m > hasta).forEach(m => delete S.pagos[m]['f:' + f.id]);
        }
      }, { conDeshacer: true, msg: `${f.nombre}: ya no se cobra desde ${C.nombreMes(mesSel, false).toLowerCase()}` });
    },
    'nueva-deuda': () => hojaDeuda(),
    'editar-deuda': b => hojaDeuda(S.deudas.find(d => d.id === b.dataset.id)),
    'borrar-deuda': b => {
      cerrarHoja();
      cambiar(() => {
        S.deudas = S.deudas.filter(d => d.id !== b.dataset.id);
        Object.values(S.pagos).forEach(p => delete p['d:' + b.dataset.id]);
      }, { conDeshacer: true, msg: 'Deuda eliminada' });
    },
    ingresos: () => hojaIngresos(),
    'borrar-extra': b => {
      cambiar(() => {
        const im = S.ingresos[mesSel];
        im.extras = im.extras.filter(x => x.id !== b.dataset.id);
      });
      hojaIngresos();
    },
    'ahorro-mes': b => hojaAhorro(b.dataset.m || mesSel),
    'borrar-ahorro': b => { cerrarHoja(); cambiar(() => { delete S.ahorro[b.dataset.m]; }); },
    'editar-cat': b => hojaCategoria(catDe(b.dataset.id)),
    'nueva-cat': () => hojaCategoria(),
    'borrar-cat': b => {
      cerrarHoja();
      cambiar(() => { S.categorias = S.categorias.filter(c => c.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Categoría eliminada' });
    },
    respaldar: async () => {
      const ok = await compartirArchivo(`gastos-respaldo-${C.hoyISO()}.json`, JSON.stringify(S, null, 1), 'application/json');
      if (ok) cambiar(() => { S.config.ultimoRespaldo = new Date().toISOString(); }, { msg: 'Respaldo listo' });
    },
    csv: () => compartirArchivo(`gastos-${C.hoyISO()}.csv`, C.csvMovs(S), 'text/csv'),
    importar: () => $('#archivo').click(),
    empezar: () => {
      S = C.estadoVacio();
      guardar(); vista = 'ajustes'; render();
      toast('Parte por tu sueldo y tu meta de ahorro');
    },
    'borrar-todo': () => {
      if (prompt('Se borra todo lo anotado en este teléfono. Si estás seguro, escribe BORRAR') !== 'BORRAR') return;
      deshacer = JSON.stringify(S);
      localStorage.setItem(CLAVE + '.borrado', deshacer);
      localStorage.removeItem(CLAVE);
      S = null; vista = 'inicio'; render();
    },
    deshacer: () => {
      if (!deshacer) return;
      S = C.normalizar(JSON.parse(deshacer)); deshacer = null;
      guardar(); render();
      $('#toast').classList.remove('ver');
    },
    cerrar: () => cerrarHoja()
  };

  // ================================================================ eventos
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const fn = acciones[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b); }
  });
  document.addEventListener('submit', e => { e.preventDefault(); enviar(e.target); });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'archivo' && t.files[0]) { importar(t.files[0]); t.value = ''; return; }
    if (t.dataset.cfg) {
      const k = t.dataset.cfg;
      let val;
      if (t.type === 'checkbox') val = t.checked;
      else if (t.dataset.tipo === 'mes') val = t.value || S.config.inicio;
      else if (t.dataset.tipo === 'n') val = Math.max(1, parseInt(t.value, 10) || S.config[k]);
      else val = Math.max(0, C.parseMonto(t.value) || 0);
      cambiar(() => { S.config[k] = val; }, { msg: 'Guardado' });
    }
  });
  // formatea los montos mientras se escriben: 15000 -> $15.000
  document.addEventListener('input', e => {
    const t = e.target;
    if (!t.classList.contains('in-monto')) return;
    const n = C.parseMonto(t.value);
    t.value = isNaN(n) ? '' : P(n);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarHoja(); });
  document.addEventListener('visibilitychange', () => {   // al volver a la app otro día, que el mes y "hoy" se pongan al día
    if (document.visibilityState === 'visible' && S && !$('#hoja').classList.contains('ver')) render();
  });

  // ================================================================ inicio
  S = cargar();
  document.getElementById('tabs').innerHTML = `
    <button data-act="ir" data-v="inicio">${ico('inicio')}<span>Inicio</span></button>
    <button data-act="ir" data-v="movs">${ico('movs')}<span>Gastos</span></button>
    <button class="mas" data-act="nuevo" aria-label="Anotar gasto">${ico('mas')}</button>
    <button data-act="ir" data-v="cuentas">${ico('cuentas')}<span>Cuentas</span></button>
    <button data-act="ir" data-v="ahorro">${ico('ahorro')}<span>Ahorro</span></button>`;
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'))
    navigator.serviceWorker.register('sw.js').catch(() => {});
  if (location.hash === '#nuevo' && S) hojaGasto();          // atajo: abrir directo en "nuevo gasto"
})();
