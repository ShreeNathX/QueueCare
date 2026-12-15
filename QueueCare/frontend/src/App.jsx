import { useEffect, useRef, useState } from 'react'

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')

const statusLabels = {
  waiting: 'Waiting',
  called: 'Called',
  in_service: 'In service',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
}

function countdownView(entry, timers, now) {
  if (entry.status === 'called') return { label: 'Called now', className: 'is-next' }
  if (entry.status === 'in_service') return { label: 'With staff', className: '' }
  if (entry.eta_minutes === null) return { label: 'Not available', className: 'is-unavailable' }

  const timer = timers[entry.id]
  const deadline = timer?.deadlineAt ?? now + entry.eta_minutes * 60_000
  const secondsLeft = Math.max(0, Math.ceil((deadline - now) / 1000))
  if (secondsLeft === 0) return { label: 'Up next', className: 'is-next', secondsLeft }

  const minutes = Math.floor(secondsLeft / 60)
  const seconds = secondsLeft % 60
  return {
    label: `${minutes}:${String(seconds).padStart(2, '0')}`,
    className: '',
    secondsLeft,
    spokenLabel: `About ${minutes} minutes and ${seconds} seconds remaining`,
  }
}

async function apiRequest(path, token, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Staff-Token': token,
      ...options.headers,
    },
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof body.detail === 'string' ? body.detail : 'The request could not be completed.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return body
}

function BrandMark() {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <rect x="2" y="2" width="32" height="32" rx="10" fill="currentColor" />
      <path d="M11 18h14M18 11v14" stroke="#172620" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M16 8a6.1 6.1 0 0 0-10.8-2L4 7m0-4v4h4M4 12a6.1 6.1 0 0 0 10.8 2L16 13m0 4v-4h-4" />
    </svg>
  )
}

