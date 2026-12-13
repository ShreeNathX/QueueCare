import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import * as SecureStore from 'expo-secure-store'

const API_BASE = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '')
const TOKEN_KEY = 'queuecare.patient.ticket-token'

const STATUS_COPY = {
  waiting: {
    title: 'You are in the queue',
    detail: 'The clinic team will update your ticket as the queue moves.',
  },
  called: {
    title: 'Please check with reception',
    detail: 'The clinic is ready for you. Follow the staff instructions.',
  },
  in_service: {
    title: 'Your visit is in progress',
    detail: 'Your ticket will update when the visit is complete.',
  },
  completed: {
    title: 'Your visit is complete',
    detail: 'Thank you. You can close this ticket or start a new check-in.',
  },
  cancelled: {
    title: 'This ticket was cancelled',
    detail: 'Please speak with reception if you still need help.',
  },
  no_show: {
    title: 'This ticket has expired',
    detail: 'Please speak with reception to join today’s queue.',
  },
}

async function requestJson(path, options = {}) {
  if (!API_BASE) {
    throw new Error('Set EXPO_PUBLIC_API_URL in the app environment before connecting to a clinic.')
  }
  const response = await fetch(`${API_BASE}${path}`, options)
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof result.detail === 'string' ? result.detail : 'The request could not be completed.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return result
}

