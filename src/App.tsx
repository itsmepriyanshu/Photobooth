import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Camera, Copy, Heart, Link2, Mic, MicOff, Video, VideoOff, X } from 'lucide-react'
import { jsPDF } from 'jspdf'
import Peer, { type MediaConnection } from 'peerjs'
import './App.css'

type Screen = 'home' | 'create' | 'waiting' | 'booth' | 'result'
type EffectPack = {
  id: string
  name: string
  description: string
  filter: string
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
  const [cameraOn, setCameraOn] = useState(true)
  const [micOn, setMicOn] = useState(true)
  const [activeEffect, setActiveEffect] = useState(effectPacks[0].id)
  const [poseIndex, setPoseIndex] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [photos, setPhotos] = useState<(string | null)[]>(Array(8).fill(null))
  const [cameraError, setCameraError] = useState('')
  const [joined, setJoined] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const peerRef = useRef<Peer | null>(null)
  const pendingCallRef = useRef<MediaConnection | null>(null)
  const activeCallRef = useRef<MediaConnection | null>(null)
  const selectedEffect = effectPacks.find(effect => effect.id === activeEffect) ?? effectPacks[0]
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${sessionId}`

  useEffect(() => {
    return () => {
      activeCallRef.current?.close()
      pendingCallRef.current?.close()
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
    try {
      const peer = new Peer(`together-${id}`)
      peerRef.current = peer
      peer.on('open', () => setPeerReady(true))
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
    if (countdown !== null || poseIndex >= 8) return
    let value = 3
    setCountdown(value)
    const timer = window.setInterval(() => {
      value -= 1
      if (value > 0) {
        setCountdown(value)
        return
      }
      window.clearInterval(timer)
      setCountdown(null)

      const canvas = document.createElement('canvas')
      canvas.width = 900
      canvas.height = 1125
      const ctx = canvas.getContext('2d')
      if (ctx) {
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
          setPhotos(current => current.map((photo, index) => index === poseIndex ? canvas.toDataURL('image/jpeg', 0.92) : photo))
        } else {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.onload = () => {
            ctx.save()
            ctx.filter = selectedEffect.filter
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
            ctx.restore()
            setPhotos(current => current.map((photo, index) => index === poseIndex ? canvas.toDataURL('image/jpeg', 0.92) : photo))
          }
          img.src = demoPhotos[poseIndex]
        }
      }
      setPoseIndex(current => Math.min(current + 1, 8))
    }, 850)
  }

  const goToResult = () => setScreen('result')

  const leaveSession = () => {
    activeCallRef.current?.close()
    activeCallRef.current = null
    pendingCallRef.current?.close()
    pendingCallRef.current = null
    peerRef.current?.destroy()
    peerRef.current = null
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    setRemoteStream(null)
    setJoined(false)
    setPeerReady(false)
    setRoomError('')
    setCameraError('')
    setIsGuest(false)
    setSessionId('')
    setPhotos(Array(8).fill(null))
    setPoseIndex(0)
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
    setScreen('home')
  }

  const downloadStrip = (format: 'jpeg' | 'png' | 'pdf') => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 1800
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#f8f5ed'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    let pending = 0
    const finished = () => {
      pending -= 1
      if (pending > 0) return
      if (format === 'pdf') {
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [600, 900] })
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 600, 900)
        pdf.save(`together-${sessionId || 'memory'}.pdf`)
      } else {
        const a = document.createElement('a')
        a.download = `together-${sessionId || 'memory'}.${format}`
        a.href = canvas.toDataURL(`image/${format}`, 0.95)
        a.click()
      }
    }
    const rendered = photos.map(photo => photo || demoPhotos[photos.indexOf(photo)])
    ctx.fillStyle = '#171717'
    ctx.font = '700 38px Georgia'
    ctx.textAlign = 'center'
    ctx.fillText(sessionTitle || 'OUR LITTLE MEMORY', 600, 82)
    ctx.font = '18px Arial'
    ctx.fillText(`${yourName || 'YOU'}  +  ${partnerName || 'YOUR PERSON'}  ·  ${new Date().toLocaleDateString()}`, 600, 118)
    for (let i = 0; i < 8; i += 1) {
      pending += 1
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        const col = i % 2
        const row = Math.floor(i / 2)
        ctx.drawImage(img, 72 + col * 578, 150 + row * 385, 528, 350)
        finished()
      }
      img.src = rendered[i]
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
              <div className="room-status"><span /> {sessionId || 'PRIVATE ROOM'} <small>{joined ? 'CONNECTED' : isGuest || peerReady ? 'WAITING' : 'CONNECTING'}</small></div>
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
                <div className="pose-heading"><p>8 POSES TOGETHER</p><span>{String(Math.min(poseIndex + 1, 8)).padStart(2, '0')} / 08</span></div>
                <div className="pose-grid">
                  {photos.map((photo, index) => (
                    <button className={`pose-cell ${index === poseIndex ? 'current' : ''}`} key={index} onClick={() => index === poseIndex && capturePose()}>
                      {photo ? <img src={photo} alt={`Pose ${index + 1}`} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
                    </button>
                  ))}
                </div>
                <div className="pose-footer">
                  <div>
                    <small>{poseIndex < 8 ? `POSE ${String(poseIndex + 1).padStart(2, '0')}` : 'ALL EIGHT MOMENTS'}</small>
                    <strong>{poseIndex < 8 ? poses[poseIndex] : 'Your photo strip is ready.'}</strong>
                  </div>
                  {poseIndex < 8 ? (
                    <button className="capture-button" onClick={capturePose} disabled={countdown !== null}>{countdown ? countdown : 'Capture'} <Camera /></button>
                  ) : (
                    <button className="capture-button" onClick={goToResult}>Finish <Heart /></button>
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
                <p>Eight little memories, saved from two places.</p>
                <div className="download-actions">
                  <button className="primary" onClick={() => downloadStrip('png')}>Download PNG <span>↓</span></button>
                  <button onClick={() => downloadStrip('jpeg')}>JPEG</button>
                  <button onClick={() => downloadStrip('pdf')}>Printable PDF</button>
                </div>
                <button className="retake" onClick={() => { setPoseIndex(0); setPhotos(Array(8).fill(null)); setScreen('booth') }}>Retake the photo strip</button>
              </div>
              <div className="final-strip">
                <div className="final-strip-title">{sessionTitle || 'OUR LITTLE MEMORY'}</div>
                <div className="final-grid">
                  {photos.map((photo, index) => <img key={index} src={photo || demoPhotos[index]} alt={`Final pose ${index + 1}`} />)}
                </div>
                <div className="final-strip-footer">{yourName || 'YOU'} + {partnerName || 'YOUR PERSON'} <span>{new Date().toLocaleDateString()}</span></div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
