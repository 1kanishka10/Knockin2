import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import GuardShiftControls from '../../components/GuardShiftControls.jsx'
import LiveCamera from '../../components/LiveCamera.jsx'
import SignOutButton from '../../components/SignOutButton.jsx'
import VisitorPhoto from '../../components/VisitorPhoto.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import {
  createVisit,
  findVisitor,
  getMyGuardShifts,
  listVisits,
  listVisitTargetResidents,
  markIn,
  markOut,
  markVisitorOtpVerified,
  parseVoice,
  saveVisitor,
  sendVisitPush,
  subscribeToVisits,
  uploadVisitorPhoto,
} from '../../services/index.js'
import { sanitizePhoneDigits } from '../../utils/phone.js'
import { getVisitorBadge, isReturnVisit } from '../../utils/visitorStatus.js'
import {
  buildReadbackSpeech,
  extractDigitsFromSpeech,
  getSpeechErrorMessage,
  getSpeechRecognitionConstructor,
  speakText,
  stopSpeaking,
} from '../../utils/speech.js'

const SIMULATED_OTP = '123456'
const READ_ALOUD_STORAGE_KEY = 'knockin_read_aloud'

function getInitialReadAloudPreference() {
  if (typeof window === 'undefined') return true
  try {
    const stored = window.localStorage.getItem(READ_ALOUD_STORAGE_KEY)
    if (stored === 'false') return false
    if (stored === 'true') return true
  } catch {
    // Ignore storage errors.
  }
  return true
}

function formatDestination(visitType, houses, t) {
  if (visitType === 'general') {
    return t('gh.generalDest')
  }
  if (visitType === 'houses') {
    const valid = houses
      .map((h) => ({
        block: h.block.trim().toUpperCase(),
        flat: h.flat.trim(),
      }))
      .filter((h) => h.block && h.flat)
    if (valid.length > 0) {
      return valid.map((h) => `${h.block}-${h.flat}`).join(', ')
    }
  }
  return ''
}

function formatHouseStatusLabel(status, t) {
  switch (status) {
    case 'approved':
      return t('status.acceptedShort')
    case 'rejected':
      return t('status.declinedShort')
    case 'unexpected':
      return t('status.unexpectedAlert')
    default:
      return t('status.waiting')
  }
}

function getVisitDecisionSummary(visit, t) {
  if (visit.visitType === 'general') {
    return visit.visitorOtpVerified
      ? { canMarkIn: true, note: t('gh.sumOtpVerified') }
      : { canMarkIn: false, note: t('gh.sumOtpRequired') }
  }

  const houses = visit.houses || []
  const anyApproved = houses.some((h) => h.status === 'approved')
  const anyUnexpected = houses.some((h) => h.status === 'unexpected')
  const allRespondedNo =
    houses.length > 0 &&
    houses.every((h) => h.status === 'rejected' || h.status === 'unexpected')

  if (anyApproved) {
    const acceptedFlats = houses
      .filter((h) => h.status === 'approved')
      .map((h) => `${h.block}-${h.flat}`)
      .join(', ')
    return {
      canMarkIn: true,
      note: anyUnexpected
        ? t('gh.sumAcceptedWithAlert', { flats: acceptedFlats })
        : t('gh.sumAccepted', { flats: acceptedFlats }),
    }
  }

  if (allRespondedNo) {
    return {
      canMarkIn: false,
      note: anyUnexpected ? t('gh.sumAllNoUnexpected') : t('gh.sumAllNo'),
    }
  }

  return {
    canMarkIn: false,
    note: anyUnexpected ? t('gh.sumWaitingUnexpected') : t('gh.sumWaiting'),
  }
}

function formatDateTime(value) {
  if (!value) return ''
  try {
    return new Date(value).toLocaleString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    })
  } catch {
    return value
  }
}