function App() {
  const [staffToken, setStaffToken] = useState('')
  const [tokenInput, setTokenInput] = useState('')
  const [connected, setConnected] = useState(false)
  const [connectionIssue, setConnectionIssue] = useState(false)
  const [clinicConfig, setClinicConfig] = useState(null)
  const [clinicConfigLoading, setClinicConfigLoading] = useState(true)
  const [clinicConfigError, setClinicConfigError] = useState('')
  const [configAttempt, setConfigAttempt] = useState(0)
  const [entries, setEntries] = useState([])
  const [etaTimers, setEtaTimers] = useState({})
  const [countdownNow, setCountdownNow] = useState(() => Date.now())
  const [nextCursor, setNextCursor] = useState(null)
  const [summary, setSummary] = useState({ waiting_count: 0, in_service_count: 0, average_service_minutes: 10 })
  const [displayName, setDisplayName] = useState('')
  const [service, setService] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionEntryId, setActionEntryId] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const loadedPages = useRef(1)
  const requestInFlight = useRef(false)

  function updateEtaTimers(queueEntries) {
    const now = Date.now()
    setEtaTimers((previous) => {
      const next = {}
      for (const entry of queueEntries) {
        if (entry.status !== 'waiting' || entry.eta_minutes === null) continue
        const previousTimer = previous[entry.id]
        const sameEstimate = previousTimer?.status === entry.status
          && previousTimer.etaMinutes === entry.eta_minutes
        next[entry.id] = {
          status: entry.status,
          etaMinutes: entry.eta_minutes,
          deadlineAt: sameEstimate
            ? previousTimer.deadlineAt
            : now + entry.eta_minutes * 60_000,
        }
      }
      return next
    })
  }

  async function fetchQueuePage(token, cursor = null, targetClinicId = clinicConfig?.clinic_id) {
    if (!targetClinicId) throw new Error('Clinic setup has not loaded yet.')
    const params = new URLSearchParams({ clinic_id: targetClinicId, limit: '50' })
    if (cursor) params.set('after_id', String(cursor))
    return apiRequest(`/queue?${params.toString()}`, token)
  }

  function updateSummary(result) {
    setSummary({
      waiting_count: result.waiting_count,
      in_service_count: result.in_service_count,
      average_service_minutes: result.average_service_minutes,
    })
  }

  async function loadQueue(token = staffToken, cursor = null, append = false, targetClinicId = clinicConfig?.clinic_id) {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setLoading(true)
    setError('')
    try {
      const result = await fetchQueuePage(token, cursor, targetClinicId)
      const refreshedEntries = append ? [...entries, ...result.items] : result.items
      setEntries(refreshedEntries)
      updateEtaTimers(refreshedEntries)
      setNextCursor(result.next_cursor)
      loadedPages.current = append ? loadedPages.current + 1 : 1
      updateSummary(result)
      setConnected(true)
      setConnectionIssue(false)
      setLastUpdated(new Date())
      setStaffToken(token)
      setTokenInput(token)
      sessionStorage.setItem('queuecareStaffToken', token)
    } catch (requestError) {
      setConnected(false)
      setConnectionIssue(false)
      if (requestError.status === 401) sessionStorage.removeItem('queuecareStaffToken')
      setError(requestError.message)
    } finally {
      setLoading(false)
      requestInFlight.current = false
    }
  }

  async function refreshLoadedPages(token = staffToken, targetClinicId = clinicConfig?.clinic_id) {
    if (!token || requestInFlight.current) return
    requestInFlight.current = true
    setLoading(true)
    setError('')
    try {
      let cursor = null
      let result = null
      let pagesFetched = 0
      const entriesToRefresh = []

      while (pagesFetched < loadedPages.current) {
        result = await fetchQueuePage(token, cursor, targetClinicId)
        entriesToRefresh.push(...result.items)
        cursor = result.next_cursor
        pagesFetched += 1
        if (!cursor) break
      }

      setEntries(entriesToRefresh)
      updateEtaTimers(entriesToRefresh)
      setNextCursor(cursor)
      loadedPages.current = Math.max(1, pagesFetched)
      if (result) updateSummary(result)
      if (result) setLastUpdated(new Date())
      setConnectionIssue(false)
    } catch (requestError) {
      setError(requestError.message)
      if (requestError.status === 401) {
        sessionStorage.removeItem('queuecareStaffToken')
        setConnected(false)
        setStaffToken('')
        setTokenInput('')
      } else {
        setConnectionIssue(true)
      }
    } finally {
      setLoading(false)
      requestInFlight.current = false
    }
  }

  useEffect(() => {
    let active = true
    setClinicConfigLoading(true)
    apiRequest('/config', '')
      .then((result) => {
        if (!active) return
        setClinicConfig(result)
        setService((current) => result.services.includes(current) ? current : result.services[0])
        setClinicConfigError('')
      })
      .catch((requestError) => {
        if (active) setClinicConfigError(`Clinic setup could not be loaded. Check that the API is available. ${requestError.message}`)
      })
      .finally(() => {
        if (active) setClinicConfigLoading(false)
      })
    return () => { active = false }
  }, [configAttempt])

  useEffect(() => {
    if (!clinicConfig) return
    const savedToken = sessionStorage.getItem('queuecareStaffToken')
    if (savedToken) loadQueue(savedToken, null, false, clinicConfig.clinic_id)
  }, [clinicConfig])

  useEffect(() => {
    if (!connected || !staffToken || !clinicConfig) return undefined
    const timer = window.setInterval(() => refreshLoadedPages(staffToken, clinicConfig.clinic_id), 20000)
    return () => window.clearInterval(timer)
  }, [connected, staffToken, clinicConfig])

  useEffect(() => {
    if (!connected) return undefined
    const timer = window.setInterval(() => setCountdownNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [connected])

  async function handleConnect(event) {
    event.preventDefault()
    if (!clinicConfig) {
      setError('Clinic setup is not available yet. Retry the setup request.')
      return
    }
    const token = tokenInput.trim()
    if (!token) {
      setError('Enter your staff access token.')
      return
    }
    await loadQueue(token)
  }

  async function handleAddVisitor(event) {
    event.preventDefault()
    if (!clinicConfig || !service) {
      setError('Clinic services are not available yet. Retry the setup request.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await apiRequest(
        `/queue?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`,
        staffToken,
        {
          method: 'POST',
          body: JSON.stringify({ display_name: displayName.trim(), service: service.trim() }),
        },
      )
      setNotice(`${result.ticket_code} added to the queue.`)
      setDisplayName('')
      await refreshLoadedPages(staffToken)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleCallNext() {
    if (!clinicConfig) return
    setError('')
    setNotice('')
    setActionEntryId('next')
    try {
      const result = await apiRequest(
        `/queue/call-next?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`,
        staffToken,
        { method: 'POST' },
      )
      setNotice(`${result.ticket_code} called next.`)
      await refreshLoadedPages(staffToken)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setActionEntryId(null)
    }
  }

  async function handleStatusChange(entryId, nextStatus) {
    setError('')
    setNotice('')
    setActionEntryId(entryId)
    try {
      await apiRequest(
        `/queue/${entryId}?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`,
        staffToken,
        { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) },
      )
      const entry = entries.find((item) => item.id === entryId)
      if (entry) setNotice(`${entry.ticket_code} marked ${statusLabels[nextStatus].toLowerCase()}.`)
      await refreshLoadedPages(staffToken)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setActionEntryId(null)
    }
  }

  const normalizedSearch = searchTerm.trim().toLowerCase()
  const visibleEntries = entries.filter((entry) => {
    const matchesStatus = statusFilter === 'all' || entry.status === statusFilter
    const searchableText = `${entry.ticket_code} ${entry.display_name} ${entry.service}`.toLowerCase()
    return matchesStatus && searchableText.includes(normalizedSearch)
  })

  function disconnect() {
    sessionStorage.removeItem('queuecareStaffToken')
    setConnected(false)
    setConnectionIssue(false)
    setStaffToken('')
    setTokenInput('')
    setEntries([])
    setNextCursor(null)
    loadedPages.current = 1
    setError('')
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="QueueCare home">
          <span className="brand-mark"><BrandMark /></span>
          <span>QueueCare</span>
        </a>
        <div className="topbar-right">
          <span className={`connection-state ${connected && !connectionIssue ? 'is-connected' : ''} ${connectionIssue ? 'has-issue' : ''}`}>
            <span className="state-dot" />
            {connected ? (connectionIssue ? 'Reconnecting' : 'Connected') : 'Not connected'}
          </span>
          {connected && <button className="text-button" onClick={disconnect}>Sign out</button>}
        </div>
      </header>

      <section className="page-heading" id="top">
        <div>
          <p className="eyebrow">FRONT DESK</p>
          <h1>Queue overview</h1>
          <p className="subheading">Manage {clinicConfig?.clinic_name || 'your clinic'}’s walk-in line and see who is next.</p>
        </div>
        {connected && (
          <button className="button button-secondary refresh-button" onClick={() => refreshLoadedPages()} disabled={loading}>
            <RefreshIcon />
            {loading ? 'Updating' : 'Refresh'}
          </button>
        )}
      </section>

      {!connected ? (
        <section className="connect-card">
          <div className="card-icon"><BrandMark /></div>
          <div className="connect-copy">
            <h2>Connect your staff account</h2>
            <p>Enter the staff access token provided by {clinicConfig?.clinic_name || 'your clinic'}.</p>
          </div>
          <form className="connect-form" onSubmit={handleConnect}>
            <label htmlFor="staff-token">Staff token</label>
            <div className="connect-input-row">
              <input
                id="staff-token"
                type="password"
                value={tokenInput}
                onChange={(event) => setTokenInput(event.target.value)}
                placeholder="Enter token"
                autoComplete="current-password"
                disabled={clinicConfigLoading || !clinicConfig}
              />
              <button className="button button-primary" type="submit" disabled={loading || clinicConfigLoading || !clinicConfig}>
                {clinicConfigLoading ? 'Loading' : loading ? 'Connecting' : 'Connect'}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <section className="metrics-grid" aria-label="Queue summary">
            <article className="metric-card">
              <span className="metric-label">Waiting</span>
              <strong>{summary.waiting_count}</strong>
              <span className="metric-hint">visitors in the queue</span>
            </article>
            <article className="metric-card">
              <span className="metric-label">In service</span>
              <strong>{summary.in_service_count}</strong>
              <span className="metric-hint">currently being helped</span>
            </article>
            <article className="metric-card">
              <span className="metric-label">Typical service</span>
              <strong>{summary.average_service_minutes}<small> min</small></strong>
              <span className="metric-hint">average of recent visits</span>
            </article>
          </section>

          <section className="workspace-grid">
            <article className="panel add-panel">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">NEW VISIT</p>
                  <h2>Add to queue</h2>
                </div>
                <span className="step-number">01</span>
              </div>
              <form className="visitor-form" onSubmit={handleAddVisitor}>
                <label htmlFor="visitor-name">Visitor name</label>
                <input
                  id="visitor-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  maxLength={80}
                  placeholder="Name for the queue"
                  required
                />
                <label htmlFor="service-name">Service</label>
                <select
                  id="service-name"
                  value={service}
                  onChange={(event) => setService(event.target.value)}
                  required
                >
                  {(clinicConfig?.services || []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
                <button className="button button-primary add-button" type="submit" disabled={saving || !service}>
                  {saving ? 'Adding visitor' : 'Add visitor'}
                </button>
              </form>
              {notice && <p className="feedback success-message" role="status">{notice}</p>}
            </article>

            <section className="panel queue-panel" aria-labelledby="queue-title">
              <div className="panel-heading queue-heading">
                <div>
                  <p className="eyebrow">LIVE LIST</p>
                  <h2 id="queue-title">Today’s queue</h2>
                </div>
                <div className="queue-heading-actions">
                  <span className="queue-date">Clinic local time</span>
                  <button
                    className="button button-primary call-next-button"
                    type="button"
                    onClick={handleCallNext}
                    disabled={loading || actionEntryId !== null}
                    title="Call the earliest waiting visitor"
                  >
                    {actionEntryId === 'next' ? 'Calling…' : 'Call next'}
                  </button>
                </div>
              </div>
              <div className="queue-tools">
                <label className="search-field">
                  <span className="visually-hidden">Search tickets by name, service, or ticket number</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.7" cy="8.7" r="5.7" /><path d="m13 13 4 4" /></svg>
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder="Search name or ticket"
                  />
                </label>
                <label className="filter-field">
                  <span>Show</span>
                  <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                    <option value="all">All active</option>
                    <option value="waiting">Waiting</option>
                    <option value="called">Called</option>
                    <option value="in_service">In service</option>
                  </select>
                </label>
              </div>
              <div className="queue-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Ticket</th>
                      <th>Visitor</th>
                      <th>Time to turn</th>
                      <th>Status</th>
                      <th><span className="visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEntries.map((entry) => {
                      const countdown = countdownView(entry, etaTimers, countdownNow)
                      return (
                        <tr key={entry.id}>
                          <td data-label="Ticket"><span className="ticket-code">{entry.ticket_code}</span></td>
                          <td data-label="Visitor">
                            <span className="visitor-name">{entry.display_name}</span>
                            <span className="service-name">{entry.service}</span>
                          </td>
                          <td data-label="Time to turn">
                            <span
                              className={`wait-countdown ${countdown.className}`.trim()}
                              role="timer"
                              aria-live="off"
                              aria-label={countdown.spokenLabel || countdown.label}
                            >
                              {countdown.label}
                            </span>
                          </td>
                          <td data-label="Status"><span className={`status-pill status-${entry.status}`}>{statusLabels[entry.status]}</span></td>
                          <td className="actions-cell" data-label="Actions">
                            {entry.status === 'waiting' && (
                              <>
                                <button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'called')}>Call</button>
                                <button className="small-action muted-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'cancelled')}>Cancel</button>
                              </>
                            )}
                            {entry.status === 'called' && (
                              <>
                                <button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'in_service')}>Start</button>
                                <button className="small-action muted-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'no_show')}>No-show</button>
                              </>
                            )}
                            {entry.status === 'in_service' && (
                              <button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'completed')}>Complete</button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {entries.length === 0 && (
                  <div className="empty-state">
                    <span className="empty-mark"><BrandMark /></span>
                    <h3>The queue is clear</h3>
                    <p>New visitors will appear here after they are added.</p>
                  </div>
                )}
                {entries.length > 0 && visibleEntries.length === 0 && (
                  <div className="empty-state compact-empty-state">
                    <h3>No matching visitors</h3>
                    <p>Try another name, ticket number, or status filter.</p>
                  </div>
                )}
              </div>
              <div className="queue-footline" aria-live="polite">
                <span>{visibleEntries.length} {visibleEntries.length === 1 ? 'visitor' : 'visitors'} shown</span>
                <span>{connectionIssue ? 'Connection interrupted' : lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Waiting for first update'}</span>
              </div>
              {nextCursor && (
                <div className="load-more-row">
                  <button className="button button-secondary" onClick={() => loadQueue(staffToken, nextCursor, true)} disabled={loading}>
                    {loading ? 'Loading' : 'Load more entries'}
                  </button>
                </div>
              )}
            </section>
          </section>
        </>
      )}

      {error && <div className="error-banner" role="alert">{error}</div>}
      {clinicConfigError && (
        <div className="error-banner config-error" role="alert">
          <span>{clinicConfigError}</span>
          <button className="config-retry-button" type="button" onClick={() => setConfigAttempt((attempt) => attempt + 1)}>
            Retry setup
          </button>
        </div>
      )}
      <footer className="footer-note">
        <span>Countdowns are estimates and recalculate when the queue refreshes. Confirm timing with visitors. Do not record medical details in QueueCare.</span>
      </footer>
    </main>
  )
}

export default App
