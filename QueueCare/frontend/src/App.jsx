import { useEffect, useRef, useState } from 'react'

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')
const REFRESH_INTERVAL_MS = 5000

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
  if (secondsLeft === 0) {
    return { label: 'Estimate reached', className: 'is-next', spokenLabel: 'Estimated wait reached. Check the queue status.' }
  }

  const minutes = Math.floor(secondsLeft / 60)
  const seconds = secondsLeft % 60
  return {
    label: `${minutes}:${String(seconds).padStart(2, '0')}`,
    className: '',
    spokenLabel: `About ${minutes} minutes and ${seconds} seconds remaining`,
  }
}

async function apiRequest(path, options = {}) {
  const { method = 'GET', body, csrfToken, bootstrapToken } = options
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken
  if (bootstrapToken) headers['X-Staff-Token'] = bootstrapToken

  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), 12_000)
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (requestError) {
    const message = requestError.name === 'AbortError'
      ? 'The request took too long. Check the connection and try again.'
      : 'Could not reach QueueCare. Check the connection and try again.'
    const error = new Error(message)
    error.status = 0
    throw error
  } finally {
    window.clearTimeout(timeoutId)
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof result.detail === 'string'
      ? result.detail
      : Array.isArray(result.detail)
        ? result.detail.map((item) => item.msg).filter(Boolean).join(' ')
        : 'The request could not be completed.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return result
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
  const [authChecking, setAuthChecking] = useState(true)
  const [authUser, setAuthUser] = useState(null)
  const [csrfToken, setCsrfToken] = useState('')
  const [bootstrapRequired, setBootstrapRequired] = useState(false)
  const [bootstrapStatusError, setBootstrapStatusError] = useState('')
  const [clinicConfig, setClinicConfig] = useState(null)
  const [clinicConfigLoading, setClinicConfigLoading] = useState(true)
  const [clinicConfigError, setClinicConfigError] = useState('')
  const [configAttempt, setConfigAttempt] = useState(0)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [adminName, setAdminName] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')

  const [entries, setEntries] = useState([])
  const [etaTimers, setEtaTimers] = useState({})
  const [countdownNow, setCountdownNow] = useState(() => Date.now())
  const [nextCursor, setNextCursor] = useState(null)
  const [summary, setSummary] = useState({ waiting_count: 0, in_service_count: 0, average_service_minutes: 10 })
  const [displayName, setDisplayName] = useState('')
  const [service, setService] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [queueLoading, setQueueLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionEntryId, setActionEntryId] = useState(null)
  const [queueError, setQueueError] = useState('')
  const [notice, setNotice] = useState('')
  const [connectionIssue, setConnectionIssue] = useState(false)
  const [hasQueueSnapshot, setHasQueueSnapshot] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)

  const [activeView, setActiveView] = useState('queue')
  const [teamUsers, setTeamUsers] = useState([])
  const [teamLoading, setTeamLoading] = useState(false)
  const [teamBusy, setTeamBusy] = useState(false)
  const [teamRefresh, setTeamRefresh] = useState(0)
  const [newUser, setNewUser] = useState({ full_name: '', email: '', role: 'staff', password: '' })
  const requestInFlight = useRef(false)
  const loadedPages = useRef(1)

  function updateEtaTimers(queueEntries) {
    const now = Date.now()
    setEtaTimers((previous) => {
      const next = {}
      for (const entry of queueEntries) {
        if (entry.status !== 'waiting' || entry.eta_minutes === null) continue
        const previousTimer = previous[entry.id]
        const sameEstimate = previousTimer?.status === entry.status
          && previousTimer.etaMinutes === entry.eta_minutes
        // Keep the countdown moving across polls instead of restarting it every five seconds.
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

  function signOutLocally(message = '') {
    setAuthUser(null)
    setCsrfToken('')
    setEntries([])
    setEtaTimers({})
    setNextCursor(null)
    setSummary({ waiting_count: 0, in_service_count: 0, average_service_minutes: 10 })
    setLastUpdated(null)
    setHasQueueSnapshot(false)
    setConnectionIssue(false)
    loadedPages.current = 1
    setAuthError(message)
    setQueueError(message)
    setNotice('')
    setQueueLoading(false)
    setActiveView('queue')
  }

  useEffect(() => {
    let active = true
    setClinicConfigLoading(true)
    Promise.allSettled([
      apiRequest('/config'),
      apiRequest('/auth/bootstrap-status'),
      apiRequest('/auth/session'),
    ]).then(([configResult, bootstrapResult, sessionResult]) => {
      if (!active) return
      if (configResult.status === 'fulfilled') {
        setClinicConfig(configResult.value)
        setService((current) => configResult.value.services.includes(current) ? current : configResult.value.services[0])
        setClinicConfigError('')
      } else {
        setClinicConfigError(`Clinic setup could not be loaded. ${configResult.reason.message}`)
      }

      if (bootstrapResult.status === 'fulfilled') {
        setBootstrapRequired(bootstrapResult.value.required)
        setBootstrapStatusError('')
      } else {
        setBootstrapStatusError(bootstrapResult.reason.message)
      }

      if (sessionResult.status === 'fulfilled') {
        setAuthUser(sessionResult.value.user)
        setCsrfToken(sessionResult.value.csrf_token)
      } else if (sessionResult.reason.status !== 401) {
        setBootstrapStatusError((current) => current || sessionResult.reason.message)
      }
      setAuthChecking(false)
      setClinicConfigLoading(false)
    })
    return () => { active = false }
  }, [configAttempt])

  async function fetchQueuePage(cursor = null, targetClinicId = clinicConfig?.clinic_id) {
    if (!targetClinicId) throw new Error('Clinic setup has not loaded yet.')
    const params = new URLSearchParams({ clinic_id: targetClinicId, limit: '50' })
    if (cursor) params.set('after_id', String(cursor))
    return apiRequest(`/queue?${params.toString()}`)
  }

  function updateSummary(result) {
    setSummary({
      waiting_count: result.waiting_count,
      in_service_count: result.in_service_count,
      average_service_minutes: result.average_service_minutes,
    })
  }

  async function refreshQueue({ quiet = false } = {}) {
    if (!authUser || !clinicConfig || requestInFlight.current) return
    requestInFlight.current = true
    if (!quiet) {
      setQueueLoading(true)
      setQueueError('')
    }
    try {
      let cursor = null
      let result = null
      const refreshedEntries = []
      for (let page = 0; page < loadedPages.current; page += 1) {
        result = await fetchQueuePage(cursor)
        refreshedEntries.push(...result.items)
        cursor = result.next_cursor
        if (!cursor) break
      }
      setEntries(refreshedEntries)
      updateEtaTimers(refreshedEntries)
      setNextCursor(cursor)
      if (result) updateSummary(result)
      setLastUpdated(new Date())
      setHasQueueSnapshot(true)
      setConnectionIssue(false)
      if (!quiet) setQueueError('')
    } catch (requestError) {
      if (requestError.status === 401) {
        signOutLocally('Your sign-in expired or was disabled. Sign in again to continue.')
      } else {
        setConnectionIssue(true)
        if (!quiet) setQueueError(requestError.message)
      }
    } finally {
      if (!quiet) setQueueLoading(false)
      requestInFlight.current = false
    }
  }

  useEffect(() => {
    if (!authUser || !clinicConfig) return undefined
    refreshQueue()
    // Pause polling in background tabs and refresh immediately when staff return or reconnect.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshQueue({ quiet: true })
    }, REFRESH_INTERVAL_MS)
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible') refreshQueue({ quiet: true })
    }
    const refreshOnReconnect = () => refreshQueue({ quiet: true })
    document.addEventListener('visibilitychange', refreshOnReturn)
    window.addEventListener('online', refreshOnReconnect)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshOnReturn)
      window.removeEventListener('online', refreshOnReconnect)
    }
  }, [authUser, clinicConfig])

  useEffect(() => {
    if (!authUser) return undefined
    const timer = window.setInterval(() => setCountdownNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [authUser])

  useEffect(() => {
    if (!authUser || authUser.role !== 'admin' || activeView !== 'team') return undefined
    let active = true
    setTeamLoading(true)
    apiRequest('/staff/users')
      .then((users) => { if (active) setTeamUsers(users) })
      .catch((requestError) => {
        if (active && requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
        else if (active && requestError.status === 403) {
          apiRequest('/auth/session').then((identity) => {
            if (!active) return
            setAuthUser(identity.user)
            setCsrfToken(identity.csrf_token)
            setActiveView('queue')
          }).catch(() => signOutLocally('Your sign-in expired. Sign in again to continue.'))
        }
        else if (active) setQueueError(requestError.message)
      })
      .finally(() => { if (active) setTeamLoading(false) })
    return () => { active = false }
  }, [authUser, activeView, teamRefresh])

  async function handleLogin(event) {
    event.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    try {
      const result = await apiRequest('/auth/login', { method: 'POST', body: { email, password } })
      setAuthUser(result.user)
      setCsrfToken(result.csrf_token)
      setPassword('')
      setAuthError('')
      setQueueError('')
      setActiveView('queue')
    } catch (requestError) {
      setAuthError(requestError.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleBootstrap(event) {
    event.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    try {
      const result = await apiRequest('/auth/bootstrap', {
        method: 'POST',
        bootstrapToken: setupToken.trim(),
        body: { email, full_name: adminName.trim(), password },
      })
      setBootstrapRequired(false)
      setSetupToken('')
      setPassword('')
      setAuthUser(result.user)
      setCsrfToken(result.csrf_token)
      setAuthError('')
      setQueueError('')
      setActiveView('queue')
    } catch (requestError) {
      setAuthError(requestError.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleLogout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST', csrfToken })
      signOutLocally()
      setQueueError('')
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else setQueueError(requestError.message)
    }
  }

  async function handleAddVisitor(event) {
    event.preventDefault()
    if (saving || !clinicConfig || !service) return
    setSaving(true)
    setQueueError('')
    setNotice('')
    try {
      const result = await apiRequest(`/queue?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`, {
        method: 'POST',
        csrfToken,
        body: { display_name: displayName.trim(), service: service.trim() },
      })
      setNotice(`${result.ticket_code} added to the queue.`)
      setDisplayName('')
      await refreshQueue({ quiet: true })
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else setQueueError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleCallNext() {
    if (!clinicConfig || actionEntryId !== null) return
    setQueueError('')
    setNotice('')
    setActionEntryId('next')
    try {
      const result = await apiRequest(`/queue/call-next?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`, {
        method: 'POST',
        csrfToken,
      })
      setNotice(`${result.ticket_code} called next.`)
      await refreshQueue({ quiet: true })
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else if (requestError.status === 409) {
        await refreshQueue({ quiet: true })
        setNotice('No uncalled visitors are waiting. The queue will update when the next visitor is added.')
      } else setQueueError(requestError.message)
    } finally {
      setActionEntryId(null)
    }
  }

  async function handleStatusChange(entryId, nextStatus) {
    if (actionEntryId !== null) return
    setQueueError('')
    setNotice('')
    setActionEntryId(entryId)
    try {
      await apiRequest(`/queue/${entryId}?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`, {
        method: 'PATCH',
        csrfToken,
        body: { status: nextStatus },
      })
      const entry = entries.find((item) => item.id === entryId)
      if (entry) setNotice(`${entry.ticket_code} marked ${statusLabels[nextStatus].toLowerCase()}.`)
      await refreshQueue({ quiet: true })
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else if (requestError.status === 409) {
        await refreshQueue({ quiet: true })
        setNotice('Another computer changed this visitor. The current status will appear on the next refresh.')
      } else setQueueError(requestError.message)
    } finally {
      setActionEntryId(null)
    }
  }

  async function loadMore() {
    if (!nextCursor || requestInFlight.current) return
    requestInFlight.current = true
    setQueueLoading(true)
    setQueueError('')
    try {
      const result = await fetchQueuePage(nextCursor)
      const combined = [...entries, ...result.items]
      setEntries(combined)
      updateEtaTimers(combined)
      setNextCursor(result.next_cursor)
      loadedPages.current += 1
      updateSummary(result)
      setLastUpdated(new Date())
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else {
        setConnectionIssue(true)
        setQueueError(requestError.message)
      }
    } finally {
      setQueueLoading(false)
      requestInFlight.current = false
    }
  }

  async function handleCreateStaff(event) {
    event.preventDefault()
    if (teamBusy) return
    setTeamBusy(true)
    setQueueError('')
    setNotice('')
    try {
      const created = await apiRequest('/staff/users', {
        method: 'POST',
        csrfToken,
        body: newUser,
      })
      setNewUser({ full_name: '', email: '', role: 'staff', password: '' })
      setNotice(`${created.full_name} can now sign in.`)
      setTeamRefresh((value) => value + 1)
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else setQueueError(requestError.message)
    } finally {
      setTeamBusy(false)
    }
  }

  async function updateTeamUser(userId, changes) {
    setTeamBusy(true)
    setQueueError('')
    setNotice('')
    try {
      await apiRequest(`/staff/users/${userId}`, { method: 'PATCH', csrfToken, body: changes })
      setNotice('Staff access updated.')
      setTeamRefresh((value) => value + 1)
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else setQueueError(requestError.message)
    } finally {
      setTeamBusy(false)
    }
  }

  async function handlePasswordReset(event, userId, fullName) {
    event.preventDefault()
    if (teamBusy) return
    const form = event.currentTarget
    const newPassword = new FormData(form).get('password')
    setTeamBusy(true)
    setQueueError('')
    setNotice('')
    try {
      await apiRequest(`/staff/users/${userId}/password`, {
        method: 'POST',
        csrfToken,
        body: { password: newPassword },
      })
      form.reset()
      setNotice(`Password updated for ${fullName}. Share it through your clinic’s secure channel.`)
    } catch (requestError) {
      if (requestError.status === 401) signOutLocally('Your sign-in expired. Sign in again to continue.')
      else setQueueError(requestError.message)
    } finally {
      setTeamBusy(false)
    }
  }

  const normalizedSearch = searchTerm.trim().toLowerCase()
  const visibleEntries = entries.filter((entry) => {
    const matchesStatus = statusFilter === 'all' || entry.status === statusFilter
    const searchableText = `${entry.ticket_code} ${entry.display_name} ${entry.service}`.toLowerCase()
    return matchesStatus && searchableText.includes(normalizedSearch)
  })

  if (authChecking) {
    return <main className="app-shell startup-state"><span className="brand-mark"><BrandMark /></span><p>Loading QueueCare…</p></main>
  }

  if (!authUser) {
    const showBootstrap = bootstrapRequired
    return (
      <main className="app-shell auth-shell">
        <header className="topbar">
          <a className="brand" href="#top" aria-label="QueueCare home">
            <span className="brand-mark"><BrandMark /></span><span>QueueCare</span>
          </a>
          <span className="connection-state"><span className="state-dot" />Secure staff access</span>
        </header>
        <section className="auth-wrap" id="top">
          <div className="auth-heading">
            <p className="eyebrow">{showBootstrap ? 'FIRST-TIME SETUP' : 'STAFF ACCESS'}</p>
            <h1>{showBootstrap ? 'Create your administrator account' : 'Sign in to QueueCare'}</h1>
            <p className="subheading">{showBootstrap
              ? `Set up access for ${clinicConfig?.clinic_name || 'your clinic'} before inviting staff.`
              : `Use the account created by your clinic administrator for ${clinicConfig?.clinic_name || 'your clinic'}.`}</p>
          </div>
          {bootstrapStatusError && <div className="error-banner" role="alert">Account setup status could not be checked: {bootstrapStatusError}</div>}
          {showBootstrap ? (
            <form className="panel auth-card" onSubmit={handleBootstrap}>
              <p className="setup-help">Enter the private <code>STAFF_API_TOKEN</code> from your service settings (or <code>backend/.env</code> locally). It is used only to create the first administrator.</p>
              <label htmlFor="setup-token">One-time setup key</label>
              <input id="setup-token" type="password" autoComplete="off" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} required />
              <label htmlFor="admin-name">Your name</label>
              <input id="admin-name" autoComplete="name" maxLength={80} value={adminName} onChange={(event) => setAdminName(event.target.value)} required />
              <label htmlFor="staff-email">Email</label>
              <input id="staff-email" type="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
              <label htmlFor="staff-password">Password</label>
              <input id="staff-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required />
              <span className="input-hint">Use at least 12 characters. This becomes the first administrator account.</span>
              <button className="button button-primary auth-submit" type="submit" disabled={authBusy || clinicConfigLoading || !clinicConfig}>
                {authBusy ? 'Setting up account…' : 'Create administrator'}
              </button>
            </form>
          ) : (
            <form className="panel auth-card" onSubmit={handleLogin}>
              <label htmlFor="staff-email">Email</label>
              <input id="staff-email" type="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
              <label htmlFor="staff-password">Password</label>
              <input id="staff-password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required />
              <button className="button button-primary auth-submit" type="submit" disabled={authBusy}>
                {authBusy ? 'Signing in…' : 'Sign in'}
              </button>
              <p className="input-hint">Ask your clinic administrator to create or reset your account.</p>
            </form>
          )}
          {authError && <div className="error-banner" role="alert">{authError}</div>}
          {clinicConfigError && <div className="error-banner config-error" role="alert"><span>{clinicConfigError}</span><button className="config-retry-button" type="button" onClick={() => setConfigAttempt((attempt) => attempt + 1)}>Retry setup</button></div>}
        </section>
        <footer className="footer-note"><span>Only authorized clinic staff should use this dashboard. Do not record medical details in QueueCare.</span></footer>
      </main>
    )
  }

  const connectionLabel = connectionIssue
    ? 'Reconnecting'
    : hasQueueSnapshot ? 'Live · updates every 5 sec' : 'Connecting'
  const connectionClass = connectionIssue ? 'has-issue' : hasQueueSnapshot ? 'is-connected' : ''

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="QueueCare home">
          <span className="brand-mark"><BrandMark /></span><span>QueueCare</span>
        </a>
        <div className="topbar-right">
          <span className={`connection-state ${connectionClass}`} title={connectionIssue ? 'The last refresh failed. Queue data may be out of date.' : 'Queue refreshes while this page is open.'}>
            <span className="state-dot" />{connectionLabel}
          </span>
          <span className="signed-in-name">{authUser.full_name}</span>
          <button className="text-button" onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      {authUser.role === 'admin' && (
        <nav className="view-tabs" aria-label="Workspace">
          <button type="button" className={activeView === 'queue' ? 'view-tab is-active' : 'view-tab'} onClick={() => setActiveView('queue')}>Queue</button>
          <button type="button" className={activeView === 'team' ? 'view-tab is-active' : 'view-tab'} onClick={() => setActiveView('team')}>Staff access</button>
        </nav>
      )}

      {activeView === 'team' && authUser.role === 'admin' ? (
        <>
          <section className="page-heading" id="top">
            <div><p className="eyebrow">ADMINISTRATION</p><h1>Staff access</h1><p className="subheading">Add accounts, assign roles, and turn off access when someone leaves.</p></div>
          </section>
          {notice && <p className="feedback success-message team-notice" role="status">{notice}</p>}
          {queueError && <div className="error-banner team-error" role="alert">{queueError}</div>}
          <section className="team-grid">
            <article className="panel add-panel team-create-panel">
              <div className="panel-heading"><div><p className="eyebrow">NEW ACCOUNT</p><h2>Add a staff member</h2></div></div>
              <form className="visitor-form team-form" onSubmit={handleCreateStaff}>
                <label htmlFor="new-staff-name">Full name</label>
                <input id="new-staff-name" autoComplete="name" maxLength={80} value={newUser.full_name} onChange={(event) => setNewUser((current) => ({ ...current, full_name: event.target.value }))} required />
                <label htmlFor="new-staff-email">Email</label>
                <input id="new-staff-email" type="email" autoComplete="email" maxLength={254} value={newUser.email} onChange={(event) => setNewUser((current) => ({ ...current, email: event.target.value }))} required />
                <label htmlFor="new-staff-role">Role</label>
                <select id="new-staff-role" value={newUser.role} onChange={(event) => setNewUser((current) => ({ ...current, role: event.target.value }))}>
                  <option value="staff">Staff — manage the queue</option><option value="admin">Admin — manage staff too</option>
                </select>
                <label htmlFor="new-staff-password">Temporary password</label>
                <input id="new-staff-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newUser.password} onChange={(event) => setNewUser((current) => ({ ...current, password: event.target.value }))} required />
                <span className="input-hint">At least 12 characters. Share it through your clinic’s secure channel.</span>
                <button className="button button-primary add-button" type="submit" disabled={teamBusy}>{teamBusy ? 'Saving…' : 'Create account'}</button>
              </form>
            </article>
            <section className="panel team-list-panel" aria-labelledby="team-list-title">
              <div className="panel-heading team-list-heading"><div><p className="eyebrow">CLINIC TEAM</p><h2 id="team-list-title">Accounts</h2></div><span className="team-count">{teamUsers.length} {teamUsers.length === 1 ? 'account' : 'accounts'}</span></div>
              {teamLoading ? <div className="empty-state"><p>Loading staff accounts…</p></div> : teamUsers.length === 0 ? <div className="empty-state"><h3>No staff accounts found</h3></div> : (
                <div className="team-list">
                  {teamUsers.map((user) => {
                    const isCurrentUser = user.id === authUser.id
                    return (
                      <article className="team-user-card" key={user.id}>
                        <div className="team-user-heading">
                          <div><strong>{user.full_name}{isCurrentUser ? ' (you)' : ''}</strong><span>{user.email}</span></div>
                          <span className={`account-state ${user.is_active ? 'is-active' : 'is-disabled'}`}>{user.is_active ? 'Active' : 'Disabled'}</span>
                        </div>
                        <div className="team-user-controls">
                          <label className="filter-field"><span>Role</span>
                            <select value={user.role} disabled={teamBusy || isCurrentUser} onChange={(event) => updateTeamUser(user.id, { role: event.target.value })}>
                              <option value="staff">Staff</option><option value="admin">Admin</option>
                            </select>
                          </label>
                          <button className="button button-secondary account-toggle" type="button" disabled={teamBusy || isCurrentUser} onClick={() => updateTeamUser(user.id, { is_active: !user.is_active })}>
                            {user.is_active ? 'Disable access' : 'Restore access'}
                          </button>
                        </div>
                        <details className="password-reset">
                          <summary>Set a new password</summary>
                          <form onSubmit={(event) => handlePasswordReset(event, user.id, user.full_name)}>
                            <label className="visually-hidden" htmlFor={`reset-password-${user.id}`}>New password for {user.full_name}</label>
                            <input id={`reset-password-${user.id}`} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} placeholder="At least 12 characters" required />
                            <button className="button button-secondary" type="submit" disabled={teamBusy}>Update password</button>
                          </form>
                        </details>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          </section>
          <p className="team-footnote">QueueCare protects the last active administrator and prevents you from disabling your own account. Password reset does not send email.</p>
        </>
      ) : (
        <>
          <section className="page-heading" id="top">
            <div><p className="eyebrow">FRONT DESK</p><h1>Queue overview</h1><p className="subheading">Manage {clinicConfig?.clinic_name || 'your clinic'}’s walk-in line and see who is next.</p></div>
            <button className="button button-secondary refresh-button" onClick={() => refreshQueue()} disabled={queueLoading}>
              <RefreshIcon />{queueLoading ? 'Updating' : 'Refresh'}
            </button>
          </section>

          <section className="metrics-grid" aria-label="Queue summary">
            <article className="metric-card"><span className="metric-label">Waiting</span><strong>{summary.waiting_count}</strong><span className="metric-hint">visitors in the queue</span></article>
            <article className="metric-card"><span className="metric-label">In service</span><strong>{summary.in_service_count}</strong><span className="metric-hint">currently being helped</span></article>
            <article className="metric-card"><span className="metric-label">Typical service</span><strong>{summary.average_service_minutes}<small> min</small></strong><span className="metric-hint">average of recent visits</span></article>
          </section>
          {notice && <p className="feedback success-message action-notice" role="status">{notice}</p>}

          <section className="workspace-grid">
            <article className="panel add-panel">
              <div className="panel-heading"><div><p className="eyebrow">NEW VISIT</p><h2>Add to queue</h2></div><span className="step-number">01</span></div>
              <form className="visitor-form" onSubmit={handleAddVisitor}>
                <label htmlFor="visitor-name">Visitor name</label>
                <input id="visitor-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} placeholder="Name for the queue" required />
                <label htmlFor="service-name">Service</label>
                <select id="service-name" value={service} onChange={(event) => setService(event.target.value)} required>
                  {(clinicConfig?.services || []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
                <button className="button button-primary add-button" type="submit" disabled={saving || !service}>{saving ? 'Adding visitor…' : 'Add visitor'}</button>
              </form>
            </article>

            <section className="panel queue-panel" aria-labelledby="queue-title">
              <div className="panel-heading queue-heading">
                <div><p className="eyebrow">LIVE LIST</p><h2 id="queue-title">Today’s queue</h2></div>
                <div className="queue-heading-actions">
                  <span className="queue-date">Clinic local time</span>
                  <button className="button button-primary call-next-button" type="button" onClick={handleCallNext} disabled={actionEntryId !== null || summary.waiting_count === 0} title="Call the earliest waiting visitor">
                    {actionEntryId === 'next' ? 'Calling…' : 'Call next'}
                  </button>
                </div>
              </div>
              <div className="queue-tools">
                <label className="search-field">
                  <span className="visually-hidden">Search tickets by name, service, or ticket number</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.7" cy="8.7" r="5.7" /><path d="m13 13 4 4" /></svg>
                  <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search name or ticket" />
                </label>
                <label className="filter-field"><span>Show</span>
                  <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                    <option value="all">All active</option><option value="waiting">Waiting</option><option value="called">Called</option><option value="in_service">In service</option>
                  </select>
                </label>
              </div>
              {connectionIssue && <div className="sync-warning" role="status">Connection interrupted. Showing the last successfully loaded queue while QueueCare reconnects.</div>}
              <div className="queue-table-wrap">
                <table>
                  <thead><tr><th>Ticket</th><th>Visitor</th><th>Time to turn</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                  <tbody>
                    {visibleEntries.map((entry) => {
                      const countdown = countdownView(entry, etaTimers, countdownNow)
                      return (
                        <tr key={entry.id}>
                          <td data-label="Ticket"><span className="ticket-code">{entry.ticket_code}</span></td>
                          <td data-label="Visitor"><span className="visitor-name">{entry.display_name}</span><span className="service-name">{entry.service}</span></td>
                          <td data-label="Time to turn"><span className={`wait-countdown ${countdown.className}`.trim()} role="timer" aria-live="off" aria-label={countdown.spokenLabel || countdown.label}>{countdown.label}</span></td>
                          <td data-label="Status"><span className={`status-pill status-${entry.status}`}>{statusLabels[entry.status]}</span></td>
                          <td className="actions-cell" data-label="Actions">
                            {entry.status === 'waiting' && <><button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'called')}>Call</button><button className="small-action muted-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'cancelled')}>Cancel</button></>}
                            {entry.status === 'called' && <><button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'in_service')}>Start</button><button className="small-action muted-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'no_show')}>No-show</button></>}
                            {entry.status === 'in_service' && <button className="small-action" disabled={actionEntryId !== null} onClick={() => handleStatusChange(entry.id, 'completed')}>Complete</button>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {queueLoading && !hasQueueSnapshot && <div className="empty-state"><h3>Loading today’s queue…</h3><p>Connecting securely to the clinic service.</p></div>}
                {!queueLoading && !hasQueueSnapshot && <div className="empty-state"><h3>Queue couldn’t load</h3><p>Check the connection and try again.</p><button className="button button-secondary retry-queue-button" type="button" onClick={() => refreshQueue()}>Try again</button></div>}
                {hasQueueSnapshot && entries.length === 0 && <div className="empty-state"><span className="empty-mark"><BrandMark /></span><h3>The queue is clear</h3><p>New visitors will appear here after they are added.</p></div>}
                {hasQueueSnapshot && entries.length > 0 && visibleEntries.length === 0 && <div className="empty-state compact-empty-state"><h3>No matching visitors</h3><p>Try another name, ticket number, or status filter.</p></div>}
              </div>
              <div className="queue-footline" aria-live="polite">
                <span>{visibleEntries.length} {visibleEntries.length === 1 ? 'visitor' : 'visitors'} shown</span>
                <span>{connectionIssue ? 'Last good update' : lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : 'Waiting for first update'}{lastUpdated && connectionIssue ? ` ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}</span>
              </div>
              {nextCursor && <div className="load-more-row"><button className="button button-secondary" onClick={loadMore} disabled={queueLoading}>{queueLoading ? 'Loading…' : 'Load more entries'}</button></div>}
            </section>
          </section>
        </>
      )}

      {queueError && activeView === 'queue' && <div className="error-banner" role="alert">{queueError}</div>}
      {clinicConfigError && <div className="error-banner config-error" role="alert"><span>{clinicConfigError}</span><button className="config-retry-button" type="button" onClick={() => setConfigAttempt((attempt) => attempt + 1)}>Retry setup</button></div>}
      <footer className="footer-note"><span>Queue updates every 5 seconds while this page is open. Wait countdowns are estimates; confirm timing with visitors. Do not record medical details in QueueCare.</span></footer>
    </main>
  )
}

export default App
