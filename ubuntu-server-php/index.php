<?php
declare(strict_types=1);
?><!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CrimsonDB — Expedientes y Flota (Ubuntu Server PHP)</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background: #09090b; color: #f4f4f5; font-family: system-ui, -apple-system, sans-serif; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body class="min-h-screen bg-[#09090b] text-zinc-100">
  <div id="appRoot"></div>

  <script>
    const state = {
      token: null,
      user: null,
      needsSetup: false,
      tab: 'personas',
      personas: [],
      vehiculos: [],
      multas: [],
      usuarios: [],
      selectedPersona: null,
      selectedDocId: null,
      cropEditing: false,
      cropDraft: { x: 0, y: 0, w: 100, h: 100 },
      query: ''
    };

    const el = (tag, cls = '', text = '') => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== '') n.textContent = text;
      return n;
    };

    async function api(url, opts = {}) {
      const headers = new Headers(opts.headers || {});
      if (state.token) headers.set('Authorization', 'Bearer ' + state.token);
      const res = await fetch(url, { ...opts, headers });
      const data = await res.json();
      if (res.status === 401 && !url.includes('api/auth.php')) {
        state.token = null;
        state.user = null;
        renderShell();
        throw new Error(data.error || 'Sesión expirada');
      }
      if (!res.ok) throw new Error(data.error || 'Error de servidor');
      return data;
    }

    async function boot() {
      const st = await fetch('api/auth.php?action=status').then(r => r.json());
      state.needsSetup = !!st.needsSetup;
      renderShell();
    }

    function renderShell() {
      const root = document.getElementById('appRoot');
      root.replaceChildren();
      if (!state.user) {
        renderLogin(root);
        return;
      }

      const shell = el('div', 'min-h-screen flex flex-col lg:flex-row');
      const aside = el('aside', 'lg:w-64 shrink-0 border-r border-white/10 bg-[#0f0f13] p-5 flex flex-col gap-5');
      const brand = el('div');
      brand.append(el('div', 'text-lg font-bold tracking-tight text-white', 'CrimsonDB'));
      brand.append(el('div', 'text-xs text-zinc-400 mt-0.5', 'Ubuntu Server · PHP + MariaDB'));
      aside.append(brand);

      const nav = el('nav', 'flex flex-col gap-1 text-sm');
      const tabs = [
        ['personas', 'Personas y DNI'],
        ['vehiculos', 'Vehículos'],
        ['multas', 'Multas']
      ];
      if (state.user.rol === 'admin') tabs.push(['admin', 'Administración']);

      tabs.forEach(([id, label]) => {
        const active = state.tab === id;
        const btn = el('button', active
          ? 'text-left px-3 py-2.5 rounded-lg bg-red-600 text-white font-medium'
          : 'text-left px-3 py-2.5 rounded-lg text-zinc-300 hover:bg-white/5', label);
        btn.onclick = () => { state.tab = id; state.selectedPersona = null; renderShell(); loadTab(); };
        nav.append(btn);
      });
      aside.append(nav);

      const account = el('div', 'mt-auto pt-4 border-t border-white/10 space-y-2');
      account.append(el('div', 'text-xs font-medium text-white', state.user.nombre_completo));
      account.append(el('div', 'text-xs text-red-400 mono', `${state.user.username} · ${state.user.rol}`));
      const btns = el('div', 'flex gap-2 pt-1');
      const chPass = el('button', 'px-2.5 py-1.5 rounded border border-white/10 text-xs text-zinc-300 hover:bg-white/5', 'Cambiar clave');
      chPass.onclick = changeMyPassword;
      const logout = el('button', 'px-2.5 py-1.5 rounded border border-white/10 text-xs text-zinc-400 hover:text-red-400', 'Salir');
      logout.onclick = async () => {
        await api('api/auth.php?action=logout', { method: 'POST' }).catch(() => {});
        state.token = null; state.user = null; renderShell();
      };
      btns.append(chPass, logout);
      account.append(btns);
      aside.append(account);

      const main = el('main', 'flex-1 p-6 lg:p-8 overflow-y-auto');
      const container = el('div', 'max-w-7xl mx-auto');
      container.id = 'viewContainer';
      main.append(container);
      shell.append(aside, main);
      root.append(shell);
      loadTab();
    }

    function renderLogin(root) {
      const wrap = el('div', 'min-h-screen flex items-center justify-center p-4');
      const card = el('div', 'w-full max-w-md bg-[#141419] border border-white/10 rounded-xl p-7 space-y-4');
      card.append(el('h1', 'text-xl font-bold text-white', state.needsSetup ? 'Configurar Administrador' : 'Iniciar Sesión — CrimsonDB'));
      const form = el('form', 'space-y-3');

      const u = el('input', 'w-full bg-[#09090b] border border-white/10 rounded-lg px-3 py-2 text-sm text-white');
      u.placeholder = 'Usuario'; u.required = true;
      if (state.needsSetup) u.value = 'admin';

      const n = el('input', 'w-full bg-[#09090b] border border-white/10 rounded-lg px-3 py-2 text-sm text-white');
      n.placeholder = 'Nombre completo'; n.value = 'Administrador';

      const p = el('input', 'w-full bg-[#09090b] border border-white/10 rounded-lg px-3 py-2 text-sm text-white');
      p.type = 'password'; p.placeholder = 'Contraseña'; p.required = true;

      const errBox = el('div', 'text-xs text-red-400 hidden');
      const submit = el('button', 'w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium text-white', state.needsSetup ? 'Crear Admin y Entrar' : 'Entrar');
      submit.type = 'submit';

      form.append(u);
      if (state.needsSetup) form.append(n);
      form.append(p, errBox, submit);
      form.onsubmit = async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        try {
          const action = state.needsSetup ? 'setup' : 'login';
          const res = await api('api/auth.php?action=' + action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u.value, nombre_completo: n.value, password: p.value })
          });
          state.token = res.token;
          state.user = res.user;
          state.needsSetup = false;
          renderShell();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
        }
      };
      card.append(form);
      wrap.append(card);
      root.append(wrap);
    }

    async function changeMyPassword() {
      const current_password = prompt('Contraseña actual:');
      if (!current_password) return;
      const new_password = prompt('Nueva contraseña (mínimo 6 caracteres):');
      if (!new_password) return;
      try {
        await api('api/auth.php?action=change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password, new_password })
        });
        alert('Contraseña actualizada correctamente.');
      } catch (e) {
        alert(e.message);
      }
    }

    async function loadTab() {
      const root = document.getElementById('viewContainer');
      if (!root) return;
      root.replaceChildren(el('div', 'text-sm text-zinc-400', 'Cargando...'));
      const canEdit = state.user.rol === 'editor' || state.user.rol === 'admin';

      if (state.tab === 'personas') {
        if (state.selectedPersona) {
          state.selectedPersona = await api('api/personas.php?id=' + encodeURIComponent(state.selectedPersona.id));
          renderPersonaDetail(root, canEdit);
        } else {
          state.personas = await api('api/personas.php?q=' + encodeURIComponent(state.query));
          renderPersonasList(root, canEdit);
        }
      } else if (state.tab === 'vehiculos') {
        state.vehiculos = await api('api/vehiculos.php');
        renderVehiculos(root, canEdit);
      } else if (state.tab === 'multas') {
        state.multas = await api('api/multas.php');
        state.personas = await api('api/personas.php');
        state.vehiculos = await api('api/vehiculos.php');
        renderMultas(root, canEdit);
      } else if (state.tab === 'admin' && state.user.rol === 'admin') {
        state.usuarios = await api('api/usuarios.php');
        renderAdmin(root);
      }
    }

    function renderPersonasList(root, canEdit) {
      root.replaceChildren();
      const head = el('div', 'flex flex-wrap items-center justify-between gap-4 mb-6');
      head.append(el('h1', 'text-2xl font-semibold text-white', 'Directorio de Personas'));
      const controls = el('div', 'flex items-center gap-3');
      const search = el('input', 'px-3 py-2 rounded-lg bg-[#141419] border border-white/10 text-sm text-white');
      search.placeholder = 'Buscar DNI, soporte, nombre...';
      search.value = state.query;
      search.onkeydown = (e) => { if (e.key === 'Enter') { state.query = search.value; loadTab(); } };
      controls.append(search);
      if (canEdit) {
        const addBtn = el('button', 'px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium text-white', 'Nueva Persona');
        addBtn.onclick = () => openPersonaForm();
        controls.append(addBtn);
      }
      head.append(controls);
      root.append(head);

      const box = el('div', 'bg-[#141419] border border-white/10 rounded-xl overflow-hidden');
      const table = el('table', 'w-full text-sm text-left');
      const tbody = el('tbody', 'divide-y divide-white/5');
      state.personas.forEach(p => {
        const tr = el('tr', 'hover:bg-white/[0.03] cursor-pointer');
        tr.onclick = () => { state.selectedPersona = p; state.selectedDocId = null; loadTab(); };
        tr.append(el('td', 'px-4 py-3 font-medium text-white', p.apellidos + ', ' + p.nombre));
        tr.append(el('td', 'px-4 py-3 mono text-red-400', p.dni + (p.num_soporte ? ' · ' + p.num_soporte : '')));
        tr.append(el('td', 'px-4 py-3 text-zinc-400', [p.telefono, p.email].filter(Boolean).join(' · ') || '—'));
        tr.append(el('td', 'px-4 py-3 mono text-xs text-zinc-300', `${p.total_documentos || 0} docs · ${p.total_vehiculos || 0} veh · ${p.total_multas || 0} multas`));
        tbody.append(tr);
      });
      table.append(tbody);
      box.append(table);
      root.append(box);
    }

    function renderPersonaDetail(root, canEdit) {
      const p = state.selectedPersona;
      root.replaceChildren();
      const top = el('div', 'flex items-center justify-between gap-4 mb-6');
      const back = el('button', 'px-3 py-1.5 rounded-lg border border-white/10 text-sm text-zinc-300', '← Volver');
      back.onclick = () => { state.selectedPersona = null; state.cropEditing = false; loadTab(); };
      top.append(back);
      if (canEdit) {
        const editBtn = el('button', 'px-4 py-2 rounded-lg bg-red-600 text-sm font-medium text-white', 'Editar Persona');
        editBtn.onclick = () => openPersonaForm(p);
        top.append(editBtn);
      }
      root.append(top);

      const layout = el('div', 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start');
      const left = el('div', 'lg:col-span-7 space-y-5');
      const right = el('div', 'lg:col-span-5 bg-[#141419] border border-white/10 rounded-xl p-5 sticky top-6');

      const card = el('div', 'bg-[#141419] border border-white/10 rounded-xl p-6');
      card.append(el('h1', 'text-2xl font-semibold text-white', p.nombre + ' ' + p.apellidos));
      card.append(el('div', 'mono text-sm text-red-400 mt-1', `DNI: ${p.dni}${p.num_soporte ? ' · Soporte: ' + p.num_soporte : ''}`));
      const grid = el('div', 'grid grid-cols-2 gap-3 mt-4 text-xs text-zinc-300');
      [
        ['Nacimiento', p.fecha_nacimiento || '—'],
        ['Validez DNI', p.fecha_validez || '—'],
        ['Lugar nac.', p.lugar_nacimiento || '—'],
        ['Teléfono', p.telefono || '—'],
        ['Correo', p.email || '—'],
        ['Domicilio', [p.direccion, p.ciudad].filter(Boolean).join(', ') || '—']
      ].forEach(([k, v]) => {
        const b = el('div');
        b.append(el('div', 'text-zinc-500', k));
        b.append(el('div', 'mt-0.5 text-sm', v));
        grid.append(b);
      });
      card.append(grid);
      left.append(card);

      const docsBox = el('div', 'bg-[#141419] border border-white/10 rounded-xl p-5');
      const dh = el('div', 'flex items-center justify-between mb-3');
      dh.append(el('h2', 'text-base font-semibold text-white', `Documentos (${p.documentos.length})`));
      if (canEdit) {
        const up = el('button', 'px-3 py-1.5 rounded-lg bg-red-600 text-xs font-medium text-white', 'Subir Documento');
        up.onclick = () => openUploadModal(p.id);
        dh.append(up);
      }
      docsBox.append(dh);
      p.documentos.forEach(d => {
        const row = el('div', 'py-2 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] px-2 rounded');
        row.onclick = () => { state.selectedDocId = d.id; state.cropEditing = false; renderPersonaDetail(root, canEdit); };
        row.append(el('span', 'text-sm text-white', `${d.tipo}: ${d.titulo}`));
        docsBox.append(row);
      });
      left.append(docsBox);

      const activeDoc = p.documentos.find(d => d.id === state.selectedDocId) || p.documentos[0] || null;
      right.append(el('h2', 'text-base font-semibold text-white mb-3', 'Visor de DNI / Documento'));
      if (!activeDoc) {
        right.append(el('div', 'h-56 rounded border border-dashed border-white/10 flex items-center justify-center text-xs text-zinc-500', 'Sin documentos'));
      } else {
        const cx = Number(activeDoc.crop_x || 0), cy = Number(activeDoc.crop_y || 0);
        const cw = Math.max(5, Number(activeDoc.crop_w || 100)), ch = Math.max(5, Number(activeDoc.crop_h || 100));
        const vp = el('div', 'relative w-full overflow-hidden rounded-lg border border-white/10 bg-black');
        vp.style.aspectRatio = String((cw / ch) * 1.33);
        const img = el('img', 'absolute max-w-none');
        img.src = activeDoc.archivo_url;
        img.style.width = (10000 / cw) + '%'; img.style.height = (10000 / ch) + '%';
        img.style.left = (-cx * 100 / cw) + '%'; img.style.top = (-cy * 100 / ch) + '%';
        vp.append(img);
        right.append(vp);
      }

      layout.append(left, right);
      root.append(layout);
    }

    function openPersonaForm(existing = null) {
      const nombre = prompt('Nombre:', existing ? existing.nombre : ''); if (nombre === null) return;
      const apellidos = prompt('Apellidos:', existing ? existing.apellidos : ''); if (apellidos === null) return;
      const dni = prompt('Número DNI:', existing ? existing.dni : ''); if (dni === null) return;
      const num_soporte = prompt('Nº Soporte:', existing ? (existing.num_soporte || '') : '') || '';
      const fecha_nacimiento = prompt('Fecha nacimiento (AAAA-MM-DD):', existing ? (existing.fecha_nacimiento || '') : '') || '';
      const fecha_validez = prompt('Fecha validez DNI (AAAA-MM-DD):', existing ? (existing.fecha_validez || '') : '') || '';
      const lugar_nacimiento = prompt('Lugar de nacimiento:', existing ? (existing.lugar_nacimiento || '') : '') || '';
      const telefono = prompt('Teléfono:', existing ? (existing.telefono || '') : '') || '';
      const email = prompt('Correo electrónico:', existing ? (existing.email || '') : '') || '';
      const payload = { nombre, apellidos, dni, num_soporte, fecha_nacimiento, fecha_validez, lugar_nacimiento, telefono, email };
      const url = existing ? 'api/personas.php?id=' + existing.id : 'api/personas.php';
      api(url, { method: existing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(() => loadTab())
        .catch(e => alert(e.message));
    }

    function openUploadModal(personaId) {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*,application/pdf';
      input.onchange = async () => {
        if (!input.files || !input.files[0]) return;
        const titulo = prompt('Título:', input.files[0].name) || input.files[0].name;
        const tipo = prompt('Tipo (DNI, Declaración, Permiso Circulación, Otro):', 'DNI') || 'DNI';
        const fd = new FormData();
        fd.append('persona_id', String(personaId));
        fd.append('titulo', titulo);
        fd.append('tipo', tipo);
        fd.append('es_principal_dni', tipo === 'DNI' ? '1' : '0');
        fd.append('archivo', input.files[0]);
        await api('api/documentos.php', { method: 'POST', body: fd });
        loadTab();
      };
      input.click();
    }

    function renderVehiculos(root, canEdit) {
      root.replaceChildren();
      root.append(el('h1', 'text-2xl font-semibold text-white mb-6', 'Vehículos'));
      const box = el('div', 'bg-[#141419] border border-white/10 rounded-xl overflow-hidden');
      const table = el('table', 'w-full text-sm text-left');
      const tbody = el('tbody', 'divide-y divide-white/5');
      state.vehiculos.forEach(v => {
        const tr = el('tr');
        tr.append(el('td', 'px-4 py-3 mono text-red-400 font-semibold', v.matricula));
        tr.append(el('td', 'px-4 py-3 text-white', v.marca + ' ' + v.modelo));
        tr.append(el('td', 'px-4 py-3 text-zinc-300', v.persona_nombre || 'Sin asignar'));
        tbody.append(tr);
      });
      table.append(tbody); box.append(table); root.append(box);
    }

    function renderMultas(root, canEdit) {
      root.replaceChildren();
      const head = el('div', 'flex items-center justify-between mb-6');
      head.append(el('h1', 'text-2xl font-semibold text-white', 'Multas'));
      if (canEdit) {
        const btn = el('button', 'px-4 py-2 rounded-lg bg-red-600 text-sm font-medium text-white', 'Subir Multa');
        btn.onclick = () => {
          const input = document.createElement('input');
          input.type = 'file'; input.accept = 'image/*,application/pdf';
          input.onchange = async () => {
            const personaId = prompt('ID Persona:', String(state.personas[0]?.id || '1'));
            const vehiculoId = prompt('ID Vehículo (opcional):', '');
            const numero = prompt('Nº Expediente:', 'EXP-2026-001');
            const concepto = prompt('Concepto:', 'Infracción');
            if (!personaId || !numero || !concepto) return;
            const fd = new FormData();
            fd.append('persona_id', personaId);
            if (vehiculoId) fd.append('vehiculo_id', vehiculoId);
            fd.append('numero_expediente', numero);
            fd.append('concepto', concepto);
            fd.append('fecha_infraccion', new Date().toISOString().slice(0, 10));
            if (input.files && input.files[0]) fd.append('archivo', input.files[0]);
            await api('api/multas.php', { method: 'POST', body: fd });
            loadTab();
          };
          input.click();
        };
        head.append(btn);
      }
      root.append(head);
      const box = el('div', 'bg-[#141419] border border-white/10 rounded-xl overflow-hidden');
      const table = el('table', 'w-full text-sm text-left');
      const tbody = el('tbody', 'divide-y divide-white/5');
      state.multas.forEach(m => {
        const tr = el('tr');
        tr.append(el('td', 'px-4 py-3 mono text-zinc-300', m.numero_expediente));
        tr.append(el('td', 'px-4 py-3 text-white', m.concepto));
        tr.append(el('td', 'px-4 py-3 text-zinc-300', [m.persona_nombre, m.vehiculo_matricula].filter(Boolean).join(' · ')));
        tr.append(el('td', 'px-4 py-3 text-zinc-300', m.estado));
        tbody.append(tr);
      });
      table.append(tbody); box.append(table); root.append(box);
    }

    function renderAdmin(root) {
      root.replaceChildren();
      const head = el('div', 'flex items-center justify-between mb-6');
      head.append(el('h1', 'text-2xl font-semibold text-white', 'Administración de Usuarios'));
      const add = el('button', 'px-4 py-2 rounded-lg bg-red-600 text-sm font-medium text-white', 'Nuevo Usuario');
      add.onclick = async () => {
        const username = prompt('Usuario:');
        const nombre_completo = prompt('Nombre completo:');
        const rol = prompt('Rol (consulta, editor, admin):', 'consulta');
        const password = prompt('Contraseña (mín 6 caracteres):');
        if (!username || !nombre_completo || !password) return;
        await api('api/usuarios.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, nombre_completo, rol, password })
        });
        loadTab();
      };
      head.append(add);
      root.append(head);
      const box = el('div', 'bg-[#141419] border border-white/10 rounded-xl overflow-hidden');
      const table = el('table', 'w-full text-sm text-left');
      const tbody = el('tbody', 'divide-y divide-white/5');
      state.usuarios.forEach(u => {
        const tr = el('tr');
        tr.append(el('td', 'px-4 py-3 mono text-white', u.username));
        tr.append(el('td', 'px-4 py-3 text-zinc-300', u.nombre_completo));
        tr.append(el('td', 'px-4 py-3 text-red-400', u.rol));
        tbody.append(tr);
      });
      table.append(tbody); box.append(table); root.append(box);
    }

    boot();
  </script>
</body>
</html>
