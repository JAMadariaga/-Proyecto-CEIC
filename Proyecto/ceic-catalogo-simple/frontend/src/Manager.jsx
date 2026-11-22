import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import logo from '/logo.png'
import { formatPrecio } from './talleres'

const EMPTY_FORM = { nombre: '', apellido: '', correo: '', password: '', id_taller: '', descripcion: '', direccion: '', name: '', description: '', price: '', stock: '0', workshop_id: '', image: null, activo: true, tipo: 'producto', currentPassword: '', newPassword: '', confirmPassword: '' }

const formatIsoLocal = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const getPresetRange = (days) => {
  const end = new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - (days - 1))
  return { from: formatIsoLocal(start), to: formatIsoLocal(end), preset: days }
}

const formatShortDate = (isoDate) => {
  if (!isoDate) return '—'
  const [, month, day] = isoDate.split('-')
  return `${day}/${month}`
}
async function responseData(response) {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.error || 'No se pudo completar la operación')
    error.status = response.status
    throw error
  }
  return data
}

async function requestApi(token, url, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json'
  return responseData(await fetch(url, { ...options, headers }))
}

function Manager() {
  const [token, setToken] = useState(localStorage.getItem('ceic_token') || '')
  const [profile, setProfile] = useState(null)
  const [checking, setChecking] = useState(Boolean(localStorage.getItem('ceic_token')))
  const [login, setLogin] = useState({ username: '', password: '' })
  const [loginError, setLoginError] = useState('')
  const [section, setSection] = useState('dashboard')
  const [workshops, setWorkshops] = useState([])
  const [users, setUsers] = useState([])
  const [products, setProducts] = useState([])
  const [stats, setStats] = useState(null)
  const [qrSource, setQrSource] = useState('feria')
  const [qrRange, setQrRange] = useState(() => getPresetRange(7))
  const [qrSourceFilter, setQrSourceFilter] = useState('')
  const [showVisitorsSeries, setShowVisitorsSeries] = useState(true)
  const [showQrSeries, setShowQrSeries] = useState(true)
  const [qrAnalytics, setQrAnalytics] = useState(null)
  const [qrAnalyticsKey, setQrAnalyticsKey] = useState('')
  const [qrAnalyticsError, setQrAnalyticsError] = useState('')
  const qrCanvasRef = useRef(null)
  const [search, setSearch] = useState('')
  const [workshopFilter, setWorkshopFilter] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [loadingData, setLoadingData] = useState(true)
  const [notice, setNotice] = useState('')

  const clearSession = (errorMessage = '') => {
    localStorage.removeItem('ceic_token')
    setToken('')
    setProfile(null)
    setProducts([])
    setUsers([])
    setWorkshops([])
    setStats(null)
    setModal(null)
    setNotice('')
    if (errorMessage) setLoginError(errorMessage)
  }

  useEffect(() => {
    if (!token) return
    requestApi(token, '/api/me')
      .then((data) => {
        setProfile(data)
        setSection(data.role === 'admin' ? 'dashboard' : 'workshop')
      })
      .catch(() => {
        clearSession()
      })
      .finally(() => setChecking(false))
  }, [token])

  useEffect(() => {
    if (!profile || profile.role !== 'admin') return
    Promise.all([
      requestApi(token, '/api/admin/workshops'),
      requestApi(token, '/api/admin/users'),
      requestApi(token, '/api/admin/products'),
      requestApi(token, '/api/admin/stats'),
    ]).then(([nextWorkshops, nextUsers, nextProducts, nextStats]) => {
      setWorkshops(nextWorkshops)
      setUsers(nextUsers)
      setProducts(nextProducts)
      setStats(nextStats)
    }).catch((error) => {
      if (error.status === 401) clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
      else setNotice(error.message)
    }).finally(() => setLoadingData(false))
  }, [profile, token])

  const qrQueryKey = `${qrRange.from}|${qrRange.to}|${qrSourceFilter}`
  const qrAnalyticsLoading = Boolean(profile?.role === 'admin' && qrRange.from && qrRange.to && qrAnalyticsKey !== qrQueryKey && !qrAnalyticsError)

  useEffect(() => {
    if (!profile || profile.role !== 'admin' || !token) return
    if (!qrRange.from || !qrRange.to) return
    let cancelled = false
    const params = new URLSearchParams({ from: qrRange.from, to: qrRange.to })
    if (qrSourceFilter) params.set('source', qrSourceFilter)
    requestApi(token, `/api/admin/qr-analytics?${params.toString()}`)
      .then((data) => {
        if (!cancelled) {
          setQrAnalytics(data)
          setQrAnalyticsError('')
          setQrAnalyticsKey(qrQueryKey)
        }
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) {
          clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
        } else {
          setQrAnalyticsError(error.message || 'No se pudo cargar la gráfica')
        }
      })
    return () => { cancelled = true }
  }, [profile, token, qrRange.from, qrRange.to, qrSourceFilter, qrQueryKey])

  useEffect(() => {
    if (profile?.role !== 'user' || !profile.workshop) return
    requestApi(token, '/api/my/products')
      .then(setProducts)
      .catch((error) => {
        if (error.status === 401) clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
        else setNotice(error.message)
      })
      .finally(() => setLoadingData(false))
  }, [profile, token])

  useEffect(() => {
    if (!token || !profile) return

    const verifySession = () => {
      if (profile.role === 'admin' && section === 'dashboard') {
        const params = new URLSearchParams({ from: qrRange.from, to: qrRange.to })
        if (qrSourceFilter) params.set('source', qrSourceFilter)
        Promise.all([
          requestApi(token, '/api/admin/stats'),
          requestApi(token, `/api/admin/qr-analytics?${params.toString()}`),
        ])
          .then(([nextStats, nextAnalytics]) => {
            setStats(nextStats)
            setQrAnalytics(nextAnalytics)
          })
          .catch((error) => {
            if (error.status === 401) {
              clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
            }
          })
      } else {
        requestApi(token, '/api/me')
          .catch((error) => {
            if (error.status === 401) {
              clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
            }
          })
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') verifySession()
    }
    const handleStorage = (event) => {
      if (event.key === 'ceic_token' && !event.newValue) {
        clearSession('Tu sesión fue cerrada desde otra pestaña.')
      }
    }

    const interval = setInterval(verifySession, 10000)
    window.addEventListener('focus', verifySession)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('storage', handleStorage)

    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', verifySession)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('storage', handleStorage)
    }
  }, [token, profile, section, qrRange.from, qrRange.to, qrSourceFilter])

  const filteredWorkshops = useMemo(() => workshops.filter((item) =>
    `${item.nombre} ${item.descripcion || ''}`.toLowerCase().includes(search.toLowerCase())), [workshops, search])
  const filteredUsers = useMemo(() => users.filter((item) =>
    `${item.nombre} ${item.apellido || ''} ${item.correo} ${item.taller_nombre || ''}`.toLowerCase().includes(search.toLowerCase())), [users, search])
  const filteredProducts = useMemo(() => products.filter((item) => {
    const matchesText = `${item.name} ${item.description || ''} ${item.workshop_name || ''}`.toLowerCase().includes(search.toLowerCase())
    const matchesWorkshop = !workshopFilter || String(item.workshop_id) === workshopFilter
    return matchesText && matchesWorkshop
  }), [products, search, workshopFilter])
  const qrValue = `${window.location.origin}/qr?src=${encodeURIComponent(qrSource.trim() || 'general')}`

  const downloadQr = () => {
    const canvas = qrCanvasRef.current
    if (!canvas) return
    const anchor = document.createElement('a')
    const filenameSource = (qrSource.trim() || 'general').replace(/[^a-z0-9_-]/gi, '-')
    anchor.href = canvas.toDataURL('image/png')
    anchor.download = `catalogo-qr-${filenameSource}.png`
    anchor.click()
  }

  const refresh = async (type) => {
    if (type === 'workshops' || type === 'all') setWorkshops(await requestApi(token, '/api/admin/workshops'))
    if (type === 'users' || type === 'all') setUsers(await requestApi(token, '/api/admin/users'))
    if (type === 'products' || type === 'all') setProducts(await requestApi(token, profile?.role === 'admin' ? '/api/admin/products' : '/api/my/products'))
    if (type === 'stats' || type === 'all') setStats(await requestApi(token, '/api/admin/stats'))
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    setLoginError('')
    setBusy(true)
    try {
      const data = await responseData(await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(login),
      }))
      localStorage.setItem('ceic_token', data.token)
      setToken(data.token)
      setLogin({ username: '', password: '' })
      const me = await responseData(await fetch('/api/me', { headers: { Authorization: `Bearer ${data.token}` } }))
      setProfile(me)
      setSection(me.role === 'admin' ? 'dashboard' : 'workshop')
    } catch (error) {
      setLoginError(error.message || 'No se pudo iniciar sesión')
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    try { await requestApi(token, '/api/logout', { method: 'POST' }) } catch { /* token is removed locally either way */ }
    clearSession()
  }

  const openForm = (type, item = null) => {
    const initial = { ...EMPTY_FORM }
    if (type === 'workshop' && item) Object.assign(initial, { nombre: item.nombre, descripcion: item.descripcion || '', direccion: item.direccion || '', activo: item.activo })
    if (type === 'user' && item) Object.assign(initial, { nombre: item.nombre, apellido: item.apellido || '', correo: item.correo, id_taller: item.id_taller || '', activo: item.activo })
    if (type === 'product' && item) Object.assign(initial, { name: item.name, description: item.description || '', price: String(item.price), stock: String(item.stock || 0), workshop_id: String(item.workshop_id), image: null, tipo: item.tipo || 'producto' })
    if (type === 'product' && !item && profile?.role === 'user') initial.workshop_id = String(profile.workshop?.id_taller || '')
    if (type === 'password') Object.assign(initial, { currentPassword: '', newPassword: '', confirmPassword: '' })
    setForm(initial)
    setModal({ type, item })
    setNotice('')
  }

  const saveForm = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const { type, item } = modal
      if (type === 'password') {
        if (!form.currentPassword) throw new Error('Debes ingresar tu contraseña actual')
        if (!form.newPassword || form.newPassword.length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres')
        if (form.newPassword !== form.confirmPassword) throw new Error('Las nuevas contraseñas no coinciden')
        await requestApi(token, '/api/admin/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword: form.currentPassword, newPassword: form.newPassword }),
        })
        setModal(null)
        setNotice('')
        await logout()
        return
      }
      let url
      let method
      let body
      if (type === 'workshop') {
        url = item ? `/api/admin/workshops/${item.id_taller}` : '/api/admin/workshops'
        method = item ? 'PUT' : 'POST'
        body = JSON.stringify({ nombre: form.nombre, descripcion: form.descripcion, direccion: form.direccion, activo: form.activo })
      } else if (type === 'user') {
        url = item ? `/api/admin/users/${item.id_usuario}` : '/api/admin/users'
        method = item ? 'PUT' : 'POST'
        body = JSON.stringify({ nombre: form.nombre, apellido: form.apellido, correo: form.correo, password: form.password, id_taller: form.id_taller || null, activo: form.activo })
      } else {
        const fields = new FormData()
        fields.append('name', form.name)
        fields.append('description', form.description)
        fields.append('price', form.price)
        fields.append('tipo', form.tipo)
        fields.append('stock', form.tipo === 'servicio' ? '0' : form.stock)
        if (profile.role === 'admin') fields.append('workshop_id', form.workshop_id)
        if (form.image) fields.append('image', form.image)
        url = profile.role === 'admin'
          ? (item ? `/api/products/${item.id}` : '/api/products')
          : (item ? `/api/my/products/${item.id}` : '/api/my/products')
        method = item ? 'PUT' : 'POST'
        body = fields
      }
      await requestApi(token, url, { method, body })
      await refresh(type === 'workshop' ? 'workshops' : type === 'user' ? 'users' : 'products')
      if (profile.role === 'admin') await refresh('stats')
      setModal(null)
      setNotice('Cambios guardados correctamente')
    } catch (error) {
      if (error.status === 401 && (modal?.type !== 'password' || error.message === 'No autorizado')) {
        clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
      } else {
        setNotice(error.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const removeItem = async (type, item) => {
    const label = type === 'workshop' ? item.nombre : type === 'user' ? `${item.nombre} ${item.apellido || ''}` : item.name
    const consequence = type === 'workshop'
      ? ` Los usuarios asignados quedarán sin taller.${item.productos ? ' Como tiene productos, el servidor rechazará la eliminación.' : ''}`
      : ' Esta acción no se puede deshacer.'
    if (!window.confirm(`¿Eliminar ${label.trim()}?${consequence}`)) return
    const url = type === 'workshop'
      ? `/api/admin/workshops/${item.id_taller}`
      : type === 'user'
        ? `/api/admin/users/${item.id_usuario}`
        : profile.role === 'admin' ? `/api/products/${item.id}` : `/api/my/products/${item.id}`
    try {
      await requestApi(token, url, { method: 'DELETE' })
      await refresh(type === 'workshop' ? 'workshops' : type === 'user' ? 'users' : 'products')
      if (profile.role === 'admin') await refresh('stats')
      setNotice('Registro eliminado')
    } catch (error) {
      if (error.status === 401) {
        clearSession('Tu sesión fue cerrada porque la contraseña cambió o expiró. Inicia sesión nuevamente.')
      } else {
        setNotice(error.message)
      }
    }
  }

  if (checking) return <main className="manager-loading">Verificando sesión...</main>
  if (!profile) return (
    <main className="manager-login">
      <form className="manager-login-panel" onSubmit={handleLogin}>
        <a href="/" className="manager-back">← Catálogo</a>
        <img src={logo} alt="Logo CEIC" />
        <p className="manager-eyebrow">CEIC · GESTIÓN</p>
        <h1>Iniciar sesión</h1>
        <label>Correo<input type="text" autoComplete="username" value={login.username} onChange={(event) => setLogin({ ...login, username: event.target.value })} required /></label>
        <label>Contraseña<input type="password" autoComplete="current-password" value={login.password} onChange={(event) => setLogin({ ...login, password: event.target.value })} required /></label>
        {loginError && <p className="manager-error" role="alert">{loginError}</p>}
        <button className="manager-primary" disabled={busy}>{busy ? 'Ingresando...' : 'Ingresar'}</button>
      </form>
    </main>
  )

  if (profile.role === 'user' && !profile.workshop) return (
    <main className="manager-login"><section className="manager-login-panel">
      <img src={logo} alt="Logo CEIC" /><p className="manager-eyebrow">CUENTA ACTIVA</p>
      <h1>Sin taller asignado</h1><p>Tu cuenta aún no tiene un taller asociado. Contacta al administrador para solicitar una asignación.</p>
      <button className="manager-primary" onClick={logout}>Cerrar sesión</button>
    </section></main>
  )

  const adminNav = [
    ['dashboard', 'Resumen'], ['workshops', 'Talleres'], ['users', 'Usuarios'], ['products', 'Productos y servicios'],
  ]
  const nav = profile.role === 'admin' ? adminNav : [['workshop', 'Mi taller']]
  const sectionTitle = ({ dashboard: 'Resumen', workshops: 'Talleres', users: 'Usuarios', products: 'Productos y servicios', workshop: profile.workshop?.nombre })[section]

  return (
    <div className="manager-shell">
      <aside className="manager-sidebar">
        <a className="manager-brand" href="/"><img src={logo} alt="CEIC" /><span>CEIC<span>Gestión</span></span></a>
        <nav aria-label="Navegación principal">{nav.map(([id, label]) => <button key={id} className={section === id ? 'selected' : ''} onClick={() => { setSection(id); setSearch(''); setNotice('') }}>{label}</button>)}</nav>
        <div className="manager-side-bottom">
          <a href="/" target="_blank" rel="noreferrer">Ver catálogo</a>
          {profile.role === 'admin' && <button type="button" onClick={() => openForm('password')}>Cambiar contraseña</button>}
          <button onClick={logout}>Cerrar sesión</button>
        </div>
      </aside>
      <main className="manager-main">
        <header className="manager-topbar">
          <div>
            <span className="manager-eyebrow">{profile.role === 'admin' ? 'ADMINISTRACIÓN' : 'TALLER'}</span>
            <h1>{sectionTitle}</h1>
          </div>
          <div className="manager-identity">
            <span>{profile.username}</span>
            <span>{profile.role === 'admin' ? 'Administrador' : profile.workshop.nombre}</span>
            {profile.role === 'admin' && (
              <button type="button" className="manager-identity-btn" onClick={() => openForm('password')}>
                Cambiar contraseña
              </button>
            )}
          </div>
        </header>
        <section className="manager-content">
          {notice && <p className="manager-notice" role="status">{notice}<button aria-label="Cerrar mensaje" onClick={() => setNotice('')}>×</button></p>}

          {section === 'dashboard' && profile.role === 'admin' && <>
            <div className="manager-stats">
              {[
                ['Talleres', stats?.workshops],
                ['Usuarios', stats?.users],
                ['Productos y servicios', stats?.products],
                ['En línea ahora', stats?.onlineVisitors],
              ].map(([label, value]) => (
                <article key={label} className={label === 'En línea ahora' ? 'manager-stat-live' : ''}>
                  <span>{label}</span>
                  <strong>{value ?? '—'}</strong>
                </article>
              ))}
            </div>
            <h2>Administración</h2>
            <div className="manager-shortcuts">
              {adminNav.slice(1).map(([id, label]) => <button key={id} onClick={() => setSection(id)}><span>{label}</span><strong>{id === 'workshops' ? workshops.length : id === 'users' ? users.length : products.length}</strong><small>Gestionar {label.toLowerCase()} →</small></button>)}
            </div>
            <section className="manager-qr">
              <div className="manager-qr-heading">
                <div><h2>Código QR del catálogo</h2><p>Escaneos registrados: <strong>{stats?.qrScans ?? '—'}</strong></p></div>
              </div>
              <div className="qr-generator">
                <div className="qr-preview">
                  <QRCodeCanvas ref={qrCanvasRef} value={qrValue} size={216} level="H" marginSize={2} />
                </div>
                <div className="qr-controls">
                  <label htmlFor="qr-source">Origen del QR</label>
                  <input
                    id="qr-source"
                    type="text"
                    value={qrSource}
                    maxLength={50}
                    onChange={(event) => setQrSource(event.target.value)}
                  />
                  <p className="stats-link">{qrValue}</p>
                  <button className="qr-download" onClick={downloadQr}>
                    Descargar QR en PNG
                  </button>
                </div>
              </div>
            </section>
            <QrAnalyticsCard
              analytics={qrAnalytics}
              onlineVisitors={stats?.onlineVisitors ?? qrAnalytics?.onlineVisitors ?? 0}
              loading={qrAnalyticsLoading}
              error={qrAnalyticsError}
              range={qrRange}
              onSelectPreset={(days) => { setQrAnalyticsError(''); setQrRange(getPresetRange(days)) }}
              onChangeDate={(field, value) => { setQrAnalyticsError(''); setQrRange((prev) => ({ ...prev, [field]: value, preset: null })) }}
              sourceFilter={qrSourceFilter}
              onChangeSource={(value) => { setQrAnalyticsError(''); setQrSourceFilter(value) }}
              showVisitors={showVisitorsSeries}
              onToggleVisitors={setShowVisitorsSeries}
              showQr={showQrSeries}
              onToggleQr={setShowQrSeries}
            />
          </>}

          {section === 'workshop' && profile.role === 'user' && <>
            <section className="manager-workshop-summary"><span>INFORMACIÓN DEL TALLER</span><h2>{profile.workshop.nombre}</h2><p>{profile.workshop.descripcion || 'Sin descripción registrada'}</p>{profile.workshop.direccion && <p>{profile.workshop.direccion}</p>}</section>
            <div className="manager-list-heading"><h2>Productos y servicios</h2><button className="manager-primary" onClick={() => openForm('product')}>+ Nuevo producto o servicio</button></div>
            <ProductTable items={filteredProducts} onEdit={(item) => openForm('product', item)} onDelete={(item) => removeItem('product', item)} search={search} setSearch={setSearch} loading={loadingData} />
          </>}

          {section === 'workshops' && profile.role === 'admin' && <>
            <div className="manager-list-heading"><p>{workshops.length} talleres registrados</p><button className="manager-primary" onClick={() => openForm('workshop')}>+ Nuevo taller</button></div>
            <SearchInput value={search} onChange={setSearch} placeholder="Buscar talleres" />
            <div className="manager-table-wrap"><table><thead><tr><th>Taller</th><th>Dirección</th><th>Usuarios</th><th>Productos y servicios</th><th>Estado</th><th></th></tr></thead><tbody>
              {filteredWorkshops.map((item) => <tr key={item.id_taller}><td><strong>{item.nombre}</strong><small>{item.descripcion || 'Sin descripción'}</small></td><td>{item.direccion || '—'}</td><td>{item.usuarios}</td><td>{item.productos}</td><td><Status active={item.activo} /></td><td><div className="manager-row-actions"><button onClick={() => { setWorkshopFilter(String(item.id_taller)); setSection('products') }}>Productos</button><button onClick={() => { setSearch(item.nombre); setSection('users') }}>Usuarios</button><RowActions onEdit={() => openForm('workshop', item)} onDelete={() => removeItem('workshop', item)} /></div></td></tr>)}
            </tbody></table>{filteredWorkshops.length === 0 && <Empty text={loadingData ? 'Cargando talleres...' : 'No hay talleres que coincidan.'} />}</div>
          </>}

          {section === 'users' && profile.role === 'admin' && <>
            <div className="manager-list-heading"><p>{users.length} usuarios registrados</p><button className="manager-primary" onClick={() => openForm('user')}>+ Nuevo usuario</button></div>
            <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre, correo o taller" />
            <div className="manager-table-wrap"><table><thead><tr><th>Usuario</th><th>Correo</th><th>Taller asignado</th><th>Estado</th><th></th></tr></thead><tbody>
              {filteredUsers.map((item) => <tr key={item.id_usuario}><td><strong>{item.nombre} {item.apellido}</strong><small>Usuario de taller</small></td><td>{item.correo}</td><td>{item.taller_nombre || 'Sin asignar'}</td><td><Status active={item.activo} /></td><td><RowActions onEdit={() => openForm('user', item)} onDelete={() => removeItem('user', item)} /></td></tr>)}
            </tbody></table>{filteredUsers.length === 0 && <Empty text={loadingData ? 'Cargando usuarios...' : 'No hay usuarios que coincidan.'} />}</div>
          </>}

          {section === 'products' && profile.role === 'admin' && <>
            <div className="manager-list-heading"><p>{products.length} productos y servicios registrados</p><button className="manager-primary" onClick={() => openForm('product')}>+ Nuevo producto o servicio</button></div>
            <div className="manager-filters"><SearchInput value={search} onChange={setSearch} placeholder="Buscar productos o servicios" /><select aria-label="Filtrar por taller" value={workshopFilter} onChange={(event) => setWorkshopFilter(event.target.value)}><option value="">Todos los talleres</option>{workshops.map((item) => <option key={item.id_taller} value={item.id_taller}>{item.nombre}</option>)}</select></div>
            <ProductTable items={filteredProducts} onEdit={(item) => openForm('product', item)} onDelete={(item) => removeItem('product', item)} loading={loadingData} />
          </>}
        </section>
      </main>

      {modal && <div className="manager-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}><form className="manager-modal" onSubmit={saveForm}>
        <div className="manager-modal-heading"><h2>{modal.type === 'password' ? 'Cambiar contraseña de administrador' : `${modal.item ? 'Editar' : 'Crear'} ${modal.type === 'workshop' ? 'taller' : modal.type === 'user' ? 'usuario' : 'producto o servicio'}`}</h2><button type="button" aria-label="Cerrar" onClick={() => setModal(null)}>×</button></div>
        {modal.type === 'password' && <>
          <Field label="Contraseña actual">
            <input
              type="password"
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={(event) => setForm({ ...form, currentPassword: event.target.value })}
              required
            />
          </Field>
          <Field label="Nueva contraseña (mínimo 8 caracteres)">
            <input
              type="password"
              autoComplete="new-password"
              value={form.newPassword}
              onChange={(event) => setForm({ ...form, newPassword: event.target.value })}
              minLength="8"
              required
            />
          </Field>
          <Field label="Confirmar nueva contraseña">
            <input
              type="password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })}
              minLength="8"
              required
            />
          </Field>
        </>}
        {modal.type === 'workshop' && <>
          <Field label="Nombre"><input value={form.nombre} onChange={(event) => setForm({ ...form, nombre: event.target.value })} maxLength="100" required /></Field>
          <Field label="Descripción"><textarea value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} /></Field>
          <Field label="Dirección"><input value={form.direccion} onChange={(event) => setForm({ ...form, direccion: event.target.value })} maxLength="255" /></Field>
          {modal.item && <CheckField label="Taller activo" checked={form.activo} onChange={(activo) => setForm({ ...form, activo })} />}
        </>}
        {modal.type === 'user' && <>
          <div className="manager-form-grid"><Field label="Nombre"><input value={form.nombre} onChange={(event) => setForm({ ...form, nombre: event.target.value })} maxLength="100" required /></Field><Field label="Apellido"><input value={form.apellido} onChange={(event) => setForm({ ...form, apellido: event.target.value })} maxLength="100" /></Field></div>
          <Field label="Correo electrónico"><input type="email" value={form.correo} onChange={(event) => setForm({ ...form, correo: event.target.value })} required /></Field>
          <Field label={modal.item ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}><input type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} minLength="8" required={!modal.item} /></Field>
          <Field label="Taller asignado"><select value={form.id_taller} onChange={(event) => setForm({ ...form, id_taller: event.target.value })}><option value="">Sin taller</option>{workshops.filter((item) => item.activo).map((item) => <option key={item.id_taller} value={item.id_taller}>{item.nombre}</option>)}</select></Field>
          {modal.item && <CheckField label="Cuenta activa" checked={form.activo} onChange={(activo) => setForm({ ...form, activo })} />}
        </>}
        {modal.type === 'product' && <>
          <Field label="Tipo de ítem">
            <select value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })}>
              <option value="producto">Producto físico</option>
              <option value="servicio">Servicio</option>
            </select>
          </Field>
          <Field label="Nombre"><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength="150" required /></Field>
          <Field label="Descripción"><textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
          <div className="manager-form-grid">
            <Field label="Precio"><input type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required /></Field>
            {form.tipo === 'producto' && (
              <Field label="Stock"><input type="number" min="0" step="1" value={form.stock} onChange={(event) => setForm({ ...form, stock: event.target.value })} required /></Field>
            )}
          </div>
          {profile.role === 'admin' && <Field label="Taller"><select value={form.workshop_id} onChange={(event) => setForm({ ...form, workshop_id: event.target.value })} required><option value="">Seleccionar taller</option>{workshops.filter((item) => item.activo).map((item) => <option key={item.id_taller} value={item.id_taller}>{item.nombre}</option>)}</select></Field>}
          <Field label={modal.item ? 'Imagen (opcional)' : 'Imagen'}><input type="file" accept="image/*" onChange={(event) => setForm({ ...form, image: event.target.files?.[0] || null })} /></Field>
        </>}
        {notice && <p className="manager-error" role="alert">{notice}</p>}
        <div className="manager-modal-actions"><button type="button" onClick={() => setModal(null)}>Cancelar</button><button className="manager-primary" disabled={busy}>{busy ? 'Guardando...' : modal.type === 'password' ? 'Actualizar contraseña' : 'Guardar'}</button></div>
      </form></div>}
    </div>
  )
}

