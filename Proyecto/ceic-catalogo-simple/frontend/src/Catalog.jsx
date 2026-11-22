import { useEffect, useState } from 'react'
import logo from '/logo.png'
import { ICONOS_TALLER, iconoTaller, formatPrecio } from './talleres'

const getVisitorId = () => {
  try {
    let id = localStorage.getItem('ceic_visitor_id')
    if (!id) {
      id = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
      localStorage.setItem('ceic_visitor_id', id)
    }
    return id
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  }
}

function Catalog() {
  const [products, setProducts] = useState([])
  const [workshops, setWorkshops] = useState([])
  const [filter, setFilter] = useState('todos')
  const [status, setStatus] = useState('loading') // loading | ok | error

  const loadProducts = () => {
    fetch('/api/products')
      .then((res) => {
        if (!res.ok) throw new Error('Error al cargar')
        return res.json()
      })
      .then((data) => {
        setProducts(data)
        setStatus('ok')
      })
      .catch(() => setStatus('error'))
  }

  useEffect(() => {
    loadProducts()
    fetch('/api/workshops')
      .then((res) => {
        if (!res.ok) throw new Error('Error al cargar talleres')
        return res.json()
      })
      .then(setWorkshops)
      .catch(() => setWorkshops([]))
  }, [])

  useEffect(() => {
    const visitorId = getVisitorId()
    const sendHeartbeat = () => {
      fetch('/api/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId }),
        keepalive: true,
      }).catch(() => {})
    }
    const sendLeave = () => {
      const url = `/api/presence/leave?visitorId=${encodeURIComponent(visitorId)}`
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url)
      } else {
        fetch(url, { method: 'POST', keepalive: true }).catch(() => {})
      }
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') sendHeartbeat()
    }

    sendHeartbeat()
    const interval = setInterval(sendHeartbeat, 20000)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pagehide', sendLeave)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('pagehide', sendLeave)
      sendLeave()
    }
  }, [])

  const visibles =
    filter === 'todos' ? products : products.filter((p) => String(p.workshop_id) === filter)

  return (
    <div className="pub-page">
      <header className="pub-header">
        <div className="pub-header-inner">
          <img src={logo} alt="Logo del CEIC" className="pub-logo" />
          <div>
            <h1>Catálogo de productos y servicios</h1>
            <p>Talleres laborales del Centro Educativo Integral de Curicó</p>
          </div>
        </div>
      </header>

      <main className="pub-main">
        <nav className="pub-filters" aria-label="Filtrar por taller">
          <button
            className={`pub-filter ${filter === 'todos' ? 'active' : ''}`}
            aria-pressed={filter === 'todos'}
            onClick={() => setFilter('todos')}
          >
            <span aria-hidden="true">⭐</span> Todos
          </button>
          {workshops.map((workshop) => (
            <button
              key={workshop.id_taller}
              className={`pub-filter ${filter === String(workshop.id_taller) ? 'active' : ''}`}
              aria-pressed={filter === String(workshop.id_taller)}
              onClick={() => setFilter(String(workshop.id_taller))}
            >
              <span aria-hidden="true">{iconoTaller(workshop.nombre)}</span> {workshop.nombre}
            </button>
          ))}
        </nav>

        {status === 'loading' && (
          <p className="pub-message" role="status">
            Cargando productos y servicios... puede tardar unos segundos.
          </p>
        )}

        {status === 'error' && (
          <div className="pub-message" role="alert">
            <p>No pudimos cargar los productos y servicios.</p>
            <button className="pub-retry" onClick={() => { setStatus('loading'); loadProducts() }}>
              Intentar de nuevo
            </button>
          </div>
        )}

        {status === 'ok' && visibles.length === 0 && (
          <p className="pub-message">Todavía no hay productos ni servicios en esta sección.</p>
        )}

        {status === 'ok' && visibles.length > 0 && (
          <div className="pub-grid">
            {visibles.map((product) => (
              <article key={product.id} className="pub-card">
                {product.image_url ? (
                  <img
                    src={product.image_url}
                    alt={product.name}
                    className="pub-image"
                    loading="lazy"
                  />
                ) : (
                  <div className="pub-image pub-image-empty" aria-hidden="true">
                    {ICONOS_TALLER[product.taller] || '🛍️'}
                  </div>
                )}
                <div className="pub-card-body">
                  {product.workshop_name && (
                    <span className="pub-badge">
                      <span aria-hidden="true">{ICONOS_TALLER[product.taller] || '✦'}</span>{' '}
                      {product.workshop_name}
                    </span>
                  )}
                  {product.tipo === 'servicio' && (
                    <span className="pub-badge pub-badge-service">Servicio</span>
                  )}
                  <h2 className="pub-name">{product.name}</h2>
                  {product.description && <p className="pub-desc">{product.description}</p>}
                  <p className="pub-price">{formatPrecio(product.price)}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <footer className="pub-footer">
        <a href="/admin">Acceso administrador</a>
      </footer>
    </div>
  )
}

export default Catalog