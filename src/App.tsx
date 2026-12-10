import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Camera, Copy, Heart, Link2, Mic, MicOff, Video, VideoOff, X } from 'lucide-react'
import { jsPDF } from 'jspdf'
import Peer, { type DataConnection, type MediaConnection } from 'peerjs'
import './App.css'

type Screen = 'home' | 'create' | 'waiting' | 'booth' | 'result'
type EffectPack = {
  id: string
  name: string
  description: string
  filter: string
}

type RoomMessage =
  | { type: 'hello'; name: string }
  | { type: 'capture'; poseIndex: number }
  | { type: 'photo-start'; transferId: string; poseIndex: number; chunkCount: number; senderName: string }
  | { type: 'photo-chunk'; transferId: string; chunkIndex: number; content: string }
  | { type: 'retake' }

type PhotoTransfer = {
  poseIndex: number
  senderName: string
  chunks: (string | undefined)[]
}

const photoChunkSize = 48_000

const isRoomMessage = (value: unknown): value is RoomMessage => {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false
  const message = value as Record<string, unknown>
  if (message.type === 'hello') return typeof message.name === 'string'
  if (message.type === 'capture') return Number.isInteger(message.poseIndex) && Number(message.poseIndex) >= 0 && Number(message.poseIndex) < 8
  if (message.type === 'photo-start') {
    return typeof message.transferId === 'string'
      && Number.isInteger(message.poseIndex) && Number(message.poseIndex) >= 0 && Number(message.poseIndex) < 8
      && Number.isInteger(message.chunkCount) && Number(message.chunkCount) > 0 && Number(message.chunkCount) <= 256
      && typeof message.senderName === 'string'
  }
  if (message.type === 'photo-chunk') {
    return typeof message.transferId === 'string'
      && Number.isInteger(message.chunkIndex) && Number(message.chunkIndex) >= 0 && Number(message.chunkIndex) < 256
      && typeof message.content === 'string' && message.content.length <= photoChunkSize
  }
  return message.type === 'retake'
}

const getRoomFromLocation = () => {
  const room = new URLSearchParams(window.location.search).get('room')?.trim()
  return room && /^[a-zA-Z0-9_-]{1,32}$/.test(room) ? room : ''
}

const poses = [
  'Look at each other.',
  'Give your biggest smile.',
  'Make a heart with your hands.',
  'Show your funniest expression.',
  'Blow a kiss.',
  'Make a silly face.',
  'Look into the camera.',
  'One last smile, together.',
]

const effectPacks: EffectPack[] = [
  { id: 'natural', name: 'Natural', description: 'True to life', filter: 'none' },
  { id: 'golden', name: 'Golden hour', description: 'Warm + radiant', filter: 'sepia(.24) saturate(1.35) contrast(.96) brightness(1.04)' },
  { id: 'soft', name: 'Soft glow', description: 'Dreamy + gentle', filter: 'brightness(1.08) contrast(.88) saturate(1.12)' },
  { id: 'film', name: 'Vintage film', description: 'Faded + nostalgic', filter: 'sepia(.3) contrast(.86) saturate(.82) brightness(1.05)' },
  { id: 'noir', name: 'Classic noir', description: 'B&W + contrast', filter: 'grayscale(1) contrast(1.15) brightness(.98)' },
  { id: 'rose', name: 'Rose glow', description: 'Rosy + playful', filter: 'sepia(.1) hue-rotate(320deg) saturate(1.35) brightness(1.05)' },
]

const demoPhotos = [
  'https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1522673607200-164d1b6ce486?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1518199266791-5375a83190b7?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1494774157365-9e04c6720e47?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1523438097201-512ae7d59c44?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?auto=format&fit=crop&w=700&q=85',
  'https://images.unsplash.com/photo-1485217988980-11786ced9454?auto=format&fit=crop&w=700&q=85',
]