function ProductTable({ items, onEdit, onDelete, search, setSearch, loading }) {
  return <>
    {setSearch && <SearchInput value={search} onChange={setSearch} placeholder="Buscar productos o servicios" />}
    <div className="manager-table-wrap"><table><thead><tr><th>Producto / servicio</th><th>Taller</th><th>Precio</th><th>Stock</th><th></th></tr></thead><tbody>
      {items.map((item) => <tr key={item.id}><td className="manager-product-cell">{item.image_url && <img src={item.image_url} alt="" />}<span><strong>{item.name}</strong><small>{item.description || 'Sin descripción'}</small></span></td><td>{item.workshop_name || 'Mi taller'}</td><td>{formatPrecio(item.price)}</td><td>{item.stock}</td><td><RowActions onEdit={() => onEdit(item)} onDelete={() => onDelete(item)} /></td></tr>)}
    </tbody></table>{items.length === 0 && <Empty text={loading ? 'Cargando productos y servicios...' : 'No hay productos ni servicios que mostrar.'} />}</div>
  </>
}

function SearchInput({ value, onChange, placeholder }) {
  return <label className="manager-search"><span aria-hidden="true">⌕</span><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} /></label>
}

function RowActions({ onEdit, onDelete }) {
  return <div className="manager-row-actions"><button onClick={onEdit}>Editar</button><button onClick={onDelete}>Eliminar</button></div>
}