function WaitingVisitCallResidents({ visitId }) {
  const { t } = useLanguage()
  const [residents, setResidents] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!visitId) return undefined
    let cancelled = false
    listVisitTargetResidents({ visitId })
      .then(({ residents: rows }) => {
        if (!cancelled) {
          setResidents(rows || [])
          setLoaded(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResidents([])
          setLoaded(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [visitId])

  if (!loaded || residents.length === 0) return null

  return (
    <div className="flex flex-col gap-2 border-t-2 border-[#BAE6FD] pt-3 mt-1">
      <p className="text-sm sm:text-base font-bold text-[#334E6F]">{t('gh.callResident')}</p>
      <ul className="flex flex-col gap-2">
        {residents.map((resident) => (
          <li key={`${resident.houseId}-${resident.userId}`} className="text-base">
            {resident.phone ? (
              <a
                href={`tel:${resident.phone}`}
                className="flex min-h-12 items-center gap-2.5 rounded-xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-2.5 text-base font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition break-words"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5 shrink-0 text-[#0284C7]"
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
                </svg>
                <span>
                  {t('gh.callBtn', {
                    name: resident.name,
                    block: resident.block,
                    flat: resident.flat,
                    phone: resident.phone,
                  })}
                </span>
              </a>
            ) : (
              <span className="block rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3.5 py-2.5 text-base font-medium text-[#334E6F]">
                {resident.name} ({resident.block}-{resident.flat}) — {t('common.phoneUnavailable')}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function GuardHome() {
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  const { t, trErr } = useLanguage()
  const [shifts, setShifts] = useState([])
  const [shiftsLoading, setShiftsLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [shiftsError, setShiftsError] = useState(null)

  // Live visits list
  const [visits, setVisits] = useState([])
  const [visitsLoading, setVisitsLoading] = useState(false)
  const [visitsError, setVisitsError] = useState(null)
  const [visitsNotice, setVisitsNotice] = useState(null)
  const [actionVisitId, setActionVisitId] = useState(null)

  // Saved visitor profile search & voice match suggestions
  const [profileSearch, setProfileSearch] = useState('')
  const [profileSearchBusy, setProfileSearchBusy] = useState(false)
  const [profileSearchError, setProfileSearchError] = useState(null)
  const [profileMatches, setProfileMatches] = useState([])
  const [profileMatchContext, setProfileMatchContext] = useState(null) // 'search' | 'voice_multiple' | 'voice_new_details' | null

  // Entry workflow step: 'entry' | 'confirm' | 'otp' | 'saved'
  const [step, setStep] = useState('entry')

  // Voice capture & parsing
  const [language, setLanguage] = useState('hi-IN')
  const [spokenLanguage, setSpokenLanguage] = useState('hi-IN')
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [parsing, setParsing] = useState(false)
  const [voiceError, setVoiceError] = useState(null)

  // Editable visitor details (never pre-filled with invented values)
  const [name, setName] = useState('')
  const [nameHi, setNameHi] = useState(null)
  const [phone, setPhone] = useState('')
  const [occupation, setOccupation] = useState('')
  const [occupationHi, setOccupationHi] = useState(null)
  const [visitType, setVisitType] = useState('') // '' | 'houses' | 'general'
  const [houses, setHouses] = useState([{ block: '', flat: '' }])

  // Compulsory live photo
  const [photoBlob, setPhotoBlob] = useState(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState(null)
  const [cameraResetKey, setCameraResetKey] = useState(0)

  // Confirm / OTP / Save state
  const [readAloudEnabled, setReadAloudEnabled] = useState(getInitialReadAloudPreference)
  const [speaking, setSpeaking] = useState(false)
  const [readAloudSkipped, setReadAloudSkipped] = useState(false)
  const [otpInput, setOtpInput] = useState('')
  const [otpTranscript, setOtpTranscript] = useState('')
  const [otpListening, setOtpListening] = useState(false)
  const [otpError, setOtpError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState(null)

  // Saved references so retries after a partial error never duplicate uploads or rows
  const [uploadedPhotoPath, setUploadedPhotoPath] = useState(null)
  const [savedVisitor, setSavedVisitor] = useState(null)
  const [savedVisitId, setSavedVisitId] = useState(null)
  const [pushNotice, setPushNotice] = useState(null)

  const recognitionRef = useRef(null)
  const otpRecognitionRef = useRef(null)
  const mountedRef = useRef(true)
  const shouldKeepListeningRef = useRef(false)
  const parseOnStopRef = useRef(false)
  const restartTimerRef = useRef(null)
  const baseTranscriptRef = useRef('')
  const committedSessionTranscriptRef = useRef('')
  const activeVoiceLangRef = useRef('hi-IN')
  const readAloudRunIdRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      shouldKeepListeningRef.current = false
      parseOnStopRef.current = false
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current)
        restartTimerRef.current = null
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // Ignore teardown errors.
        }
        recognitionRef.current = null
      }
      if (otpRecognitionRef.current) {
        try {
          otpRecognitionRef.current.abort()
        } catch {
          // Ignore teardown errors.
        }
        otpRecognitionRef.current = null
      }
      stopSpeaking()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl)
      }
    }
  }, [photoPreviewUrl])

  const loadShifts = useCallback(async () => {
    setShiftsLoading(true)
    setShiftsError(null)
    try {
      const result = await getMyGuardShifts()
      setShifts(result.shifts)
    } catch (err) {
      setShiftsError(trErr(err?.message, 'gh.errLoadShifts'))
    } finally {
      setShiftsLoading(false)
    }
  }, [trErr])

  useEffect(() => {
    let cancelled = false
    getMyGuardShifts()
      .then((result) => {
        if (!cancelled) {
          setShifts(result.shifts)
          setShiftsError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setShiftsError(err?.message || 'Could not load your shifts.')
        }
      })
      .finally(() => {
        if (!cancelled) {
          setShiftsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const userIsApprovedGuard = user?.role === 'guard' && user?.membershipStatus === 'approved'
  const userIsOnShift = Boolean(user?.isOnShift)
  const userSocietyId = user?.societyId || null

  const loadVisits = useCallback(
    async ({ silent = false } = {}) => {
      if (!userIsApprovedGuard || !userSocietyId) return
      if (!silent) setVisitsLoading(true)
      try {
        const { visits: rows } = await listVisits({ societyId: userSocietyId })
        if (mountedRef.current) {
          setVisits(rows)
          setVisitsError(null)
        }
      } catch (err) {
        if (mountedRef.current) {
          setVisitsError(trErr(err?.message, 'gh.errLoadVisits'))
        }
      } finally {
        if (mountedRef.current && !silent) {
          setVisitsLoading(false)
        }
      }
    },
    [userIsApprovedGuard, userSocietyId, trErr],
  )

  useEffect(() => {
    if (!userIsApprovedGuard || !userSocietyId) return undefined

    let cancelled = false
    listVisits({ societyId: userSocietyId })
      .then(({ visits: rows }) => {
        if (!cancelled) {
          setVisits(rows)
          setVisitsError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setVisitsError(err?.message || 'Could not load visits.')
        }
      })
      .finally(() => {
        if (!cancelled) {
          setVisitsLoading(false)
        }
      })

    const subscription = subscribeToVisits({
      societyId: userSocietyId,
      onChange: () => {
        if (!cancelled) {
          loadVisits({ silent: true })
        }
      },
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [userIsApprovedGuard, userSocietyId, loadVisits])

  async function handleRefresh() {
    setRefreshing(true)
    setShiftsError(null)
    try {
      await refreshUser()
      await loadShifts()
      await loadVisits({ silent: true })
    } catch (err) {
      setShiftsError(trErr(err?.message, 'gh.errRefresh'))
    } finally {
      setRefreshing(false)
    }
  }

  function cancelVoiceListening() {
    shouldKeepListeningRef.current = false
    parseOnStopRef.current = false
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort()
      } catch {
        // Ignore abort errors.
      }
      recognitionRef.current = null
    }
    committedSessionTranscriptRef.current = ''
    setListening(false)
  }

  function finalizeStoppedVoiceSession() {
    const capturedSession = committedSessionTranscriptRef.current.trim()
    committedSessionTranscriptRef.current = ''
    const fullTranscript = [baseTranscriptRef.current, capturedSession]
      .filter(Boolean)
      .join(' ')
      .trim()
    if (fullTranscript) {
      setTranscript(fullTranscript)
    }
    setListening(false)
    if (capturedSession) {
      runParseTranscript(capturedSession, activeVoiceLangRef.current)
    } else {
      setVoiceError(t('gh.errNoSpeech'))
    }
  }

  function stopVoiceListening() {
    shouldKeepListeningRef.current = false
    parseOnStopRef.current = true
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        recognitionRef.current = null
        parseOnStopRef.current = false
        finalizeStoppedVoiceSession()
      }
      return
    }
    parseOnStopRef.current = false
    finalizeStoppedVoiceSession()
  }

  function toggleReadAloud(nextValue) {
    const enabled = Boolean(nextValue)
    setReadAloudEnabled(enabled)
    try {
      window.localStorage.setItem(READ_ALOUD_STORAGE_KEY, enabled ? 'true' : 'false')
    } catch {
      // Ignore storage errors.
    }
    if (!enabled) {
      handleStopSpeaking()
    }
  }

  function handleStopSpeaking() {
    readAloudRunIdRef.current += 1
    stopSpeaking()
    setSpeaking(false)
  }

  function handleSkipReadAloud() {
    handleStopSpeaking()
    setReadAloudSkipped(true)
    if (visitType === 'general') {
      setOtpError(null)
      setStep('otp')
    }
  }

  function stopOtpListening() {
    if (otpRecognitionRef.current) {
      try {
        otpRecognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
    }
    setOtpListening(false)
  }

  async function handleProfileSearchSubmit(event) {
    event.preventDefault()
    const clean = profileSearch.trim()
    if (!clean) {
      navigate('/guard/visitor')
      return
    }
    if (!user?.societyId) return
    setProfileSearchBusy(true)
    setProfileSearchError(null)
    setProfileMatches([])
    setProfileMatchContext(null)
    try {
      const { visitors } = await findVisitor({ societyId: user.societyId, query: clean })
      if (!mountedRef.current) return
      if (visitors.length === 1) {
        navigate(`/guard/visitor/${visitors[0].id}`)
        return
      }
      if (visitors.length > 1) {
        setProfileMatches(visitors)
        setProfileMatchContext('search')
      } else {
        setProfileSearchError(t('gh.errNoMatch'))
      }
    } catch (err) {
      if (!mountedRef.current) return
      setProfileSearchError(trErr(err?.message, 'gh.errSearch'))
    } finally {
      if (mountedRef.current) setProfileSearchBusy(false)
    }
  }

  async function runParseTranscript(textToParse, parseLang = language) {
    const clean = String(textToParse || '').trim()
    if (!clean) {
      setVoiceError('No speech was detected. Tap the mic and speak clearly, or enter details by hand.')
      return
    }

    setParsing(true)
    setVoiceError(null)
    setFormError(null)
    setProfileMatches([])
    setProfileMatchContext(null)
    setProfileSearchError(null)
    try {
      const result = await parseVoice({
        transcript: clean,
        language: parseLang,
        societyId: user?.societyId || null,
      })
      if (!mountedRef.current) return

      // Merge only explicitly spoken values; never erase already-captured details.
      if (result.name) {
        setName(result.name)
        setNameHi(result.nameHi || null)
      }
      if (result.phone) {
        const cleanParsedPhone = sanitizePhoneDigits(result.phone)
        if (cleanParsedPhone) {
          setPhone(cleanParsedPhone)
        }
      }
      if (result.occupation) {
        setOccupation(result.occupation)
        setOccupationHi(result.occupationHi || null)
      }
      if (result.visitType === 'general') {
        setVisitType('general')
        setHouses([{ block: '', flat: '' }])
      } else if (result.visitType === 'houses' && result.houses.length > 0) {
        setVisitType('houses')
        setHouses(result.houses.map((h) => ({ block: h.block || '', flat: h.flat || '' })))
      }

      const hasDestinationDetails =
        Boolean(result.visitType) || (Array.isArray(result.houses) && result.houses.length > 0)
      const lookupQuery = (result.name || result.phone || clean).trim()
      if (user?.societyId && lookupQuery) {
        try {
          const { visitors: matches } = await findVisitor({
            societyId: user.societyId,
            query: lookupQuery,
          })
          if (!mountedRef.current) return
          if (matches.length === 1 && !hasDestinationDetails) {
            navigate(`/guard/visitor/${matches[0].id}`)
            return
          }
          if (matches.length > 0) {
            setProfileMatches(matches)
            setProfileMatchContext(hasDestinationDetails ? 'voice_new_details' : 'voice_multiple')
          }
        } catch {
          // Ignore lookup errors so manual/new visit entry still works.
        }
      }
    } catch (err) {
      if (!mountedRef.current) return
      setVoiceError(
        err?.message || 'Could not parse voice details. Please enter them by hand.',
      )
    } finally {
      if (mountedRef.current) {
        setParsing(false)
      }
    }
  }

  function startRecognitionInstance(SpeechRecognition) {
    if (!shouldKeepListeningRef.current || !mountedRef.current) return

    const recognition = new SpeechRecognition()
    recognition.lang = activeVoiceLangRef.current
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    let instanceFinal = ''
    let instanceInterim = ''
    let fatalError = false

    recognition.onstart = () => {
      if (mountedRef.current) setListening(true)
    }

    recognition.onresult = (event) => {
      let nextFinal = ''
      let nextInterim = ''
      for (let i = 0; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || ''
        if (event.results[i].isFinal) {
          nextFinal += `${chunk} `
        } else {
          nextInterim += `${chunk} `
        }
      }
      instanceFinal = nextFinal.trim()
      instanceInterim = nextInterim.trim()
      const combined = [
        baseTranscriptRef.current,
        committedSessionTranscriptRef.current,
        instanceFinal,
        instanceInterim,
      ]
        .filter(Boolean)
        .join(' ')
        .trim()
      if (mountedRef.current) {
        setTranscript(combined)
      }
    }

    recognition.onerror = (event) => {
      // Ignore pauses / silence so listening continues until the guard taps Stop.
      if (event.error === 'no-speech' && shouldKeepListeningRef.current) {
        return
      }
      fatalError = true
      shouldKeepListeningRef.current = false
      parseOnStopRef.current = false
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current)
        restartTimerRef.current = null
      }
      if (!mountedRef.current) return
      setListening(false)
      setVoiceError(getSpeechErrorMessage(event.error))
    }

    recognition.onend = () => {
      recognitionRef.current = null
      const instanceText = [instanceFinal, instanceInterim].filter(Boolean).join(' ').trim()
      if (instanceText) {
        committedSessionTranscriptRef.current = [
          committedSessionTranscriptRef.current,
          instanceText,
        ]
          .filter(Boolean)
          .join(' ')
          .trim()
      }

      if (!mountedRef.current) return

      const fullTranscript = [baseTranscriptRef.current, committedSessionTranscriptRef.current]
        .filter(Boolean)
        .join(' ')
        .trim()
      if (fullTranscript) {
        setTranscript(fullTranscript)
      }

      if (shouldKeepListeningRef.current && !fatalError) {
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null
          if (shouldKeepListeningRef.current && mountedRef.current) {
            startRecognitionInstance(SpeechRecognition)
          }
        }, 150)
        return
      }

      if (parseOnStopRef.current) {
        parseOnStopRef.current = false
        finalizeStoppedVoiceSession()
      } else {
        setListening(false)
        committedSessionTranscriptRef.current = ''
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch (err) {
      recognitionRef.current = null
      shouldKeepListeningRef.current = false
      parseOnStopRef.current = false
      setListening(false)
      setVoiceError(err?.message || 'Could not start the microphone. Please try again.')
    }
  }

  function handleStartVoice() {
    setVoiceError(null)
    setFormError(null)

    const SpeechRecognition = getSpeechRecognitionConstructor()
    if (!SpeechRecognition) {
      setVoiceError(t('gh.errSpeechUnsupported'))
      return
    }

    cancelVoiceListening()

    activeVoiceLangRef.current = language
    setSpokenLanguage(language)
    baseTranscriptRef.current = transcript.trim()
    committedSessionTranscriptRef.current = ''
    shouldKeepListeningRef.current = true
    parseOnStopRef.current = false
    setListening(true)
    startRecognitionInstance(SpeechRecognition)
  }

  function handlePhotoCapture(blob) {
    setPhotoBlob(blob)
    setUploadedPhotoPath(null)
    setPhotoPreviewUrl(URL.createObjectURL(blob))
    setFormError(null)
  }

  function handleHouseChange(index, field, value) {
    setHouses((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    )
  }

  function handleAddHouse() {
    setHouses((prev) => [...prev, { block: '', flat: '' }])
  }

  function handleRemoveHouse(index) {
    setHouses((prev) => {
      const next = prev.filter((_, idx) => idx !== index)
      return next.length > 0 ? next : [{ block: '', flat: '' }]
    })
  }

  async function speakConfirmation() {
    const runId = readAloudRunIdRef.current + 1
    readAloudRunIdRef.current = runId
    setReadAloudSkipped(false)

    const { text, lang } = buildReadbackSpeech({
      language: spokenLanguage,
      name: name.trim(),
      nameHi,
      phone: phone.trim(),
      occupation: occupation.trim(),
      occupationHi,
      visitType,
      houses,
    })

    setSpeaking(true)
    await speakText(text, lang, 1.2)
    if (mountedRef.current && readAloudRunIdRef.current === runId) {
      setSpeaking(false)
    }
  }

  function handleProceedToConfirm(event) {
    event.preventDefault()
    setFormError(null)
    setOtpError(null)

    if (!name.trim()) {
      setFormError(t('gh.errEnterName'))
      return
    }
    if (!phone.trim()) {
      setFormError(t('gh.errEnterPhone'))
      return
    }
    if (sanitizePhoneDigits(phone).length !== 10) {
      setFormError(t('phone.errTenDigits'))
      return
    }
    if (!occupation.trim()) {
      setFormError(t('gh.errEnterOcc'))
      return
    }
    const destinationLabel = formatDestination(visitType, houses, t)
    if (!destinationLabel) {
      setFormError(t('gh.errSelectDest'))
      return
    }
    if (!photoBlob) {
      setFormError(t('gh.errCapturePhoto'))
      return
    }

    cancelVoiceListening()
    setReadAloudSkipped(false)
    setStep('confirm')
    if (readAloudEnabled) {
      speakConfirmation()
    } else {
      handleStopSpeaking()
    }
  }

  function handleStartOtpSpeech() {
    setOtpError(null)
    const SpeechRecognition = getSpeechRecognitionConstructor()
    if (!SpeechRecognition) {
      setOtpError(t('gh.errOtpSpeechUnsupported'))
      return
    }

    if (otpRecognitionRef.current) {
      try {
        otpRecognitionRef.current.abort()
      } catch {
        // Ignore abort errors.
      }
      otpRecognitionRef.current = null
    }

    const recognition = new SpeechRecognition()
    recognition.lang = language
    recognition.continuous = false
    recognition.interimResults = false
    recognition.maxAlternatives = 1

    let gotResult = false
    let hadError = false

    recognition.onstart = () => {
      if (mountedRef.current) setOtpListening(true)
    }

    recognition.onresult = (event) => {
      gotResult = true
      const raw = event.results?.[0]?.[0]?.transcript || ''
      const digits = extractDigitsFromSpeech(raw)
      if (!mountedRef.current) return
      setOtpTranscript(raw)
      if (digits) {
        setOtpInput(digits.slice(0, 6))
      } else {
        setOtpError(t('gh.errOtpNoDigits'))
      }
    }

    recognition.onerror = (event) => {
      hadError = true
      if (!mountedRef.current) return
      setOtpListening(false)
      setOtpError(getSpeechErrorMessage(event.error))
    }

    recognition.onend = () => {
      otpRecognitionRef.current = null
      if (!mountedRef.current) return
      setOtpListening(false)
      if (!gotResult && !hadError) {
        setOtpError(t('gh.errOtpNoSpeech'))
      }
    }

    otpRecognitionRef.current = recognition
    try {
      recognition.start()
    } catch (err) {
      otpRecognitionRef.current = null
      setOtpListening(false)
      setOtpError(err?.message || 'Could not start the microphone. Please type the OTP.')
    }
  }

  async function persistVisitorAndVisit({ verifyOtp }) {
    const isGeneral = visitType === 'general'
    if (isGeneral && !verifyOtp) {
      setOtpError(t('gh.errGeneralOtpRequired'))
      return
    }

    setSaving(true)
    setFormError(null)
    setOtpError(null)
    stopSpeaking()
    stopOtpListening()

    try {
      const societyId = user?.societyId
      if (!societyId) {
        throw new Error('Could not find your active society. Refresh shift status and try again.')
      }

      let photoPath = uploadedPhotoPath
      if (!photoPath) {
        const uploaded = await uploadVisitorPhoto({ societyId, file: photoBlob })
        photoPath = uploaded.path
        setUploadedPhotoPath(photoPath)
      }

      let visitor = savedVisitor
      if (!visitor) {
        const saved = await saveVisitor({
          societyId,
          name: name.trim(),
          phone: phone.trim(),
          occupation: occupation.trim(),
          purpose: occupation.trim(),
          photoUrl: photoPath,
        })
        visitor = saved.visitor
        setSavedVisitor(visitor)
      }

      if (verifyOtp && !visitor.otpVerified) {
        const verified = await markVisitorOtpVerified({ visitorId: visitor.id })
        visitor = {
          ...visitor,
          otpVerified: verified.otpVerified,
          otpVerifiedAt: verified.otpVerifiedAt,
        }
        setSavedVisitor(visitor)
      }

      const { visit } = await createVisit({
        societyId,
        visitorId: visitor.id,
        visitorName: visitor.name,
        visitorPhone: visitor.phone,
        purpose: occupation.trim(),
        visitType: isGeneral ? 'general' : 'houses',
        houses: isGeneral ? [] : houses,
        rawTranscript: transcript.trim() || null,
        visitorPhotoPath: photoPath,
      })

      setSavedVisitId(visit.id)
      setVisits((prev) => [visit, ...prev.filter((item) => item.id !== visit.id)])
      setPushNotice(null)
      setStep('saved')

      if (!isGeneral) {
        sendVisitPush({ visitId: visit.id })
          .then((pushRes) => {
            if (!mountedRef.current) return
            if (pushRes?.sent > 0) {
              setPushNotice(
                pushRes.failed > 0
                  ? t('gh.pushSentPartial', { sent: pushRes.sent, failed: pushRes.failed })
                  : t('gh.pushSent', { sent: pushRes.sent }),
              )
            } else if (pushRes?.failed > 0) {
              setPushNotice(t('gh.pushFailed', { failed: pushRes.failed }))
            } else if (pushRes?.skipped === 'no_subscriptions') {
              setPushNotice(t('gh.pushNoSubs'))
            } else if (pushRes?.skipped === 'no_residents') {
              setPushNotice(t('gh.pushNoResidents'))
            } else if (pushRes?.skipped === 'no_pending_houses') {
              setPushNotice(t('gh.pushNoPending'))
            } else if (pushRes?.removed > 0) {
              setPushNotice(t('gh.pushExpired'))
            }
          })
          .catch((pushErr) => {
            if (!mountedRef.current) return
            setPushNotice(t('gh.pushError', { msg: trErr(pushErr?.message) }))
          })
      }
    } catch (err) {
      const message = trErr(err?.message, 'gh.errSaveVisit')
      if (verifyOtp) {
        setOtpError(message)
      } else {
        setFormError(message)
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false)
      }
    }
  }

  function handleVerifyOtpSubmit(event) {
    event.preventDefault()
    const cleanOtp = otpInput.replace(/\D/g, '')
    if (cleanOtp !== SIMULATED_OTP) {
      setOtpError(
        t(visitType === 'general' ? 'gh.errOtpWrong' : 'gh.errOtpWrongOptional', {
          otp: SIMULATED_OTP,
        }),
      )
      return
    }
    persistVisitorAndVisit({ verifyOtp: true })
  }

  async function handleMarkIn(visit) {
    const visitId = visit?.id
    if (!visitId) return
    setActionVisitId(visitId)
    setVisitsError(null)
    setVisitsNotice(null)
    try {
      await markIn({ visitId })
      await loadVisits({ silent: true })
      if (isReturnVisit(visit)) {
        try {
          const pushRes = await sendVisitPush({ visitId, event: 'return_in' })
          if (!mountedRef.current) return
          if (pushRes?.sent > 0) {
            setVisitsNotice(
              pushRes.failed > 0
                ? t('vp.markedPushPartial', {
                    dir: t('status.in'),
                    sent: pushRes.sent,
                    failed: pushRes.failed,
                  })
                : t('vp.markedPushSent', { dir: t('status.in'), sent: pushRes.sent }),
            )
          } else if (pushRes?.failed > 0) {
            setVisitsNotice(
              t('vp.markedPushFailed', { dir: t('status.in'), failed: pushRes.failed }),
            )
          } else if (pushRes?.skipped === 'no_subscriptions') {
            setVisitsNotice(t('vp.markedPushNoSubs', { dir: t('status.in') }))
          }
        } catch (pushErr) {
          if (mountedRef.current) {
            setVisitsNotice(t('gh.pushError', { msg: trErr(pushErr?.message) }))
          }
        }
      }
    } catch (err) {
      setVisitsError(trErr(err?.message, 'gh.errMarkIn'))
    } finally {
      if (mountedRef.current) setActionVisitId(null)
    }
  }

  async function handleMarkOut(visit) {
    const visitId = visit?.id
    if (!visitId) return
    setActionVisitId(visitId)
    setVisitsError(null)
    setVisitsNotice(null)
    try {
      await markOut({ visitId })
      await loadVisits({ silent: true })
      if (isReturnVisit(visit)) {
        try {
          const pushRes = await sendVisitPush({ visitId, event: 'return_out' })
          if (!mountedRef.current) return
          if (pushRes?.sent > 0) {
            setVisitsNotice(
              pushRes.failed > 0
                ? t('vp.markedPushPartial', {
                    dir: t('status.out'),
                    sent: pushRes.sent,
                    failed: pushRes.failed,
                  })
                : t('vp.markedPushSent', { dir: t('status.out'), sent: pushRes.sent }),
            )
          } else if (pushRes?.failed > 0) {
            setVisitsNotice(
              t('vp.markedPushFailed', { dir: t('status.out'), failed: pushRes.failed }),
            )
          } else if (pushRes?.skipped === 'no_subscriptions') {
            setVisitsNotice(t('vp.markedPushNoSubs', { dir: t('status.out') }))
          }
        } catch (pushErr) {
          if (mountedRef.current) {
            setVisitsNotice(t('gh.pushError', { msg: trErr(pushErr?.message) }))
          }
        }
      }
    } catch (err) {
      setVisitsError(trErr(err?.message, 'gh.errMarkOut'))
    } finally {
      if (mountedRef.current) setActionVisitId(null)
    }
  }

  function handleResetEntry() {
    handleStopSpeaking()
    cancelVoiceListening()
    stopOtpListening()
    setStep('entry')
    setTranscript('')
    baseTranscriptRef.current = ''
    setVoiceError(null)
    setName('')
    setNameHi(null)
    setPhone('')
    setOccupation('')
    setOccupationHi(null)
    setVisitType('')
    setHouses([{ block: '', flat: '' }])
    setPhotoBlob(null)
    setPhotoPreviewUrl(null)
    setCameraResetKey((k) => k + 1)
    setOtpInput('')
    setOtpTranscript('')
    setOtpError(null)
    setFormError(null)
    setUploadedPhotoPath(null)
    setSavedVisitor(null)
    setSavedVisitId(null)
    setPushNotice(null)
    setProfileMatches([])
    setProfileMatchContext(null)
    setReadAloudSkipped(false)
    setSpokenLanguage(language)
  }

  const isGeneralVisit = visitType === 'general'
  const destinationLabel = formatDestination(visitType, houses, t)
  const latestCreatedVisit = savedVisitId
    ? visits.find((v) => v.id === savedVisitId) || null
    : null

  function renderVisitControls(visit) {
    const decision = getVisitDecisionSummary(visit, t)
    const busy = actionVisitId === visit.id

    return (
      <div className="flex flex-col gap-3 pt-2 border-t border-[#BAE6FD]">
        <p className="text-base sm:text-lg text-[#0B1F3A] flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="font-bold">{t('gh.gateStatus')}</strong>{' '}
          <span className="inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-0.5 text-sm sm:text-base font-extrabold uppercase tracking-wide text-[#0B1F3A]">
            {t(`status.${visit.gateStatus}`)}
          </span>
          {visit.inAt ? (
            <span className="text-sm sm:text-base font-medium text-[#334E6F]">
              {` (${t('status.in')}: ${formatDateTime(visit.inAt)})`}
            </span>
          ) : (
            ''
          )}
          {visit.outAt ? (
            <span className="text-sm sm:text-base font-medium text-[#334E6F]">
              {` (${t('status.out')}: ${formatDateTime(visit.outAt)})`}
            </span>
          ) : (
            ''
          )}
        </p>

        {visit.visitType === 'houses' ? (
          <ul className="flex flex-col gap-2">
            {(visit.houses || []).map((house) => (
              <li
                key={house.houseId}
                className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3.5 py-2.5 text-base sm:text-lg text-[#0B1F3A]"
              >
                <span className="font-semibold">
                  {house.block}-{house.flat}:{' '}
                </span>
                <strong
                  className={
                    house.status === 'unexpected'
                      ? 'font-extrabold underline decoration-2 text-[#0B1F3A]'
                      : house.status === 'approved'
                        ? 'font-extrabold text-[#0284C7]'
                        : 'font-bold text-[#0B1F3A]'
                  }
                >
                  {formatHouseStatusLabel(house.status, t)}
                </strong>
                {house.note ? ` — ${house.note}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3.5 py-2.5 text-base sm:text-lg text-[#0B1F3A]">
            <strong>{t('gh.typeGeneral')}</strong>{' '}
            {t('gh.generalOtpLine', {
              state: visit.visitorOtpVerified ? t('status.verified') : t('status.notVerified'),
            })}
          </p>
        )}

        {userIsOnShift && visit.gateStatus === 'waiting' && (
          <>
            <p className="rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] px-3.5 py-2.5 text-base font-semibold text-[#0B1F3A]">
              {decision.note}
            </p>
            <button
              type="button"
              onClick={() => handleMarkIn(visit)}
              disabled={busy || !decision.canMarkIn}
              className="min-h-14 w-full rounded-2xl bg-[#0B1F3A] px-5 py-3.5 text-lg sm:text-xl font-bold text-white shadow-md shadow-[#0B1F3A]/20 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {busy ? t('gh.updating') : t('gh.markIn')}
            </button>
            {visit.visitType === 'houses' && <WaitingVisitCallResidents visitId={visit.id} />}
          </>
        )}

        {userIsOnShift && visit.gateStatus === 'in' && (
          <button
            type="button"
            onClick={() => handleMarkOut(visit)}
            disabled={busy}
            className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#0B1F3A] px-5 py-3.5 text-lg sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {busy ? t('gh.updating') : t('gh.markOut')}
          </button>
        )}
      </div>
    )
  }

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col">
      <header className="relative overflow-hidden bg-[#0B1F3A] px-5 pt-8 pb-16 rounded-b-[2.5rem] shadow-xl shadow-[#0B1F3A]/15">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-14 h-52 w-52 rounded-full bg-[#38BDF8]/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-14 h-48 w-48 rounded-full bg-[#7DD3FC]/15 blur-2xl"
        />

        <div className="relative mx-auto w-full max-w-2xl flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3.5">
            <div className="inline-flex shrink-0 items-center justify-center rounded-2xl bg-white px-3.5 py-2 shadow-md ring-2 ring-[#7DD3FC]/50">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-10 sm:h-12 w-auto max-w-[160px] object-contain"
              />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
              {t('gh.title')}
            </h1>
          </div>

          {user?.isOnShift ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="inline-flex items-center gap-2 rounded-full bg-[#E0F2FE] px-4 py-1.5 text-base sm:text-lg font-extrabold text-[#0B1F3A]">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#0284C7]" />
                {t('gh.onShift')}
              </p>
              {user?.societyName && (
                <p className="rounded-full bg-white/15 border border-[#7DD3FC]/40 px-4 py-1.5 text-base sm:text-lg font-semibold text-white">
                  {t('common.society')}: {user.societyName}
                </p>
              )}
            </div>
          ) : (
            <p className="inline-flex self-start items-center gap-2 rounded-full bg-white/15 border border-[#BAE6FD]/40 px-4 py-2 text-lg font-bold text-white">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#BAE6FD]" />
              {t('gh.offShift')}
            </p>
          )}
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        {user?.isOnShift && (
          <>
            {profileMatches.length > 0 && (
              <section className="rounded-[1.75rem] bg-white border-2 border-[#0284C7] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/10 flex flex-col gap-4">
                <h3 className="text-xl sm:text-2xl font-extrabold text-[#0B1F3A]">
                  {profileMatchContext === 'voice_new_details'
                    ? t('gh.savedProfileFound')
                    : t('gh.matchingProfiles')}
                </h3>
                {profileMatchContext === 'voice_new_details' && (
                  <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                    {t('gh.savedProfileHint')}
                  </p>
                )}
                <ul className="flex flex-col gap-3">
                  {profileMatches.map((match) => {
                    const badge = getVisitorBadge(match)
                    return (
                      <li
                        key={match.id}
                        className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex gap-3.5 items-start"
                      >
                        <VisitorPhoto
                          path={match.photoUrl}
                          alt={match.name}
                          className="w-20 h-20 object-cover rounded-2xl border-2 border-[#7DD3FC] bg-white shrink-0"
                        />
                        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                          <p className="text-lg font-bold text-[#0B1F3A] break-words">
                            <strong>{match.name}</strong>
                            {match.occupation ? ` — ${match.occupation}` : ''}
                          </p>
                          <p className="text-base font-medium text-[#334E6F]">
                            {t('common.phone')}: {match.phone || t('common.notProvided')}
                          </p>
                          <div className="flex gap-2 items-center flex-wrap">
                            {badge && (
                              <span className={badge.className}>
                                {badge.labelKey ? t(badge.labelKey) : badge.label}
                              </span>
                            )}
                            <span className="inline-flex items-center rounded-full bg-white border border-[#7DD3FC] px-3 py-0.5 text-sm font-bold text-[#0B1F3A]">
                              {match.activeVisit ? t('status.inside') : t('status.outside')}
                            </span>
                          </div>
                          <Link
                            to={`/guard/visitor/${match.id}`}
                            className="mt-1 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0B1F3A] px-4 py-2 text-base font-bold text-white hover:bg-[#132F55] transition"
                          >
                            {t('gh.openProfile')}
                          </Link>
                        </div>
                      </li>
                    )
                  })}
                </ul>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMatches([])
                    setProfileMatchContext(null)
                  }}
                  className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A]/25 px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition"
                >
                  {t('gh.dismissMatches')}
                </button>
              </section>
            )}

            {step === 'entry' && (
              <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-6">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B1F3A]">
                  {t('gh.newEntry')}
                </h2>

                <div className="rounded-3xl bg-[#E0F2FE] border-2 border-[#7DD3FC] p-5 sm:p-6 flex flex-col gap-5">
                  <label className="flex flex-col gap-2">
                    <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">
                      {t('gh.speechLang')}
                    </span>
                    <select
                      value={language}
                      onChange={(e) => {
                        setLanguage(e.target.value)
                        if (!transcript.trim()) {
                          setSpokenLanguage(e.target.value)
                        }
                      }}
                      disabled={listening || parsing}
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-white px-4 py-3 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="hi-IN">{t('gh.langHi')}</option>
                      <option value="en-IN">{t('gh.langEn')}</option>
                    </select>
                  </label>

                  <div className="flex flex-col items-center gap-4 py-2">
                    <div className="relative flex items-center justify-center">
                      {listening && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-[#38BDF8]/40 animate-ping"
                        />
                      )}
                      {listening ? (
                        <button
                          type="button"
                          onClick={stopVoiceListening}
                          className="relative flex h-44 w-44 sm:h-52 sm:w-52 flex-col items-center justify-center gap-3 rounded-full bg-[#0284C7] text-white shadow-2xl shadow-[#0B1F3A]/35 ring-8 ring-[#7DD3FC] hover:bg-[#0369A1] active:scale-95 focus-visible:outline-none focus-visible:ring-8 focus-visible:ring-[#0B1F3A] transition px-4 text-center"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="h-16 w-16 sm:h-20 sm:w-20"
                          >
                            <rect x="6" y="6" width="12" height="12" rx="2.5" />
                          </svg>
                          <span className="text-xl sm:text-2xl font-extrabold leading-tight">
                            {t('gh.stopListening')}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStartVoice}
                          disabled={parsing}
                          className="relative flex h-44 w-44 sm:h-52 sm:w-52 flex-col items-center justify-center gap-3 rounded-full bg-[#0B1F3A] text-white shadow-2xl shadow-[#0B1F3A]/35 ring-8 ring-white hover:bg-[#132F55] active:scale-95 focus-visible:outline-none focus-visible:ring-8 focus-visible:ring-[#38BDF8] transition disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 px-4 text-center"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-16 w-16 sm:h-20 sm:w-20 text-[#7DD3FC]"
                          >
                            <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
                            <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                            <line x1="12" y1="19" x2="12" y2="22" />
                            <line x1="8" y1="22" x2="16" y2="22" />
                          </svg>
                          <span className="text-xl sm:text-2xl font-extrabold leading-tight">
                            {parsing ? t('gh.parsing') : t('gh.tapMic')}
                          </span>
                        </button>
                      )}
                    </div>

                    {listening && (
                      <p className="w-full rounded-2xl bg-white border-2 border-[#0284C7] px-4 py-3 text-center text-base sm:text-lg font-bold text-[#0B1F3A]">
                        {t('gh.listeningHint')}
                      </p>
                    )}

                    {transcript && !listening && (
                      <button
                        type="button"
                        onClick={() => runParseTranscript(transcript, spokenLanguage)}
                        disabled={parsing}
                        className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {t('gh.parseTranscript')}
                      </button>
                    )}
                  </div>

                  <label className="flex flex-col gap-2">
                    <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">
                      {t('gh.transcript')}
                    </span>
                    <textarea
                      rows={2}
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                      disabled={listening || parsing}
                      className="w-full rounded-2xl border-2 border-[#7DD3FC] bg-white px-4 py-3 text-lg font-medium text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>

                  {voiceError && (
                    <p
                      role="alert"
                      className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
                    >
                      {trErr(voiceError, 'gh.errParse')}
                    </p>
                  )}
                </div>

                <form onSubmit={handleProceedToConfirm} className="flex flex-col gap-5">
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('gh.visitorName')}
                    </span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value)
                        setNameHi(null)
                      }}
                      disabled={parsing || saving}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('gh.phoneLabel')}
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => {
                        const next = sanitizePhoneDigits(e.target.value)
                        setPhone(next)
                        if (formError === t('phone.errTenDigits') && next.length === 10) {
                          setFormError(null)
                        }
                      }}
                      onBlur={() => {
                        if (phone.length > 0 && phone.length < 10) {
                          setFormError(t('phone.errTenDigits'))
                        }
                      }}
                      disabled={parsing || saving}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold tabular-nums tracking-wide text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('gh.occupationLabel')}
                    </span>
                    <input
                      type="text"
                      value={occupation}
                      onChange={(e) => {
                        setOccupation(e.target.value)
                        setOccupationHi(null)
                      }}
                      disabled={parsing || saving}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>

                  <fieldset className="rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F7FF]/60 p-4 flex flex-col gap-3">
                    <legend className="px-2 text-lg font-bold text-[#0B1F3A]">
                      {t('gh.destination')}
                    </legend>
                    <label
                      className={
                        visitType === 'houses'
                          ? 'flex items-center gap-3 min-h-14 rounded-2xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-4 py-3 text-lg font-bold text-[#0B1F3A] cursor-pointer transition'
                          : 'flex items-center gap-3 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-white px-4 py-3 text-lg font-semibold text-[#0B1F3A] cursor-pointer hover:border-[#7DD3FC] transition'
                      }
                    >
                      <input
                        type="radio"
                        name="visitType"
                        value="houses"
                        checked={visitType === 'houses'}
                        onChange={() => setVisitType('houses')}
                        className="h-5 w-5 shrink-0 accent-[#0B1F3A]"
                      />
                      <span>{t('gh.specificFlats')}</span>
                    </label>
                    <label
                      className={
                        visitType === 'general'
                          ? 'flex items-center gap-3 min-h-14 rounded-2xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-4 py-3 text-lg font-bold text-[#0B1F3A] cursor-pointer transition'
                          : 'flex items-center gap-3 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-white px-4 py-3 text-lg font-semibold text-[#0B1F3A] cursor-pointer hover:border-[#7DD3FC] transition'
                      }
                    >
                      <input
                        type="radio"
                        name="visitType"
                        value="general"
                        checked={visitType === 'general'}
                        onChange={() => setVisitType('general')}
                        className="h-5 w-5 shrink-0 accent-[#0B1F3A]"
                      />
                      <span>{t('gh.generalVisit')}</span>
                    </label>

                    {visitType === 'houses' && (
                      <div className="flex flex-col gap-3 pt-1">
                        {houses.map((house, idx) => (
                          <div
                            key={idx}
                            className="flex flex-col sm:flex-row gap-2.5 rounded-2xl bg-white border border-[#BAE6FD] p-3"
                          >
                            <div className="grid grid-cols-2 gap-2.5 flex-1">
                              <input
                                type="text"
                                aria-label={`Block ${idx + 1}`}
                                placeholder={t('gh.blockPlaceholder')}
                                value={house.block}
                                onChange={(e) => handleHouseChange(idx, 'block', e.target.value)}
                                className="min-h-14 w-full min-w-0 rounded-xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-3 py-2.5 text-lg font-bold text-[#0B1F3A] placeholder:text-base placeholder:font-medium placeholder:text-[#334E6F]/60 focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD]"
                              />
                              <input
                                type="text"
                                aria-label={`Flat ${idx + 1}`}
                                placeholder={t('gh.flatPlaceholder')}
                                value={house.flat}
                                onChange={(e) => handleHouseChange(idx, 'flat', e.target.value)}
                                className="min-h-14 w-full min-w-0 rounded-xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-3 py-2.5 text-lg font-bold text-[#0B1F3A] placeholder:text-base placeholder:font-medium placeholder:text-[#334E6F]/60 focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD]"
                              />
                            </div>
                            {houses.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveHouse(idx)}
                                className="min-h-14 rounded-xl bg-white border-2 border-[#0B1F3A]/25 px-4 py-2.5 text-base sm:text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition"
                              >
                                {t('common.remove')}
                              </button>
                            )}
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={handleAddHouse}
                          className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition"
                        >
                          {t('gh.addFlat')}
                        </button>
                      </div>
                    )}
                  </fieldset>

                  <div className="[&_section]:rounded-2xl [&_section]:border-2 [&_section]:border-[#7DD3FC] [&_section]:bg-[#F0F7FF] [&_section]:p-4 [&_section]:flex [&_section]:flex-col [&_section]:gap-3 [&_span]:text-lg [&_span]:font-bold [&_span]:text-[#0B1F3A] [&_video]:w-full [&_video]:max-w-sm [&_video]:rounded-2xl [&_video]:border-2 [&_video]:border-[#0B1F3A] [&_video]:mx-auto [&_img]:w-44 [&_img]:h-44 [&_img]:object-cover [&_img]:rounded-2xl [&_img]:border-2 [&_img]:border-[#0B1F3A] [&_img]:mx-auto [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-[#E0F2FE] [&_button]:border-2 [&_button]:border-[#0B1F3A] [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:bg-[#BAE6FD] [&_button:disabled]:opacity-50 [&_button:disabled]:cursor-not-allowed [&_div.flex.gap-2]:flex-col sm:[&_div.flex.gap-2]:flex-row [&_p[role=alert]]:rounded-2xl [&_p[role=alert]]:bg-white [&_p[role=alert]]:border-2 [&_p[role=alert]]:border-[#0B1F3A] [&_p[role=alert]]:border-l-8 [&_p[role=alert]]:px-4 [&_p[role=alert]]:py-3 [&_p[role=alert]]:text-base [&_p[role=alert]]:font-bold [&_p[role=alert]]:text-[#0B1F3A]">
                    <LiveCamera
                      key={cameraResetKey}
                      label={t('gh.visitorPhotoLabel')}
                      facingMode="environment"
                      alt={t('gh.visitorPhotoAlt')}
                      disabled={saving}
                      onCapture={handlePhotoCapture}
                      previewUrl={photoPreviewUrl}
                    />
                  </div>

                  {formError && (
                    <p
                      role="alert"
                      className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
                    >
                      {trErr(formError)}
                    </p>
                  )}

                  <label className="flex items-center justify-between gap-3 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F7FF] px-4 py-3 cursor-pointer">
                    <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">
                      {t('gh.readAloudOnReview')}
                    </span>
                    <input
                      type="checkbox"
                      checked={readAloudEnabled}
                      onChange={(e) => toggleReadAloud(e.target.checked)}
                      className="h-6 w-6 shrink-0 accent-[#0B1F3A]"
                    />
                  </label>

                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="submit"
                      disabled={parsing || saving}
                      className="min-h-16 flex-1 rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl sm:text-2xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
                    >
                      {readAloudEnabled ? t('gh.reviewReadAloud') : t('gh.reviewDetails')}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetEntry}
                      disabled={saving}
                      className="min-h-16 sm:w-auto rounded-2xl bg-white border-2 border-[#0B1F3A]/30 px-6 py-4 text-xl font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#BAE6FD] transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {t('common.clear')}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {step === 'confirm' && (
              <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B1F3A]">
                  {t('gh.confirmTitle')}
                </h2>

                {photoPreviewUrl && (
                  <img
                    src={photoPreviewUrl}
                    alt={t('gh.visitorPhotoAlt')}
                    className="w-44 h-44 object-cover rounded-3xl border-4 border-[#BAE6FD] shadow-md mx-auto"
                  />
                )}

                <div className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex flex-col gap-2.5 text-lg sm:text-xl text-[#0B1F3A]">
                  <p>
                    <strong>{t('common.name')}:</strong> {name.trim()}
                  </p>
                  <p>
                    <strong>{t('common.phone')}:</strong> {phone.trim()}
                  </p>
                  <p>
                    <strong>{t('common.occupation')}:</strong> {occupation.trim()}
                  </p>
                  <p>
                    <strong>{t('gh.destination')}:</strong> {destinationLabel}
                  </p>
                </div>

                {isGeneralVisit ? (
                  <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]">
                    {t('gh.generalOtpNotice')}
                  </p>
                ) : (
                  <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-lg font-bold text-[#0B1F3A]">
                    {t('gh.askVerifyOtp')}
                  </p>
                )}

                <label className="flex items-center justify-between gap-3 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F7FF] px-4 py-3 cursor-pointer">
                  <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">
                    {t('gh.readAloudLang', {
                      lang: spokenLanguage.toLowerCase().startsWith('hi')
                        ? t('gh.hindi')
                        : t('gh.english'),
                    })}
                  </span>
                  <input
                    type="checkbox"
                    checked={readAloudEnabled}
                    onChange={(e) => toggleReadAloud(e.target.checked)}
                    className="h-6 w-6 shrink-0 accent-[#0B1F3A]"
                  />
                </label>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={speakConfirmation}
                    disabled={saving}
                    className="min-h-14 flex-1 rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {speaking ? t('gh.speaking') : t('gh.readAloudAgain')}
                  </button>
                  <button
                    type="button"
                    onClick={handleStopSpeaking}
                    disabled={!speaking}
                    className="min-h-14 flex-1 rounded-2xl bg-white border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {t('gh.stop')}
                  </button>
                  <button
                    type="button"
                    onClick={handleSkipReadAloud}
                    disabled={saving}
                    className="min-h-14 flex-1 rounded-2xl bg-white border-2 border-[#0B1F3A]/40 px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('gh.skip')}
                  </button>
                </div>
                {readAloudSkipped && !speaking && (
                  <p className="text-sm sm:text-base font-medium text-[#334E6F]">
                    {t('gh.readAloudSkipped')}
                  </p>
                )}

                {formError && (
                  <p
                    role="alert"
                    className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
                  >
                    {trErr(formError)}
                  </p>
                )}

                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      handleStopSpeaking()
                      setOtpError(null)
                      setStep('otp')
                    }}
                    disabled={saving}
                    className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isGeneralVisit ? t('gh.verifyOtpRequired') : t('gh.yesVerifyOtp')}
                  </button>
                  {!isGeneralVisit && (
                    <button
                      type="button"
                      onClick={() => persistVisitorAndVisit({ verifyOtp: false })}
                      disabled={saving}
                      className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {saving ? t('gh.savingSending') : t('gh.sendUnverified')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      handleStopSpeaking()
                      setSavedVisitor(null)
                      setStep('entry')
                    }}
                    disabled={saving}
                    className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A]/25 px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('gh.backToEdit')}
                  </button>
                </div>
              </section>
            )}

            {step === 'otp' && (
              <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B1F3A]">
                  {t('gh.otpTitle')}
                </h2>

                <div className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex flex-col gap-1.5 text-lg text-[#0B1F3A]">
                  <p>
                    {t('common.phone')}: <strong className="tabular-nums">{phone.trim()}</strong>
                  </p>
                  <p className="font-semibold text-[#334E6F]">
                    {t('gh.simulatedOtp', { otp: SIMULATED_OTP })}
                  </p>
                  {isGeneralVisit && (
                    <p className="mt-1 font-bold text-[#0B1F3A]">
                      {t('gh.otpCompulsory')}
                    </p>
                  )}
                </div>

                <div className="rounded-3xl bg-[#E0F2FE] border-2 border-[#7DD3FC] p-5 flex flex-col items-center gap-3">
                  <div className="relative flex items-center justify-center">
                    {otpListening && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full bg-[#38BDF8]/40 animate-ping"
                      />
                    )}
                    {otpListening ? (
                      <button
                        type="button"
                        onClick={stopOtpListening}
                        className="relative flex h-40 w-40 flex-col items-center justify-center gap-2 rounded-full bg-[#0284C7] text-white shadow-xl ring-8 ring-[#7DD3FC] hover:bg-[#0369A1] active:scale-95 transition px-3 text-center"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          className="h-14 w-14"
                        >
                          <rect x="6" y="6" width="12" height="12" rx="2.5" />
                        </svg>
                        <span className="text-xl font-extrabold leading-tight">
                          {t('gh.stopListening')}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartOtpSpeech}
                        disabled={saving}
                        className="relative flex h-40 w-40 flex-col items-center justify-center gap-2 rounded-full bg-[#0B1F3A] text-white shadow-xl ring-8 ring-white hover:bg-[#132F55] active:scale-95 transition disabled:opacity-60 disabled:cursor-not-allowed px-3 text-center"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="h-14 w-14 text-[#7DD3FC]"
                        >
                          <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
                          <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                          <line x1="12" y1="19" x2="12" y2="22" />
                          <line x1="8" y1="22" x2="16" y2="22" />
                        </svg>
                        <span className="text-xl font-extrabold leading-tight">
                          {t('gh.speakOtp')}
                        </span>
                      </button>
                    )}
                  </div>
                  {otpTranscript && (
                    <p className="w-full rounded-xl bg-white border border-[#7DD3FC] px-3.5 py-2 text-center text-base font-semibold text-[#0B1F3A]">
                      {t('gh.heard', { text: otpTranscript })}
                    </p>
                  )}
                </div>

                <form onSubmit={handleVerifyOtpSubmit} className="flex flex-col gap-4">
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">{t('gh.enterOtp')}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      disabled={saving}
                      required
                      className="h-16 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 text-center text-3xl font-extrabold tracking-[0.28em] sm:tracking-[0.4em] tabular-nums text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>

                  {otpError && (
                    <p
                      role="alert"
                      className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
                    >
                      {trErr(otpError)}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {saving ? t('gh.verifyingSaving') : t('gh.verifyCreateVisit')}
                  </button>
                </form>

                {!isGeneralVisit && (
                  <button
                    type="button"
                    onClick={() => persistVisitorAndVisit({ verifyOtp: false })}
                    disabled={saving}
                    className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('gh.saveUnverifiedInstead')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopOtpListening()
                    setStep('confirm')
                  }}
                  disabled={saving}
                  className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A]/25 px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('common.back')}
                </button>
              </section>
            )}

            {step === 'saved' && latestCreatedVisit && (
              <section className="rounded-[2rem] bg-white border-2 border-[#0284C7] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B1F3A]">
                  {latestCreatedVisit.visitType === 'general'
                    ? t('gh.generalReady')
                    : t('gh.visitSent')}
                </h2>
                {photoPreviewUrl && (
                  <img
                    src={photoPreviewUrl}
                    alt={t('gh.visitorPhotoAlt')}
                    className="w-40 h-40 object-cover rounded-3xl border-4 border-[#BAE6FD] shadow-md mx-auto"
                  />
                )}
                <div className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] p-4 flex flex-col gap-1.5 text-lg text-[#0B1F3A]">
                  <p>
                    <strong>{t('common.name')}:</strong> {latestCreatedVisit.visitorName}
                  </p>
                  <p>
                    <strong>{t('common.phone')}:</strong> {latestCreatedVisit.visitorPhone}
                  </p>
                  <p>
                    <strong>{t('common.occupation')}:</strong> {latestCreatedVisit.purpose}
                  </p>
                </div>
                {renderVisitControls(latestCreatedVisit)}
                {pushNotice && (
                  <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
                    {pushNotice}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleResetEntry}
                  className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] transition"
                >
                  {t('gh.newVisitorEntry')}
                </button>
              </section>
            )}
          </>
        )}

        {userIsApprovedGuard && (
          <>
            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3.5">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {t('gh.savedVisitors')}{!userIsOnShift ? t('gh.readOnlySuffix') : ''}
              </h2>
              <form onSubmit={handleProfileSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="search"
                  placeholder={t('gh.searchPlaceholder')}
                  value={profileSearch}
                  onChange={(e) => setProfileSearch(e.target.value)}
                  disabled={profileSearchBusy}
                  className="min-h-14 flex-1 min-w-0 rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-semibold text-[#0B1F3A] placeholder:text-[#334E6F]/60 placeholder:font-medium focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <button
                  type="submit"
                  disabled={profileSearchBusy}
                  className="min-h-14 rounded-2xl bg-[#0B1F3A] px-6 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {profileSearchBusy ? t('common.searching') : t('common.search')}
                </button>
              </form>
              <Link
                to="/guard/visitor"
                className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-2.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition"
              >
                {t('gh.browseProfiles')}
              </Link>
              {profileSearchError && (
                <p
                  role="alert"
                  className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]"
                >
                  {trErr(profileSearchError)}
                </p>
              )}
            </section>

            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {userIsOnShift ? t('gh.liveGateVisits') : t('gh.allGateVisitsRo')}
              </h2>
              {!userIsOnShift && (
                <p className="rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] px-3.5 py-2.5 text-base font-semibold text-[#0B1F3A]">
                  {t('gh.offShiftVisitsHint')}
                </p>
              )}
              {visitsNotice && (
                <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
                  {visitsNotice}
                </p>
              )}
              {visitsError && (
                <p
                  role="alert"
                  className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]"
                >
                  {trErr(visitsError)}
                </p>
              )}
              {visitsLoading ? (
                <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
                  {t('gh.loadingVisits')}
                </p>
              ) : visits.length === 0 ? (
                <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
                  {t('gh.noVisits')}
                </p>
              ) : (
                <ul className="flex flex-col gap-3.5">
                  {visits.map((visit) => (
                    <li
                      key={visit.id}
                      className="rounded-2xl bg-white border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-2.5 shadow-sm"
                    >
                      <div className="flex gap-3.5 items-start">
                        {visit.visitorPhotoPath && (
                          <VisitorPhoto
                            path={visit.visitorPhotoPath}
                            alt={visit.visitorName}
                            className="w-16 h-16 object-cover rounded-xl border-2 border-[#7DD3FC] bg-[#F0F7FF] shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1 flex flex-col gap-1">
                          <p className="text-xl font-extrabold text-[#0B1F3A] break-words">
                            <strong>{visit.visitorName}</strong> — {visit.purpose}
                          </p>
                          <p className="text-base font-medium text-[#334E6F]">
                            {t('common.phone')}: {visit.visitorPhone || t('common.notProvided')} |{' '}
                            {formatDateTime(visit.createdAt)}
                          </p>
                        </div>
                      </div>
                      {renderVisitControls(visit)}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <nav className="flex flex-col gap-2">
              <Link
                to="/guard/visitor"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition"
              >
                {t('gh.savedVisitorProfiles')}
              </Link>
            </nav>
          </>
        )}

        <GuardShiftControls
          societyId={userSocietyId}
          userId={user?.id}
          shifts={shifts}
          shiftsLoading={shiftsLoading}
          onShiftChanged={handleRefresh}
        />

        {shiftsError && (
          <p
            role="alert"
            className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
          >
            {trErr(shiftsError)}
          </p>
        )}

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {refreshing ? t('common.refreshing') : t('gh.refreshShift')}
          </button>
          <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_button:disabled]:cursor-not-allowed [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </div>
      </div>
    </main>
  )
}