function App() {
  const [screen, setScreen] = useState('loading')
  const [name, setName] = useState('')
  const [service, setService] = useState('')
  const [clinicConfig, setClinicConfig] = useState(null)
  const [configLoading, setConfigLoading] = useState(true)
  const [configError, setConfigError] = useState('')
  const [configAttempt, setConfigAttempt] = useState(0)
  const [ticket, setTicket] = useState(null)
  const [ticketToken, setTicketToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [connectionIssue, setConnectionIssue] = useState(false)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState(null)
  const ticketRefreshInFlight = useRef(false)
  const checkInInFlight = useRef(false)

  useEffect(() => {
    let active = true
    setConfigLoading(true)
    requestJson('/config')
      .then((result) => {
        if (!active) return
        setClinicConfig(result)
        setService((current) => result.services.includes(current) ? current : result.services[0])
        setConfigError('')
      })
      .catch((requestError) => {
        if (active) setConfigError(requestError.message)
      })
      .finally(() => {
        if (active) setConfigLoading(false)
      })
    return () => { active = false }
  }, [configAttempt])

  async function refreshTicket(token = ticketToken, quiet = false) {
    if (!token || ticketRefreshInFlight.current) return
    ticketRefreshInFlight.current = true
    if (!quiet) setRefreshing(true)
    try {
      const result = await requestJson('/patient/ticket', {
        headers: { 'X-Ticket-Token': token },
      })
      setTicket(result)
      setUpdatedAt(new Date())
      setConnectionIssue(false)
      setError('')
      setScreen('ticket')
    } catch (requestError) {
      if (requestError.status === 404) {
        try {
          await SecureStore.deleteItemAsync(TOKEN_KEY)
        } catch {
          // Keep the current session recoverable even if secure storage is unavailable.
        }
        setTicketToken('')
        setTicket(null)
        setScreen('checkin')
        setError('This ticket is no longer available. Start a new check-in.')
      } else if (!quiet) {
        setConnectionIssue(true)
        setError(requestError.message)
        if (screen === 'loading') setScreen('ticket_error')
      } else {
        setConnectionIssue(true)
      }
    } finally {
      ticketRefreshInFlight.current = false
      if (!quiet) setRefreshing(false)
    }
  }

  useEffect(() => {
    let active = true
    SecureStore.getItemAsync(TOKEN_KEY)
      .then((savedToken) => {
        if (!active) return
        if (savedToken) {
          setTicketToken(savedToken)
          return refreshTicket(savedToken)
        }
        setScreen('checkin')
      })
      .catch(() => {
        if (active) setScreen('checkin')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (screen !== 'ticket' || !ticketToken) return undefined
    const timer = setInterval(() => refreshTicket(ticketToken, true), 20000)
    return () => clearInterval(timer)
  }, [screen, ticketToken])

  async function joinQueue() {
    if (checkInInFlight.current) return
    if (!clinicConfig || !service) {
      setError('Clinic services are not available yet. Retry the clinic setup request.')
      return
    }
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Enter your name to get a ticket.')
      return
    }

    checkInInFlight.current = true
    setBusy(true)
    setError('')
    try {
      const result = await requestJson(`/patient/check-in?clinic_id=${encodeURIComponent(clinicConfig.clinic_id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: cleanName, service }),
      })
      setTicketToken(result.access_token)
      setTicket({
        ticket_code: result.ticket_code,
        service,
        status: result.status,
        eta_minutes: result.eta_minutes,
        created_at: result.created_at,
      })
      setUpdatedAt(new Date())
      setConnectionIssue(false)
      setScreen('ticket')
      try {
        await SecureStore.setItemAsync(TOKEN_KEY, result.access_token)
      } catch {
        setError('Your ticket is active, but this device could not save it. Keep the app open until your visit is complete.')
      }
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      checkInInFlight.current = false
      setBusy(false)
    }
  }

  async function startNewTicket() {
    try {
      await SecureStore.deleteItemAsync(TOKEN_KEY)
    } catch {
      // A later ticket can replace the saved value if secure storage is temporarily unavailable.
    }
    setTicketToken('')
    setTicket(null)
    setName('')
    setService(clinicConfig?.services[0] || '')
    setError('')
    setScreen('checkin')
  }

  const statusInfo = ticket ? STATUS_COPY[ticket.status] : null

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.topbar}>
          <View style={styles.brandMark}><Text style={styles.brandPlus}>+</Text></View>
          <Text style={styles.brandName}>QueueCare</Text>
          <View style={styles.topbarSpacer} />
          <Text style={styles.topbarLabel}>PATIENT</Text>
        </View>

        <View style={styles.intro}>
          <Text style={styles.kicker}>{clinicConfig ? `YOUR VISIT AT ${clinicConfig.clinic_name.toUpperCase()}` : 'YOUR CLINIC VISIT'}</Text>
          <Text style={styles.heading}>{screen === 'ticket' ? 'Your queue ticket' : 'Join the queue'}</Text>
          <Text style={styles.introText}>
            Check in simply and follow your place in {clinicConfig?.clinic_name || 'the clinic'}’s queue.
          </Text>
        </View>

        {screen === 'loading' ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primaryDark} />
            <Text style={styles.loadingText}>Loading your ticket</Text>
          </View>
        ) : screen === 'ticket_error' ? (
          <View style={styles.loadingCard}>
            <Text style={styles.loadingText}>Your saved ticket could not be loaded.</Text>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => refreshTicket(ticketToken)}
              disabled={refreshing}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
            >
              {refreshing ? <ActivityIndicator color={colors.primaryDark} /> : <Text style={styles.secondaryButtonText}>Try again</Text>}
            </Pressable>
          </View>
        ) : screen === 'ticket' && ticket ? (
          <View style={styles.ticketCard}>
            <View style={styles.ticketTopline}>
              <Text style={styles.ticketLabel}>TODAY’S TICKET</Text>
              <View
                accessibilityLabel={connectionIssue ? 'Connection interrupted; retrying' : 'Live ticket updates'}
                style={[styles.liveMark, connectionIssue && styles.liveMarkOffline]}
              >
                <View style={[styles.liveDot, connectionIssue && styles.liveDotOffline]} />
                <Text style={[styles.liveText, connectionIssue && styles.liveTextOffline]}>{connectionIssue ? 'RETRYING' : 'LIVE'}</Text>
              </View>
            </View>
            <Text style={styles.ticketCode}>{ticket.ticket_code}</Text>
            <View style={styles.divider} />
            <Text style={styles.statusTitle}>{statusInfo?.title || 'Ticket status'}</Text>
            <Text style={styles.statusDetail}>{statusInfo?.detail || ''}</Text>
            {connectionIssue && (
              <Text style={styles.connectionNote}>
                Connection interrupted. Your ticket may have changed; check with reception if you need an update.
              </Text>
            )}
            {ticket.status === 'waiting' && (
              <View style={styles.estimateBox}>
                <Text style={styles.estimateCaption}>ESTIMATED WAIT</Text>
                <Text style={styles.estimateValue}>
                  {ticket.eta_minutes === null ? 'Updating' : `About ${ticket.eta_minutes} min`}
                </Text>
                <Text style={styles.estimateNote}>This is an estimate and may change.</Text>
              </View>
            )}
            <View style={styles.serviceRow}>
              <Text style={styles.serviceCaption}>SERVICE</Text>
              <Text style={styles.serviceValue}>{ticket.service}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => refreshTicket()}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
              disabled={refreshing}
            >
              {refreshing ? <ActivityIndicator color={colors.primaryDark} /> : <Text style={styles.secondaryButtonText}>Refresh ticket</Text>}
            </Pressable>
            {updatedAt && <Text style={styles.updatedText}>Updated {updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>}
            {['completed', 'cancelled', 'no_show'].includes(ticket.status) && (
              <Pressable accessibilityRole="button" onPress={startNewTicket} style={styles.newTicketButton}>
                <Text style={styles.newTicketText}>Start a new check-in</Text>
              </Pressable>
            )}
          </View>
        ) : screen === 'checkin' && !clinicConfig ? (
          <View style={styles.loadingCard}>
            {configLoading ? (
              <>
                <ActivityIndicator color={colors.primaryDark} />
                <Text style={styles.loadingText}>Loading clinic setup</Text>
              </>
            ) : (
              <>
                <Text style={styles.loadingText}>Clinic setup is unavailable.</Text>
                <Text accessibilityRole="alert" style={styles.errorText}>{configError}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setConfigAttempt((attempt) => attempt + 1)}
                  style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
                >
                  <Text style={styles.secondaryButtonText}>Try again</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : (
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>A few details first</Text>
            <Text style={styles.formDescription}>Use the name you would like reception to call.</Text>
            <Text style={styles.fieldLabel}>YOUR NAME</Text>
            <TextInput
              accessibilityLabel="Your name"
              value={name}
              onChangeText={setName}
              maxLength={80}
              placeholder="Enter your name"
              placeholderTextColor={colors.muted}
              style={styles.textInput}
              returnKeyType="done"
            />
            <Text style={styles.fieldLabel}>SERVICE</Text>
            <View style={styles.serviceOptions}>
              {(clinicConfig?.services || []).map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: service === option }}
                  onPress={() => setService(option)}
                  style={[styles.serviceOption, service === option && styles.serviceOptionSelected]}
                >
                  <Text style={[styles.serviceOptionText, service === option && styles.serviceOptionTextSelected]}>{option}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={joinQueue}
              disabled={busy || !service || configLoading}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed, busy && styles.disabledButton]}
            >
              {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryButtonText}>Get my ticket</Text>}
            </Pressable>
            <Text style={styles.privacyText}>
              Your clinic uses your name and selected service to manage the queue. Ticket access ends after the clinic day. Do not enter medical details.
            </Text>
          </View>
        )}

        {error && screen !== 'ticket_error' ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}

        <View style={styles.helpCard}>
          <Text style={styles.helpTitle}>Need help?</Text>
          <Text style={styles.helpText}>Reception can check you in or answer questions about your ticket.</Text>
        </View>

        <Text style={styles.footer}>QueueCare uses approximate wait times. The clinic can confirm your timing.</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const colors = {
  paper: '#F0FFFF',
  surface: '#FAEBD7',
  ink: '#172620',
  muted: '#345449',
  primary: '#28D69C',
  primaryDark: '#0B6346',
  aqua: '#7FFFD4',
  line: '#BFD9CD',
  paleGreen: '#D8F9EC',
  paleRed: '#FCEBE6',
  white: '#F0F8FF',
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  page: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 22, paddingBottom: 30 },
  topbar: { height: 68, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line },
  brandMark: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  brandPlus: { color: colors.ink, fontSize: 24, fontWeight: '500', lineHeight: 27 },
  brandName: { marginLeft: 10, color: colors.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  topbarSpacer: { flex: 1 },
  topbarLabel: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  intro: { paddingTop: 32, paddingBottom: 22 },
  kicker: { marginBottom: 8, color: colors.primaryDark, fontSize: 10, fontWeight: '700', letterSpacing: 1.4 },
  heading: { color: colors.ink, fontSize: 31, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8 },
  introText: { marginTop: 9, color: colors.muted, fontSize: 14, lineHeight: 21 },
  formCard: { padding: 20, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 14 },
  formTitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  formDescription: { marginTop: 5, marginBottom: 22, color: colors.muted, fontSize: 13, lineHeight: 19 },
  fieldLabel: { marginBottom: 8, color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  textInput: { height: 48, marginBottom: 21, paddingHorizontal: 13, color: colors.ink, backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 8, fontSize: 15 },
  serviceOptions: { gap: 8, marginBottom: 22 },
  serviceOption: { minHeight: 43, justifyContent: 'center', paddingHorizontal: 13, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 8 },
  serviceOptionSelected: { backgroundColor: colors.aqua, borderColor: colors.primaryDark },
  serviceOptionText: { color: colors.ink, fontSize: 13 },
  serviceOptionTextSelected: { color: colors.primaryDark, fontWeight: '600' },
  primaryButton: { height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 8 },
  primaryButtonText: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  disabledButton: { opacity: 0.7 },
  buttonPressed: { opacity: 0.78 },
  privacyText: { marginTop: 14, color: colors.muted, textAlign: 'center', fontSize: 11, lineHeight: 16 },
  ticketCard: { padding: 21, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 14 },
  ticketTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ticketLabel: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  liveMark: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primaryDark },
  liveText: { color: colors.primaryDark, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  liveMarkOffline: { paddingHorizontal: 7, paddingVertical: 5, backgroundColor: colors.paleRed, borderRadius: 6 },
  liveDotOffline: { backgroundColor: '#782F24' },
  liveTextOffline: { color: '#782F24' },
  ticketCode: { marginTop: 10, color: colors.ink, fontSize: 36, fontWeight: '700', letterSpacing: 1 },
  divider: { height: 1, marginVertical: 18, backgroundColor: colors.line },
  statusTitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  statusDetail: { marginTop: 6, color: colors.muted, fontSize: 13, lineHeight: 19 },
  connectionNote: { marginTop: 13, padding: 10, color: '#782F24', backgroundColor: colors.paleRed, borderRadius: 8, fontSize: 11, lineHeight: 16 },
  estimateBox: { marginTop: 20, padding: 15, backgroundColor: colors.paleGreen, borderRadius: 9 },
  estimateCaption: { color: colors.primaryDark, fontSize: 9, fontWeight: '700', letterSpacing: 1.1 },
  estimateValue: { marginTop: 4, color: colors.primaryDark, fontSize: 22, fontWeight: '700' },
  estimateNote: { marginTop: 3, color: colors.muted, fontSize: 11 },
  serviceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  serviceCaption: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  serviceValue: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  secondaryButton: { height: 45, alignItems: 'center', justifyContent: 'center', marginTop: 17, backgroundColor: colors.white, borderColor: colors.primaryDark, borderWidth: 1, borderRadius: 8 },
  secondaryButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  updatedText: { marginTop: 9, color: colors.muted, textAlign: 'center', fontSize: 10 },
  newTicketButton: { alignItems: 'center', marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.line },
  newTicketText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  loadingCard: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 14 },
  loadingText: { color: colors.muted, fontSize: 13 },
  errorText: { marginTop: 12, padding: 12, color: '#782F24', backgroundColor: colors.paleRed, borderRadius: 8, fontSize: 12, lineHeight: 18 },
  helpCard: { marginTop: 17, padding: 16, backgroundColor: colors.aqua, borderRadius: 11 },
  helpTitle: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  helpText: { marginTop: 5, color: colors.muted, fontSize: 12, lineHeight: 18 },
  footer: { marginTop: 19, color: colors.muted, textAlign: 'center', fontSize: 10, lineHeight: 16 },
})

export default App