function Status({ active }) {
  return <span className={`manager-status ${active ? 'is-active' : 'is-inactive'}`}>{active ? 'Activo' : 'Inactivo'}</span>
}

function Empty({ text }) {
  return <p className="manager-empty">{text}</p>
}

function Field({ label, children }) {
  return <label className="manager-field"><span>{label}</span>{children}</label>
}

function CheckField({ label, checked, onChange }) {
  return <label className="manager-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}</label>
}

function QrAnalyticsCard({
  analytics,
  onlineVisitors,
  loading,
  error,
  range,
  onSelectPreset,
  onChangeDate,
  sourceFilter,
  onChangeSource,
  showVisitors,
  onToggleVisitors,
  showQr,
  onToggleQr,
}) {
  const series = analytics?.series || []
  const maxVal = Math.max(
    1,
    ...series.map((item) => Math.max(
      showVisitors ? (item.visitors ?? 0) : 0,
      showQr ? (item.qrScans ?? 0) : 0,
    )),
  )
  const yTicks = [maxVal, Math.round(maxVal / 2), 0]
  const labelStep = series.length > 20 ? Math.ceil(series.length / 10) : series.length > 12 ? 2 : 1
  const bestDay = series.reduce((best, item) => {
    const score = (item.visitors ?? 0) + (item.qrScans ?? 0)
    const bestScore = best ? (best.visitors ?? 0) + (best.qrScans ?? 0) : -1
    return score > bestScore ? item : best
  }, null)
  const formatDelta = (pct) => ({
    cls: pct > 0 ? 'is-up' : pct < 0 ? 'is-down' : 'is-flat',
    text: pct > 0 ? `+${pct}%` : `${pct}%`,
  })
  const qrDelta = formatDelta(analytics?.changePct ?? 0)
  const visitsDelta = formatDelta(analytics?.visitsChangePct ?? 0)
  const maxSourceTotal = Math.max(1, ...(analytics?.bySource || []).map((s) => s.total))

  return (
    <section className="manager-qr manager-analytics">
      <div className="analytics-header">
        <div>
          <div className="analytics-title-row">
            <h2>Personas en el catálogo y escaneos QR por día</h2>
            <span className="analytics-live-pill">
              <i aria-hidden="true" /> {onlineVisitors} en línea ahora
            </span>
          </div>
          <p>
            {analytics
              ? `Comparativa diaria del ${formatShortDate(analytics.range.from)} al ${formatShortDate(analytics.range.to)} (variación vs ${formatShortDate(analytics.previousRange.from)} – ${formatShortDate(analytics.previousRange.to)})`
              : 'Compara las personas que visitan el catálogo y los escaneos QR día por día'}
          </p>
        </div>
        <div className="analytics-presets" role="group" aria-label="Rango rápido">
          {[7, 14, 30].map((days) => (
            <button
              key={days}
              type="button"
              className={range.preset === days ? 'active' : ''}
              onClick={() => onSelectPreset(days)}
            >
              {days} días
            </button>
          ))}
        </div>
      </div>

      <div className="analytics-controls">
        <label>
          <span>Desde</span>
          <input
            type="date"
            value={range.from}
            max={range.to}
            onChange={(event) => onChangeDate('from', event.target.value)}
          />
        </label>
        <label>
          <span>Hasta</span>
          <input
            type="date"
            value={range.to}
            min={range.from}
            onChange={(event) => onChangeDate('to', event.target.value)}
          />
        </label>
        <label>
          <span>Origen QR</span>
          <select value={sourceFilter} onChange={(event) => onChangeSource(event.target.value)}>
            <option value="">Todos los orígenes</option>
            {(analytics?.sources || []).map((src) => (
              <option key={src} value={src}>{src}</option>
            ))}
          </select>
        </label>
        <div className="analytics-toggles">
          <label className="analytics-toggle">
            <input
              type="checkbox"
              checked={showVisitors}
              onChange={(event) => onToggleVisitors(event.target.checked)}
            />
            <span>Personas por día</span>
          </label>
          <label className="analytics-toggle">
            <input
              type="checkbox"
              checked={showQr}
              onChange={(event) => onToggleQr(event.target.checked)}
            />
            <span>Escaneos QR</span>
          </label>
        </div>
      </div>

      {error && <p className="manager-error" role="alert">{error}</p>}

      {analytics && (
        <>
          <div className="analytics-kpis">
            <article className="analytics-kpi-live">
              <span>Personas en línea ahora</span>
              <strong>{onlineVisitors}</strong>
            </article>
            <article>
              <span>Personas en el período</span>
              <div className="analytics-kpi-row">
                <strong>{analytics.visitsTotal ?? 0}</strong>
                <em className={`analytics-delta ${visitsDelta.cls}`}>{visitsDelta.text}</em>
              </div>
            </article>
            <article>
              <span>Escaneos QR en el período</span>
              <div className="analytics-kpi-row">
                <strong>{analytics.currentTotal ?? 0}</strong>
                <em className={`analytics-delta ${qrDelta.cls}`}>{qrDelta.text}</em>
              </div>
            </article>
            <article>
              <span>Día con más actividad</span>
              <strong>
                {bestDay && ((bestDay.visitors ?? 0) + (bestDay.qrScans ?? 0)) > 0
                  ? `${formatShortDate(bestDay.date)} (${bestDay.visitors} vis. / ${bestDay.qrScans} QR)`
                  : '—'}
              </strong>
            </article>
          </div>

          <div className="analytics-legend">
            {showVisitors && <span><i className="dot-visitors" /> Personas en el catálogo (únicas/día)</span>}
            {showQr && <span><i className="dot-current" /> Escaneos QR por día</span>}
            {loading && <span className="analytics-loading-tag">Actualizando...</span>}
          </div>

          <div className="analytics-chart-wrap" aria-label="Gráfica de personas y escaneos QR por fecha">
            <div className="analytics-y-axis" aria-hidden="true">
              {yTicks.map((tick, idx) => <span key={idx}>{tick}</span>)}
            </div>
            <div className="analytics-bars">
              {series.map((item, idx) => {
                const visitorsVal = item.visitors ?? 0
                const qrVal = item.qrScans ?? 0
                const visitorsHeight = Math.round((visitorsVal / maxVal) * 100)
                const qrHeight = Math.round((qrVal / maxVal) * 100)
                const showLabel = idx % labelStep === 0 || idx === series.length - 1
                const tooltip = `${item.date} — Personas en el catálogo: ${visitorsVal} | Escaneos QR: ${qrVal}`
                return (
                  <div key={item.date} className="analytics-bar-col" title={tooltip}>
                    <div className="analytics-bar-pair">
                      {showVisitors && (
                        <div
                          className="analytics-bar is-visitors"
                          style={{ height: `${visitorsVal > 0 ? Math.max(visitorsHeight, 4) : 0}%` }}
                        >
                          {visitorsVal > 0 && series.length <= 14 && <span className="analytics-bar-val is-visitors-val">{visitorsVal}</span>}
                        </div>
                      )}
                      {showQr && (
                        <div
                          className="analytics-bar is-current"
                          style={{ height: `${qrVal > 0 ? Math.max(qrHeight, 4) : 0}%` }}
                        >
                          {qrVal > 0 && series.length <= 14 && <span className="analytics-bar-val">{qrVal}</span>}
                        </div>
                      )}
                    </div>
                    <span className="analytics-x-label">{showLabel ? formatShortDate(item.date) : ''}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {analytics.bySource.length > 0 && (
            <div className="analytics-sources">
              <h3>Comparativa de escaneos QR por origen en el período</h3>
              <ul>
                {analytics.bySource.map((src) => (
                  <li key={src.source}>
                    <span className="analytics-source-name">{src.source}</span>
                    <div className="analytics-source-track">
                      <div style={{ width: `${Math.round((src.total / maxSourceTotal) * 100)}%` }} />
                    </div>
                    <strong>{src.total}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {!analytics && loading && <p className="manager-empty">Cargando gráfica...</p>}
    </section>
  )
}

export default Manager