function App() {
  const [initialRoomId] = useState(getRoomFromLocation)
  const [screen, setScreen] = useState<Screen>(initialRoomId ? 'waiting' : 'home')
  const [yourName, setYourName] = useState('')
  const [partnerName, setPartnerName] = useState('')
  const [sessionTitle, setSessionTitle] = useState('')
  const [sessionId, setSessionId] = useState(initialRoomId)
  const [copied, setCopied] = useState(false)
  const [isGuest, setIsGuest] = useState(Boolean(initialRoomId))
  const [peerReady, setPeerReady] = useState(false)
  const [roomError, setRoomError] = useState('')
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [remoteName, setRemoteName] = useState('')
  const [dataConnected, setDataConnected] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [micOn, setMicOn] = useState(true)
  const [activeEffect, setActiveEffect] = useState(effectPacks[0].id)
  const [poseIndex, setPoseIndex] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [photos, setPhotos] = useState<(string | null)[]>(Array(8).fill(null))
  const [friendPhotos, setFriendPhotos] = useState<(string | null)[]>(Array(8).fill(null))
  const [cameraError, setCameraError] = useState('')
  const [joined, setJoined] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const peerRef = useRef<Peer | null>(null)
  const pendingCallRef = useRef<MediaConnection | null>(null)
  const activeCallRef = useRef<MediaConnection | null>(null)
  const dataConnectionRef = useRef<DataConnection | null>(null)
  const photosRef = useRef<(string | null)[]>(Array(8).fill(null))
  const friendPhotosRef = useRef<(string | null)[]>(Array(8).fill(null))
  const photoTransfersRef = useRef(new Map<string, PhotoTransfer>())
  const captureTimerRef = useRef<number | null>(null)
  const selectedEffect = effectPacks.find(effect => effect.id === activeEffect) ?? effectPacks[0]
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${sessionId}`
  const bothConnected = joined && dataConnected
  const allPhotosReady = photos.every(Boolean) && friendPhotos.every(Boolean)

  useEffect(() => {
    return () => {
      if (captureTimerRef.current !== null) window.clearInterval(captureTimerRef.current)
      activeCallRef.current?.close()
      pendingCallRef.current?.close()
      dataConnectionRef.current?.close()
      peerRef.current?.destroy()
      streamRef.current?.getTracks().forEach(track => track.stop())
    }
  }, [])

  useEffect(() => {
    if (screen === 'booth' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
    }
  }, [screen])

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream
    }
  }, [remoteStream, screen])

  useEffect(() => {
    if (!cameraOn) {
      streamRef.current?.getVideoTracks().forEach(track => { track.enabled = false })
    } else {
      streamRef.current?.getVideoTracks().forEach(track => { track.enabled = true })
    }
  }, [cameraOn])

  useEffect(() => {
    if (!micOn) {
      streamRef.current?.getAudioTracks().forEach(track => { track.enabled = false })
    } else {
      streamRef.current?.getAudioTracks().forEach(track => { track.enabled = true })
    }
  }, [micOn])

  const sendPhoto = (index: number, photo: string) => {
    const connection = dataConnectionRef.current
    if (!connection?.open) return

    const transferId = crypto.randomUUID()
    const chunks = Array.from({ length: Math.ceil(photo.length / photoChunkSize) }, (_, chunkIndex) => (
      photo.slice(chunkIndex * photoChunkSize, (chunkIndex + 1) * photoChunkSize)
    ))
    try {
      connection.send({
        type: 'photo-start',
        transferId,
        poseIndex: index,
        chunkCount: chunks.length,
        senderName: yourName.trim() || 'FRIEND',
      } satisfies RoomMessage)
      chunks.forEach((content, chunkIndex) => {
        connection.send({ type: 'photo-chunk', transferId, chunkIndex, content } satisfies RoomMessage)
      })
    } catch (error) {
      setRoomError(error instanceof Error ? `Could not share the photo: ${error.message}` : 'Could not share the photo.')
    }
  }

  const saveLocalPhoto = (index: number, photo: string) => {
    const nextPhotos = [...photosRef.current]
    nextPhotos[index] = photo
    photosRef.current = nextPhotos
    setPhotos(nextPhotos)
    sendPhoto(index, photo)
  }

  const resetStrip = (notifyFriend: boolean) => {
    if (captureTimerRef.current !== null) window.clearInterval(captureTimerRef.current)
    captureTimerRef.current = null
    photoTransfersRef.current.clear()
    const emptyPhotos = Array<string | null>(8).fill(null)
    photosRef.current = emptyPhotos
    friendPhotosRef.current = emptyPhotos
    setPhotos(emptyPhotos)
    setFriendPhotos(emptyPhotos)
    setPoseIndex(0)
    setCountdown(null)
    if (notifyFriend && dataConnectionRef.current?.open) {
      try {
        dataConnectionRef.current.send({ type: 'retake' } satisfies RoomMessage)
      } catch (error) {
        setRoomError(error instanceof Error ? `Could not sync the retake: ${error.message}` : 'Could not sync the retake.')
      }
    }
  }

  const capturePoseAt = (index: number, notifyFriend: boolean) => {
    if (index < 0 || index >= 8 || photosRef.current[index] || captureTimerRef.current !== null) return
    const connection = dataConnectionRef.current
    if (notifyFriend) {
      if (!connection?.open) {
        setRoomError('Wait for your friend to connect before taking a shared photo.')
        return
      }
      try {
        connection.send({ type: 'capture', poseIndex: index } satisfies RoomMessage)
      } catch (error) {
        setRoomError(error instanceof Error ? `Could not sync the capture: ${error.message}` : 'Could not sync the capture.')
        return
      }
    }

    let value = 3
    setCountdown(value)
    const timer = window.setInterval(() => {
      value -= 1
      if (value > 0) {
        setCountdown(value)
        return
      }
      window.clearInterval(timer)
      captureTimerRef.current = null
      setCountdown(null)

      const canvas = document.createElement('canvas')
      canvas.width = 900
      canvas.height = 1125
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        setRoomError('This browser could not capture the photo.')
        return
      }
      ctx.fillStyle = '#eae6dc'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const video = videoRef.current
      if (video?.videoWidth) {
        ctx.save()
        ctx.translate(canvas.width, 0)
        ctx.scale(-1, 1)
        ctx.filter = selectedEffect.filter
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        ctx.restore()
        saveLocalPhoto(index, canvas.toDataURL('image/jpeg', 0.84))
        setPoseIndex(current => Math.max(current, index + 1))
      } else {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => {
          ctx.save()
          ctx.filter = selectedEffect.filter
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          ctx.restore()
          saveLocalPhoto(index, canvas.toDataURL('image/jpeg', 0.84))
          setPoseIndex(current => Math.max(current, index + 1))
        }
        img.onerror = () => setCameraError('Could not load a photo for this pose. Please retry.')
        img.src = demoPhotos[index]
      }
    }, 850)
    captureTimerRef.current = timer
  }

  const receiveRoomMessage = (message: RoomMessage) => {
    if (message.type === 'hello') {
      setRemoteName(message.name)
    } else if (message.type === 'capture') {
      capturePoseAt(message.poseIndex, false)
    } else if (message.type === 'retake') {
      resetStrip(false)
      setScreen('booth')
    } else if (message.type === 'photo-start') {
      photoTransfersRef.current.set(message.transferId, {
        poseIndex: message.poseIndex,
        senderName: message.senderName,
        chunks: Array<string | undefined>(message.chunkCount).fill(undefined),
      })
    } else {
      const transfer = photoTransfersRef.current.get(message.transferId)
      if (!transfer || message.chunkIndex >= transfer.chunks.length) return
      transfer.chunks[message.chunkIndex] = message.content
      if (transfer.chunks.every(chunk => typeof chunk === 'string')) {
        const nextPhotos = [...friendPhotosRef.current]
        nextPhotos[transfer.poseIndex] = transfer.chunks.join('')
        friendPhotosRef.current = nextPhotos
        setFriendPhotos(nextPhotos)
        setRemoteName(transfer.senderName)
        photoTransfersRef.current.delete(message.transferId)
      }
    }
  }

  const registerDataConnection = (connection: DataConnection) => {
    dataConnectionRef.current = connection
    connection.on('open', () => {
      setDataConnected(true)
      try {
        connection.send({ type: 'hello', name: yourName.trim() || 'FRIEND' } satisfies RoomMessage)
      } catch (error) {
        setRoomError(error instanceof Error ? `Could not announce this room: ${error.message}` : 'Could not announce this room.')
      }
      photosRef.current.forEach((photo, index) => {
        if (photo) sendPhoto(index, photo)
      })
    })
    connection.on('data', data => {
      if (!isRoomMessage(data)) {
        setRoomError('The room received an invalid message. Reopen the invite link to reconnect.')
        return
      }
      receiveRoomMessage(data)
    })
    connection.on('close', () => {
      if (dataConnectionRef.current === connection) dataConnectionRef.current = null
      setDataConnected(false)
    })
    connection.on('error', error => setRoomError(`The photo connection failed: ${error.message}`))
  }

  const startCamera = async (): Promise<MediaStream | null> => {
    setCameraError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: true,
      })
      streamRef.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
      return stream
    } catch {
      setCameraError('Camera access was denied. Please allow camera and microphone access in browser settings.')
      return null
    }
  }

  const openCreate = () => setScreen('create')

  const createSession = (event: React.FormEvent) => {
    event.preventDefault()
    if (!yourName.trim()) return
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('')
    setSessionId(id)
    setIsGuest(false)
    setPeerReady(false)
    setRoomError('')
    setJoined(false)
    setDataConnected(false)
    setRemoteName(partnerName.trim() || 'FRIEND')
    try {
      const peer = new Peer(`together-${id}`)
      peerRef.current = peer
      peer.on('open', () => setPeerReady(true))
      peer.on('connection', registerDataConnection)
      peer.on('call', call => {
        pendingCallRef.current = call
        call.on('stream', stream => {
          setRemoteStream(stream)
          setJoined(true)
        })
        call.on('close', () => {
          setRemoteStream(null)
          setJoined(false)
        })
        call.on('error', error => setRoomError(`The camera connection failed: ${error.message}`))
        if (streamRef.current) {
          call.answer(streamRef.current)
          pendingCallRef.current = null
        }
      })
      peer.on('error', error => setRoomError(`Could not connect to the room: ${error.message}`))
    } catch {
      setRoomError('Could not start the room connection. Please try again.')
    }
    setScreen('waiting')
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setRoomError('Your browser blocked copying. Select and copy the invite link above instead.')
    }
  }

  const enterBooth = async () => {
    setRoomError('')
    setScreen('booth')
    const stream = await startCamera()
    if (isGuest) {
      if (!stream) {
        setRoomError('Allow camera and microphone access, then try joining again.')
        return
      }
      try {
        const peer = new Peer()
        peerRef.current = peer
        peer.on('open', () => {
          const connection = peer.connect(`together-${sessionId}`, { reliable: true })
          registerDataConnection(connection)
          const call = peer.call(`together-${sessionId}`, stream)
          if (!call) {
            setRoomError('Could not reach this room. Ask your person to reopen the booth and try again.')
            return
          }
          activeCallRef.current = call
          call.on('stream', remote => {
            setRemoteStream(remote)
            setJoined(true)
          })
          call.on('close', () => {
            setRemoteStream(null)
            setJoined(false)
          })
          call.on('error', error => setRoomError(`The camera connection failed: ${error.message}`))
        })
        peer.on('error', error => setRoomError(`Could not join the room: ${error.message}`))
      } catch {
        setRoomError('Could not start the camera connection. Please try again.')
      }
    } else if (stream && pendingCallRef.current) {
      pendingCallRef.current.answer(stream)
      pendingCallRef.current = null
    }
  }

  const capturePose = () => {
    if (!bothConnected) {
      setRoomError('Wait until both cameras and the photo connection are ready.')
      return
    }
    capturePoseAt(poseIndex, true)
  }

  const goToResult = () => {
    if (!allPhotosReady) {
      setRoomError('Wait until all eight photos from both sides have synced.')
      return
    }
    setScreen('result')
  }

  const leaveSession = () => {
    if (captureTimerRef.current !== null) window.clearInterval(captureTimerRef.current)
    captureTimerRef.current = null
    activeCallRef.current?.close()
    activeCallRef.current = null
    pendingCallRef.current?.close()
    pendingCallRef.current = null
    dataConnectionRef.current?.close()
    dataConnectionRef.current = null
    peerRef.current?.destroy()
    peerRef.current = null
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    photoTransfersRef.current.clear()
    setRemoteStream(null)
    setRemoteName('')
    setJoined(false)
    setPeerReady(false)
    setDataConnected(false)
    setRoomError('')
    setCameraError('')
    setIsGuest(false)
    setSessionId('')
    resetStrip(false)
    setPoseIndex(0)
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
    setScreen('home')
  }

  const downloadStrip = (format: 'jpeg' | 'png' | 'pdf') => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    const columnWidth = 540
    const photoWidth = 432
    const photoHeight = 540
    const firstRowY = 190
    const rowGap = 26
    canvas.height = firstRowY + 8 * (photoHeight + rowGap) + 70
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setRoomError('This browser could not prepare the photo strip.')
      return
    }
    ctx.fillStyle = '#f8f5ed'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#171717'
    ctx.font = '700 38px Georgia'
    ctx.textAlign = 'center'
    ctx.fillText(sessionTitle || 'OUR LITTLE MEMORY', 600, 62)
    ctx.font = '18px Arial'
    ctx.fillText(`${new Date().toLocaleDateString()}  ·  8 shared poses`, 600, 98)
    ctx.font = '700 16px Arial'
    ctx.fillText(yourName || 'YOU', 40 + columnWidth / 2, 150, columnWidth)
    ctx.fillText(remoteName || partnerName || 'FRIEND', 620 + columnWidth / 2, 150, columnWidth)

    let pending = 16
    const finished = () => {
      pending -= 1
      if (pending > 0) return
      if (format === 'pdf') {
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [600, canvas.height / 2] })
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 600, canvas.height / 2)
        pdf.save(`together-${sessionId || 'memory'}.pdf`)
      } else {
        const a = document.createElement('a')
        a.download = `together-${sessionId || 'memory'}.${format}`
        a.href = canvas.toDataURL(format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.95)
        a.click()
      }
    }
    const drawPlaceholder = (x: number, y: number) => {
      ctx.fillStyle = '#eae6dc'
      ctx.fillRect(x, y, photoWidth, photoHeight)
      ctx.fillStyle = '#77736c'
      ctx.font = '12px Arial'
      ctx.fillText('PHOTO UNAVAILABLE', x + photoWidth / 2, y + photoHeight / 2)
      finished()
    }
    const drawPhoto = (photo: string | null, x: number, y: number) => {
      if (!photo) {
        drawPlaceholder(x, y)
        return
      }
      const img = new Image()
      img.onload = () => {
        ctx.drawImage(img, x, y, photoWidth, photoHeight)
        finished()
      }
      img.onerror = () => drawPlaceholder(x, y)
      img.src = photo
    }

    for (let index = 0; index < 8; index += 1) {
      const y = firstRowY + index * (photoHeight + rowGap)
      drawPhoto(photos[index], 94, y)
      drawPhoto(friendPhotos[index], 674, y)
    }
  }

  const heroPhotos = demoPhotos.slice(0, 8)

  return (
    <div className="app">
      <nav className="navbar">
        <button className="brand" onClick={() => setScreen('home')}>TOGETHER.</button>
        <div className="nav-links">
          <a href="#how">How it works</a>
          <a href="#story">Our story</a>
          <button className="nav-cta" onClick={openCreate}>Start photobooth</button>
        </div>
      </nav>

      <AnimatePresence mode="wait">
        {screen === 'home' && (
          <motion.main key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <section className="hero-section">
              <div className="hero-copy">
                <p className="eyebrow">A PRIVATE PHOTObOOTH FOR TWO</p>
                <h1>8 POSES.<br />1 SONG.<br /><em>TOGETHER.</em></h1>
                <p className="hero-description">Distance means nothing when you can still make memories together.</p>
                <p className="hero-detail">A little photobooth for two people, two places, and one shared moment.</p>
                <div className="hero-actions">
                  <button className="primary" onClick={openCreate}>Start your photobooth <span>↗</span></button>
                  <a className="text-link" href="#how">How it works</a>
                </div>
              </div>
              <div className="hero-visual">
                <div className="spark spark-one">✦</div>
                <div className="spark spark-two">✦</div>
                <div className="photo-strip">
                  {heroPhotos.map((photo, index) => (
                    <motion.div key={photo} className="strip-photo" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06 }}>
                      <img src={photo} alt={`Couple memory ${index + 1}`} />
                      <span>{String(index + 1).padStart(2, '0')}</span>
                    </motion.div>
                  ))}
                </div>
                <div className="strip-caption">MEMORIES FROM DIFFERENT PLACES <span>•</span> {new Date().getFullYear()}</div>
              </div>
            </section>

            <section className="how-section" id="how">
              <div className="section-heading">
                <p>THE EXPERIENCE</p>
                <h2>One connection.<br /><em>Eight moments.</em></h2>
              </div>
              <div className="steps">
                {[
                  ['01', 'Invite your person', 'Create a private room and send your special person an invitation link.'],
                  ['02', 'Get in frame', 'Connect your cameras and get ready for eight synchronized poses.'],
                  ['03', 'Keep the memory', 'Capture your moments, choose your song, and download your photo strip.'],
                ].map(([number, title, copy]) => (
                  <article key={number}>
                    <span className="step-number">{number}</span>
                    <div className="step-icon">{number === '01' ? <Link2 /> : number === '02' ? <Camera /> : <Heart />}</div>
                    <h3>{title}</h3>
                    <p>{copy}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="story-section" id="story">
              <p>NO DISTANCE. NO HURRY.</p>
              <h2>Just the two of you,<br />making something to keep.</h2>
              <button className="primary" onClick={openCreate}>Make a memory <span>↗</span></button>
            </section>
          </motion.main>
        )}

        {screen === 'create' && (
          <motion.section className="modal-screen" key="create" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button className="close-button" onClick={() => setScreen('home')} aria-label="Close"><X /></button>
            <form className="create-card" onSubmit={createSession}>
              <p className="eyebrow">NEW PRIVATE ROOM</p>
              <h2>Create your<br /><em>photobooth.</em></h2>
              <label>Your name
                <input value={yourName} onChange={event => setYourName(event.target.value)} placeholder="What should we call you?" required />
              </label>
              <label>Your partner's name <span>(optional)</span>
                <input value={partnerName} onChange={event => setPartnerName(event.target.value)} placeholder="Your favorite person" />
              </label>
              <label>Session title <span>(optional)</span>
                <input value={sessionTitle} onChange={event => setSessionTitle(event.target.value)} placeholder="Saturday together" />
              </label>
              <button className="primary full" type="submit">Create private room <span>↗</span></button>
            </form>
          </motion.section>
        )}

        {screen === 'waiting' && (
          <motion.section className="waiting-screen" key="waiting" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button className="close-button" onClick={leaveSession} aria-label="Close"><X /></button>
            <div className="waiting-card">
              <div className="heart-loader"><Heart fill="currentColor" /></div>
              <p className="eyebrow">{isGuest ? 'YOUR INVITATION' : joined ? 'YOU’RE BOTH HERE' : 'YOUR ROOM IS READY'}</p>
              <h2>{isGuest ? 'Your person saved you a spot.' : joined ? 'Let’s make some memories.' : 'Waiting for your person...'}</h2>
              {isGuest && (
                <label className="guest-name">Your name
                  <input value={yourName} onChange={event => setYourName(event.target.value)} placeholder="What should we call you?" />
                </label>
              )}
              <div className="invite-row">
                <div>
                  <small>{isGuest ? 'ROOM CODE' : 'INVITE LINK'}</small>
                  {isGuest
                    ? <strong>{sessionId}</strong>
                    : <input aria-label="Invite link" readOnly value={inviteUrl} onFocus={event => event.currentTarget.select()} />}
                </div>
                {!isGuest && <button onClick={copyLink} disabled={!peerReady}><Copy /> {copied ? 'Copied' : peerReady ? 'Copy link' : 'Connecting...'}</button>}
              </div>
              {!isGuest && <p className="invite-note">Anyone with this link can join. Share it only with someone you trust.</p>}
              {roomError && <p className="room-error" role="alert">{roomError}</p>}
              <button className="primary full" onClick={enterBooth}>
                {isGuest ? 'Join the booth' : joined ? 'Enter the booth' : 'Preview the booth'} <span>↗</span>
              </button>
              <button className="cancel" onClick={leaveSession}>{isGuest ? 'Back to home' : 'Cancel session'}</button>
            </div>
          </motion.section>
        )}

        {screen === 'booth' && (
          <motion.section className="booth-screen" key="booth" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <header className="booth-header">
              <button className="brand" onClick={leaveSession}>TOGETHER.</button>
              <div className="room-status"><span /> {sessionId || 'PRIVATE ROOM'} <small>{bothConnected ? 'CONNECTED' : isGuest || peerReady ? 'WAITING' : 'CONNECTING'}</small></div>
              <button className="leave" onClick={leaveSession}>Leave</button>
            </header>
            <div className="booth-layout">
              <aside className="camera-panel">
                <div className="camera-frame">
                  <video ref={videoRef} autoPlay muted playsInline style={{ filter: selectedEffect.filter }} />
                  <video ref={remoteVideoRef} className={`remote-preview ${remoteStream ? 'connected' : ''}`} autoPlay playsInline />
                  {!cameraOn && <div className="camera-off">CAMERA OFF</div>}
                  {cameraError && <div className="camera-error">{cameraError}</div>}
                </div>
                <div className="camera-controls">
                  <button className={!cameraOn ? 'active-off' : ''} onClick={() => setCameraOn(value => !value)}>{cameraOn ? <Video /> : <VideoOff />}<span>{cameraOn ? 'Camera' : 'Camera off'}</span></button>
                  <button className={!micOn ? 'active-off' : ''} onClick={() => setMicOn(value => !value)}>{micOn ? <Mic /> : <MicOff />}<span>{micOn ? 'Mic' : 'Mic off'}</span></button>
                </div>
                <div className="effect-picker" aria-label="Capture effect packs">
                  <p>CHOOSE YOUR LOOK</p>
                  <div className="effect-list">
                    {effectPacks.map(effect => (
                      <button
                        key={effect.id}
                        className={`effect-option ${activeEffect === effect.id ? 'selected' : ''}`}
                        aria-pressed={activeEffect === effect.id}
                        onClick={() => setActiveEffect(effect.id)}
                      >
                        <span className="effect-swatch" style={{ filter: effect.filter }} />
                        <strong>{effect.name}</strong>
                        <small>{effect.description}</small>
                      </button>
                    ))}
                  </div>
                </div>
                {roomError && <p className="room-error" role="alert">{roomError}</p>}
              </aside>
              <main className="pose-panel">
                <div className="pose-heading">
                  <p>8 SHARED POSES</p>
                  <span>{String(Math.min(poseIndex + 1, 8)).padStart(2, '0')} / 08 · {friendPhotos.filter(Boolean).length} FRIEND PHOTOS</span>
                </div>
                <div className="pose-grid">
                  {photos.map((photo, index) => {
                    const friendPhoto = friendPhotos[index]
                    return (
                      <button
                        className={`pose-cell ${index === poseIndex ? 'current' : ''}`}
                        key={index}
                        onClick={capturePose}
                        disabled={!bothConnected || countdown !== null || index !== poseIndex}
                        aria-label={`Capture shared pose ${index + 1}`}
                      >
                        <span className="pose-number">{String(index + 1).padStart(2, '0')}</span>
                        <div className="pose-pair">
                          <div className="pose-person">
                            {photo ? <img src={photo} alt={`${yourName || 'Your'} photo, pose ${index + 1}`} /> : <span>YOU</span>}
                            <small>{yourName || 'YOU'}</small>
                          </div>
                          <div className="pose-person">
                            {friendPhoto ? <img src={friendPhoto} alt={`${remoteName || 'Friend'} photo, pose ${index + 1}`} /> : <span>FRIEND</span>}
                            <small>{remoteName || partnerName || 'FRIEND'}</small>
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
                <div className="pose-footer">
                  <div>
                    <small>{poseIndex < 8 ? `POSE ${String(poseIndex + 1).padStart(2, '0')}` : 'ALL EIGHT MOMENTS'}</small>
                    <strong>{poseIndex < 8 ? poses[poseIndex] : allPhotosReady ? 'Your shared photo strip is ready.' : 'Syncing both photo strips...'}</strong>
                  </div>
                  {poseIndex < 8 ? (
                    <button className={`capture-button ${countdown !== null ? 'counting' : ''}`} onClick={capturePose} disabled={!bothConnected || countdown !== null}>
                      {countdown ?? (bothConnected ? 'Capture both' : 'Connecting')} <Camera />
                    </button>
                  ) : (
                    <button className="capture-button" onClick={goToResult} disabled={!allPhotosReady}>
                      {allPhotosReady ? 'Finish' : 'Syncing'} <Heart />
                    </button>
                  )}
                </div>
              </main>
            </div>
          </motion.section>
        )}

        {screen === 'result' && (
          <motion.section className="result-screen" key="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <header className="booth-header">
              <button className="brand" onClick={leaveSession}>TOGETHER.</button>
              <button className="leave" onClick={leaveSession}>New session</button>
            </header>
            <div className="result-layout">
              <div className="result-copy">
                <p className="eyebrow">THE MOMENT IS YOURS</p>
                <h2>Look what<br /><em>we made.</em></h2>
                <p>Eight shared moments, with both of you side by side.</p>
                <div className="download-actions">
                  <button className="primary" onClick={() => downloadStrip('png')}>Download PNG <span>↓</span></button>
                  <button onClick={() => downloadStrip('jpeg')}>JPEG</button>
                  <button onClick={() => downloadStrip('pdf')}>Printable PDF</button>
                </div>
                <button className="retake" onClick={() => { resetStrip(true); setScreen('booth') }}>Retake the photo strip</button>
              </div>
              <div className="final-strip">
                <div className="final-strip-title">{sessionTitle || 'OUR LITTLE MEMORY'}</div>
                <div className="final-side-labels">
                  <span>{yourName || 'YOU'}</span>
                  <span>{remoteName || partnerName || 'FRIEND'}</span>
                </div>
                <div className="final-grid">
                  {photos.map((photo, index) => (
                    <div className="final-pair" key={index}>
                      <div className="final-photo">
                        {photo ? <img src={photo} alt={`${yourName || 'Your'} photo, pose ${index + 1}`} /> : <span>PHOTO NOT AVAILABLE</span>}
                        <small>{String(index + 1).padStart(2, '0')}</small>
                      </div>
                      <div className="final-photo">
                        {friendPhotos[index] ? <img src={friendPhotos[index]} alt={`${remoteName || 'Friend'} photo, pose ${index + 1}`} /> : <span>PHOTO NOT AVAILABLE</span>}
                        <small>{String(index + 1).padStart(2, '0')}</small>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="final-strip-footer">{yourName || 'YOU'} + {remoteName || partnerName || 'FRIEND'} <span>{new Date().toLocaleDateString()}</span></div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
