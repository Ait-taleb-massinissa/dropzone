import React, { useState, useEffect } from 'react';

const COMPARE_FEATURES: { name: string; free: boolean; pro: boolean }[] = [
  { name: 'Text drops', free: true, pro: true },
  { name: 'Overlay for OBS', free: true, pro: true },
  { name: 'Discord bot integration', free: true, pro: true },
  { name: 'Images & GIFs', free: false, pro: true },
  { name: 'MP4/WebM video drops', free: false, pro: true },
  { name: 'Audio playback + visualizer', free: false, pro: true },
  { name: 'Text-to-speech (multilingual)', free: false, pro: true },
  { name: 'Social URL resolver', free: false, pro: true },
  { name: 'Drop sounds & effects', free: false, pro: true },
  { name: 'Visual customization', free: false, pro: true },
  { name: 'Cooldown controls', free: false, pro: true },
  { name: 'Global keyboard shortcuts', free: false, pro: true },
  { name: 'DropZone watermark', free: true, pro: false },
  { name: 'Unlimited queue', free: false, pro: true },
];

const FAQ = [
  { q: 'What is DropZone exactly?', a: 'A Windows app that connects to your Discord server. When someone posts in your drop channel, DropZone displays it as a live transparent overlay on your stream. Supports images, GIFs, videos, audio, and text in real time.' },
  { q: 'Is it a subscription?', a: 'No. The Free edition is free forever. Pro is a one-time payment of $19 for lifetime access. No recurring fees.' },
  { q: 'Does it work with OBS?', a: 'Yes. Add the overlay URL as a Browser Source, enable transparency, set it to 1920×1080, and keep it above your game or screen capture.' },
  { q: 'Can my viewers post drops too?', a: 'Yes. Anyone in your Discord server who can send messages in the configured channel can post images, GIFs, links, audio, or text. You control who has access.' },
  { q: 'Does it work with TikTok / Instagram / YouTube?', a: 'Pro resolves social media links to playable video. Drop a TikTok, Instagram Reel, or YouTube link in your channel and it plays directly on stream.' },
  { q: 'Do I need to host a server?', a: 'No. Everything runs locally on your Windows machine. The bot connects to Discord, the app handles the overlay, and you add it to OBS. That is it.' },
];

function HeroOverlay() {
  return (
    <svg viewBox="0 0 560 400" fill="none" style={{ width: '100%', maxWidth: 580, height: 'auto' }}>
      <rect width="560" height="400" rx="16" fill="#080d22" stroke="rgba(0,208,255,0.06)" strokeWidth="1"/>
      <rect x="0" y="0" width="560" height="400" rx="16" fill="url(#heroBg)"/>

      {/* Titlebar */}
      <rect x="0" y="0" width="560" height="36" fill="rgba(2,5,17,0.6)"/>
      <circle cx="20" cy="18" r="4" fill="#ff4da6" opacity="0.6"/>
      <circle cx="34" cy="18" r="4" fill="#7c2cff" opacity="0.6"/>
      <circle cx="48" cy="18" r="4" fill="#00d0ff" opacity="0.6"/>
      <text x="280" y="23" fontFamily="sans-serif" fontSize="10" fill="#46577e" textAnchor="middle" fontWeight="600">DropZone Overlay</text>

      {/* Stream preview area */}
      <rect x="12" y="46" width="400" height="260" rx="8" fill="#1A2332"/>
      <text x="212" y="180" fontFamily="monospace" fontSize="12" fill="#4A5568" textAnchor="middle">stream preview</text>

      {/* Overlay layer - dashed border */}
      <rect x="12" y="46" width="400" height="260" rx="8" fill="rgba(0,208,255,0.03)" stroke="rgba(0,208,255,0.1)" strokeWidth="1" strokeDasharray="4 4"/>

      {/* Animated drops falling into overlay */}
      {[
        { x: 280, y: 180, label: 'GIF', color: '#00d0ff', delay: '0s' },
        { x: 340, y: 210, label: 'VID', color: '#7c2cff', delay: '0.8s' },
        { x: 220, y: 240, label: 'AUD', color: '#1c8cff', delay: '1.6s' },
      ].map((drop, i) => (
        <g key={i}>
          <rect x={drop.x} y={drop.y} width="100" height="46" rx="8" fill="#080d22" stroke="rgba(255,255,255,0.06)" strokeWidth="1" opacity="0.95">
            <animate attributeName="opacity" values="0;0;0.95" dur="2s" begin={drop.delay} fill="freeze"/>
            <animateTransform attributeName="transform" type="translate" values="0 -20;0 0" dur="0.4s" begin={drop.delay} fill="freeze"/>
          </rect>
          <rect x={drop.x + 6} y={drop.y + 6} width="34" height="34" rx="6" fill={drop.color}>
            <animate attributeName="opacity" values="0;0;1" dur="2s" begin={drop.delay} fill="freeze"/>
          </rect>
          <text x={drop.x + 23} y={drop.y + 29} fontFamily="sans-serif" fontSize="16" fill="#020511" textAnchor="middle" fontWeight="bold">
            {drop.label}
            <animate attributeName="opacity" values="0;0;1" dur="2s" begin={drop.delay} fill="freeze"/>
          </text>
          <text x={drop.x + 48} y={drop.y + 22} fontFamily="sans-serif" fontSize="11" fill="#E2E8F0">
            {['fire-combo.png', 'pepeDance.gif', 'song.mp3'][i]}
            <animate attributeName="opacity" values="0;0;1" dur="2s" begin={drop.delay} fill="freeze"/>
          </text>
          <text x={drop.x + 48} y={drop.y + 38} fontFamily="sans-serif" fontSize="9" fill="#8ea4cc">
            {['from #drops · 0s ago', 'from #drops · 1s ago', 'from #drops · 2s ago'][i]}
            <animate attributeName="opacity" values="0;0;1" dur="2s" begin={drop.delay} fill="freeze"/>
          </text>
        </g>
      ))}

      {/* Queue badge */}
      <rect x="290" y="170" width="66" height="20" rx="10" fill="#7c2cff">
        <animate attributeName="opacity" values="0;0;1" dur="2.5s" fill="freeze"/>
      </rect>
      <text x="323" y="184" fontFamily="sans-serif" fontSize="9" fill="white" textAnchor="middle" fontWeight="700">
        +2 in queue
        <animate attributeName="opacity" values="0;0;1" dur="2.5s" fill="freeze"/>
      </text>

      {/* Chat sidebar */}
      <rect x="424" y="46" width="124" height="344" rx="8" fill="#080d22" stroke="rgba(255,255,255,0.04)" strokeWidth="1"/>
      <rect x="432" y="54" width="108" height="20" rx="4" fill="rgba(0,208,255,0.15)"/>
      <text x="486" y="68" fontFamily="sans-serif" fontSize="9" fill="#00d0ff" textAnchor="middle" fontWeight="600"># DROPS</text>
      {['welcome!', 'LMAO', 'pog', 'song.mp3', 'meme.png'].map((msg, i) => (
        <text key={i} x="440" y={92 + i * 28} fontFamily="sans-serif" fontSize="9" fill="#8ea4cc">{msg}</text>
      ))}

      {/* Bottom bar */}
      <rect x="12" y="316" width="400" height="74" rx="8" fill="#080d22" stroke="rgba(255,255,255,0.04)" strokeWidth="1"/>

      {/* Audio visualizer */}
      {[16,24,32,38,32,24,16,24,32,38,32,24,16,24,32,38,32,24,16,24,32,38,32,24,16].map((h, i) => (
        <rect key={i} x={28 + i * 15} y={366 - h} width="6" height={h} rx="3" fill={i % 3 === 0 ? '#00d0ff' : i % 3 === 1 ? '#1c8cff' : '#7c2cff'} opacity="0.8">
          <animate attributeName="height" values={`${h};${h+12};${h};${h-10};${h}`} dur={`${0.6 + Math.random() * 0.6}s`} repeatCount="indefinite"/>
        </rect>
      ))}

      <text x="28" y="334" fontFamily="sans-serif" fontSize="9" fill="#8ea4cc" fontWeight="600">NOW PLAYING</text>
      <text x="28" y="348" fontFamily="sans-serif" fontSize="12" fill="#E2E8F0" fontWeight="700">epic-drop.mp3</text>
      <text x="28" y="360" fontFamily="sans-serif" fontSize="9" fill="#8ea4cc">by viewer · #sound-drops</text>

      <rect x="320" y="316" width="72" height="24" rx="6" fill="rgba(0,208,255,0.1)"/>
      <circle cx="336" cy="328" r="4" fill="#22C55E"/>
      <text x="346" y="332" fontFamily="sans-serif" fontSize="9" fill="#00d0ff" fontWeight="700">60 fps</text>

      <defs>
        <radialGradient id="heroBg" cx="50%" cy="30%" r="60%">
          <stop offset="0%" stopColor="#00d0ff" stopOpacity="0.06"/>
          <stop offset="100%" stopColor="#7c2cff" stopOpacity="0.03"/>
        </radialGradient>
      </defs>
    </svg>
  );
}

function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="7" fill="rgba(0,208,255,0.12)" stroke="#00d0ff" strokeWidth="1"/>
      <path d="M5 8.5l2 2 4-4" stroke="#00d0ff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function Cross() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="7" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.06)" strokeWidth="1"/>
      <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" strokeLinecap="round"/>
    </svg>
  );
}

export default function App() {
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [purchaseState, setPurchaseState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [purchaseError, setPurchaseError] = useState('');
  const [licenseCode, setLicenseCode] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/config').then(r => r.json()).then(d => {
      if (d.checkoutUrl) setCheckoutUrl(d.checkoutUrl);
    }).catch(() => {});
  }, []);

  const handleBuyPro = async () => {
    if (checkoutUrl) {
      window.open(checkoutUrl, '_blank', 'noopener');
      return;
    }
    setPurchaseState('loading');
    setPurchaseError('');
    setLicenseCode('');
    try {
      const res = await fetch('/api/purchase', { method: 'POST' });
      const data = await res.json();
      if (data.ok && data.code) {
        setLicenseCode(data.code);
        setPurchaseState('done');
      } else {
        throw new Error(data.error || 'Failed to generate license key');
      }
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : 'Purchase failed.');
      setPurchaseState('error');
    }
  };

  return (
    <div style={s.page}>
      <style>{`
@keyframes spin { to { transform: rotate(360deg); } }
html { scroll-behavior: smooth; }
@media (max-width: 700px) { .dz-logo-text { display: none; } .dz-nav-links { display: none; } }
@media (max-width: 600px) { .dz-compare { font-size: 12px; } .dz-compare { grid-template-columns: 1.2fr 1fr 1fr; } }
`}</style>

      <div style={s.bgGlow} />

      {/* Nav */}
      <header style={s.header}>
        <nav style={s.nav}>
          <div style={s.navLeft}>
            <img src="/DropZone_logo.png" alt="DropZone" style={s.logo} />
            <span className="dz-logo-text" style={s.logoText}>DropZone</span>
          </div>
          <div className="dz-nav-links" style={s.navCenter}>
            <a href="#use-cases" style={s.navLink}>Use Cases</a>
            <a href="#features" style={s.navLink}>Features</a>
            <a href="#pricing" style={s.navLink}>Pricing</a>
            <a href="#faq" style={s.navLink}>FAQ</a>
          </div>
          <a href="https://discord.gg/Pv5e5ESR3a" style={s.navBtn} target="_blank" rel="noopener noreferrer">
            <svg width="18" height="18" viewBox="0 0 127.14 96.36" fill="currentColor" style={{ verticalAlign: 'middle', marginRight: 6 }}>
              <path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,56.6,122.92,32.65,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/>
            </svg>
            Discord
          </a>
        </nav>
      </header>

      {/* Hero */}
      <section style={s.hero}>
        <div style={s.heroBg}>
          <img src="/app.png" alt="" style={s.heroBgImg} />
        </div>
        <div style={s.heroOverlay} />
        <div className="dz-hero" style={s.heroGrid}>
          <div style={s.heroText}>
            <h1 style={s.heroTitle}>
              Turn Discord drops into{' '}
              <span style={s.heroGradient}>live stream memes</span>
            </h1>
            <p style={s.heroSub}>
              DropZone listens to your Discord channel and displays images, GIFs, videos, audio,
              and text as a transparent overlay on your stream. No cloud. No latency.
            </p>
            <div style={s.heroActions}>
              <a href="#pricing" style={s.btnPrimary}>
                Download
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style={{ marginLeft: 8 }}>
                  <path d="M8 1a.75.75 0 0 1 .75.75v10.19l3.22-3.22a.75.75 0 1 1 1.06 1.06l-4.5 4.5a.75.75 0 0 1-1.06 0l-4.5-4.5a.75.75 0 1 1 1.06-1.06l3.22 3.22V1.75A.75.75 0 0 1 8 1z"/>
                </svg>
              </a>
            </div>
            <p style={s.heroMeta}>Windows · Desktop App · OBS Ready</p>
          </div>
        </div>
      </section>

      {/* Use Cases */}
      <section id="use-cases" style={s.section}>
        <h2 style={s.sectionTitle}>Use Cases</h2>
        <p style={s.sectionSub}>Whether you are live on Twitch, recording content, or hanging with friends.</p>
        <div style={s.casesGrid}>
          {[
            {
              icon: '',
              title: 'For Streamers',
              items: [
                'OBS-ready Browser Source with transparency',
                'Viewer drops appear live on stream in real time',
                'Audio, video, and TTS play through the overlay',
                'Cooldown controls prevent spam',
                'Keyboard shortcuts to skip or replay'
              ]
            },
            {
              icon: '',
              title: 'For Communities',
              items: [
                'Anyone in your Discord can participate',
                'Play TikTok, Instagram, YouTube links',
                'Text, images, GIFs, and audio are supported',
                'Drop sounds & effects for reactions',
                'Zero setup for viewers, just post in chat'
              ]
            }
          ].map((c) => (
            <div key={c.title} style={s.caseCard}>
              <h3 style={s.caseTitle}>{c.title}</h3>
              <ul style={s.caseList}>
                {c.items.map((item) => (
                  <li key={item} style={s.caseItem}>
                    <span style={s.caseDot} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" style={{ ...s.section, ...s.altSection }}>
        <h2 style={s.sectionTitle}>Everything You Need</h2>
        <p style={s.sectionSub}>A single desktop app that turns Discord drops into stream magic.</p>
        <div style={s.featureGrid}>
          {[
            { icon: '', title: 'Live Overlay', desc: 'Transparent, always-on-top window that displays Discord drops in real time over your stream.' },
            { icon: '', title: 'Images & GIFs', desc: 'Display images, GIFs, and videos from your Discord channel with smooth pop-in animations.' },
            { icon: '', title: 'Audio Playback', desc: 'MP3 and audio attachments play with a live visualizer. Perfect for music drops and sound effects.' },
            { icon: '', title: 'Text-to-Speech', desc: 'Auto-detect language and read message text aloud using high-quality neural voices.' },
            { icon: '', title: 'Social Links', desc: 'Resolve YouTube, TikTok, Instagram, and Vimeo links to playable media.' },
            { icon: '', title: 'Zero Latency', desc: 'WebSocket bridge delivers drops in under 50ms. No third-party servers needed.' },
            { icon: '', title: 'OBS Ready', desc: 'Add as a Browser Source or Window Capture. Works with any streaming setup.' },
            { icon: '', title: 'Local & Private', desc: 'Everything runs on your machine. No cloud, no monthly fees. Your drops stay yours.' }
          ].map((f) => (
            <div key={f.title} style={s.featureCard}>
              <h3 style={s.featureTitle}>{f.title}</h3>
              <p style={s.featureDesc}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Setup Guide */}
      <section style={{ ...s.section, ...s.altSection }}>
        <h2 style={s.sectionTitle}>Setup in 4 Steps</h2>
        <p style={s.sectionSub}>Get live in under 2 minutes.</p>
        <div style={s.stepsGrid}>
          {[
            { step: '01', title: 'Invite DropZone Bot', desc: 'Click Invite Bot, choose your server, approve the permissions.' },
            { step: '02', title: 'Enable Developer Mode', desc: 'Discord only shows Copy ID after Developer Mode is enabled.' },
            { step: '03', title: 'Paste Your Channel ID', desc: 'Right-click your drop channel, copy its ID, and paste it into DropZone.' },
            { step: '04', title: 'Add DropZone To OBS', desc: 'Add a Browser Source, paste the overlay URL, enable transparency.' }
          ].map((item) => (
            <div key={item.step} style={s.stepCard}>
              <div style={s.stepNum}>{item.step}</div>
              <h3 style={s.stepTitle}>{item.title}</h3>
              <p style={s.stepDesc}>{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" style={{ ...s.section, ...s.altSection }}>
        <h2 style={s.sectionTitle}>Simple Pricing</h2>
        <p style={s.sectionSub}>One license. Lifetime access. No subscriptions.</p>

        <div style={s.compareWrap}>
          <div className="dz-compare" style={s.compareGrid}>
            <div style={s.compareCol}></div>
            <div style={s.compareCol}>
              <div style={s.comparePlanName}>Free</div>
              <div style={s.comparePlanPrice}>
                <span style={s.comparePriceVal}>$0</span>
                <span style={s.comparePricePer}> / forever</span>
              </div>
            </div>
            <div style={{ ...s.compareCol, ...s.compareColPro }}>
              <div style={s.badge}>Most Popular</div>
              <div style={s.comparePlanName}>Pro</div>
              <div style={s.comparePlanPrice}>
                <span style={s.comparePriceVal}>$19</span>
                <span style={s.comparePricePer}> / one-time · lifetime</span>
              </div>
            </div>
            {COMPARE_FEATURES.map((f) => (
              <React.Fragment key={f.name}>
                <div style={s.compareLabel}>{f.name}</div>
                <div style={s.compareCell}>{f.free ? <Tick /> : <Cross />}</div>
                <div style={{ ...s.compareCell, ...s.compareCellPro }}>{f.pro ? <Tick /> : <Cross />}</div>
              </React.Fragment>
            ))}
          </div>
        </div>

        <div style={s.ctaRow}>
          <a href="/api/download" style={s.ctaFree}>Download Free</a>
          <div>
            {checkoutUrl ? (
              <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" style={s.ctaPro}>Buy Pro License</a>
            ) : (
              <>
                <button onClick={handleBuyPro} disabled={purchaseState === 'loading'} style={{
                  ...s.ctaProBtn, cursor: purchaseState === 'loading' ? 'wait' : 'pointer', opacity: purchaseState === 'loading' ? 0.7 : 1
                }}>
                  {purchaseState === 'loading' ? <><span style={s.spinner} /> Generating...</> : 'Buy Pro License'}
                </button>
                {licenseCode && (
                  <div style={s.codeBox}>
                    <div style={s.codeLabel}>Your license key</div>
                    <div style={s.codeVal}>{licenseCode}</div>
                    <div style={s.codeHint}>Copy this key and paste it in the DropZone app activation modal.</div>
                  </div>
                )}
                {purchaseState === 'error' && <p style={s.error}>{purchaseError}</p>}
              </>
            )}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" style={s.section}>
        <h2 style={s.sectionTitle}>Frequently Asked</h2>
        <p style={s.sectionSub}>Quick answers before you download.</p>
        <div style={s.faqList}>
          {FAQ.map((item, i) => (
            <div key={i} style={s.faqItem}>
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} style={s.faqQ}>
                <span>{item.q}</span>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{
                  transform: openFaq === i ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s',
                  flexShrink: 0
                }}>
                  <path d="M4 6l4 4 4-4" stroke="#8ea4cc" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              <div style={{
                ...s.faqA,
                maxHeight: openFaq === i ? 200 : 0,
                opacity: openFaq === i ? 1 : 0,
                paddingTop: openFaq === i ? 12 : 0,
                paddingBottom: openFaq === i ? 16 : 0
              }}>
                {item.a}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Download */}
      <section id="download" style={{ ...s.section, ...s.altSection }}>
        <h2 style={s.sectionTitle}>Get DropZone</h2>
        <p style={s.sectionSub}>Download the Windows installer and go live in minutes.</p>
        <div style={s.dlGrid}>
          <a href="/api/download" style={s.dlCard}>
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#00d0ff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 12 }}>
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            <h3 style={s.dlTitle}>DropZone Setup</h3>
            <p style={s.dlDesc}>Windows installer</p>
          </a>
          <a href="https://discord.gg/Pv5e5ESR3a" style={s.dlCard} target="_blank" rel="noopener noreferrer">
            <svg width="36" height="36" viewBox="0 0 127.14 96.36" fill="#7c2cff" style={{ marginBottom: 12 }}>
              <path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,56.6,122.92,32.65,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/>
            </svg>
            <h3 style={s.dlTitle}>Join Discord</h3>
            <p style={s.dlDesc}>Get help, share setups, stay updated</p>
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer style={s.footer}>
        <div style={s.footerInner}>
          <div style={s.footerBrand}>
            <img src="/DropZone_logo.png" alt="DropZone" style={{ height: 18, verticalAlign: 'middle', marginRight: 8 }} />
            DropZone
          </div>
          <div style={s.footerLinks}>
            <a href="https://discord.gg/Pv5e5ESR3a" style={s.footerLink} target="_blank" rel="noopener noreferrer">Discord</a>
            <a href="/terms" style={s.footerLink}>Terms</a>
            <a href="/privacy" style={s.footerLink}>Privacy</a>
            <a href="/refund" style={s.footerLink}>Refunds</a>
          </div>
          <p style={s.footerCopy}>© {new Date().getFullYear()} DropZone. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh', background: '#020511', color: '#f4f8ff',
    fontFamily: "'DM Sans', 'Inter', -apple-system, sans-serif", lineHeight: 1.5,
    position: 'relative', overflow: 'hidden'
  },
  bgGlow: {
    position: 'fixed', top: '-50%', left: '-50%', width: '200%', height: '200%',
    background: 'radial-gradient(ellipse at 20% 20%, rgba(0,208,255,0.05) 0%, transparent 50%), radial-gradient(ellipse at 80% 80%, rgba(124,44,255,0.03) 0%, transparent 50%)',
    zIndex: 0, pointerEvents: 'none'
  },

  // Nav
  header: {
    position: 'sticky', top: 0, zIndex: 100,
    backdropFilter: 'blur(16px)', background: 'rgba(2,5,17,0.78)',
    borderBottom: '1px solid rgba(0,208,255,0.05)'
  },
  nav: {
    maxWidth: 1120, margin: '0 auto', display: 'flex',
    alignItems: 'center', justifyContent: 'space-between',
    padding: '10px 24px', gap: 24
  },
  navLeft: { display: 'flex', alignItems: 'center', gap: 10 },
  logo: { height: 26, width: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 0 10px rgba(0,208,255,0.15))' },
  logoText: { fontSize: 17, fontWeight: 700, fontFamily: "'Syne', sans-serif", color: '#f4f8ff' },
  navCenter: { display: 'flex', gap: 24, alignItems: 'center' },
  navLink: { color: '#8ea4cc', fontSize: 13, fontWeight: 600, textDecoration: 'none', transition: 'color 0.15s' },
  navBtn: {
    display: 'inline-flex', alignItems: 'center', padding: '7px 16px', borderRadius: 8,
    background: '#5865F2', color: '#fff', fontSize: 13, fontWeight: 600, textDecoration: 'none'
  },

  // Hero
  hero: { position: 'relative', zIndex: 1, padding: '120px 24px 100px', maxWidth: 'none', overflow: 'hidden', minHeight: 520 },
  heroBg: {
    position: 'absolute', top: '50%', right: 0, transform: 'translateY(-50%)',
    width: '70%', height: '130%', pointerEvents: 'none', zIndex: 0
  },
  heroBgImg: {
    width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'right center',
    display: 'block'
  },
  heroOverlay: {
    position: 'absolute', inset: 0, zIndex: 1,
    background: 'linear-gradient(90deg, #020511 35%, rgba(2,5,17,0.4) 60%, transparent 80%)',
    pointerEvents: 'none'
  },
  heroGrid: { position: 'relative', zIndex: 2, maxWidth: 1200, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  heroText: { maxWidth: 480 },
  heroTitle: {
    fontSize: 'clamp(2rem, 4.5vw, 3.2rem)', fontWeight: 800,
    fontFamily: "'Syne', sans-serif", lineHeight: 1.15, letterSpacing: '-0.02em', margin: '0 0 16px'
  },
  heroGradient: {
    background: 'linear-gradient(135deg, #00d0ff, #1c8cff 48%, #7c2cff)',
    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent'
  },
  heroSub: {
    fontSize: 'clamp(0.9rem, 1.3vw, 1.05rem)', color: '#e2e8f0',
    lineHeight: 1.65, margin: '0 0 28px', maxWidth: 500
  },
  heroActions: { display: 'flex', gap: 12, flexWrap: 'wrap' },
  btnPrimary: {
    display: 'inline-flex', alignItems: 'center', padding: '13px 26px', borderRadius: 10,
    background: 'linear-gradient(135deg, #00d0ff, #1c8cff 48%, #7c2cff)', color: '#020511',
    fontSize: 14, fontWeight: 700, textDecoration: 'none', boxShadow: '0 4px 28px rgba(0,208,255,0.25)'
  },
  btnSecondary: {
    display: 'inline-flex', alignItems: 'center', padding: '13px 26px', borderRadius: 10,
    border: '1px solid rgba(0,208,255,0.12)', color: '#00d0ff', fontSize: 14, fontWeight: 600, textDecoration: 'none'
  },
  heroMeta: { marginTop: 20, color: '#8ea4cc', fontSize: 12, fontWeight: 500 },

  // Sections
  section: { position: 'relative', zIndex: 1, maxWidth: 1120, margin: '0 auto', padding: '70px 24px', textAlign: 'center' },
  altSection: { borderTop: '1px solid rgba(0,208,255,0.05)' },
  sectionTitle: {
    fontSize: 'clamp(1.5rem, 2.8vw, 2rem)', fontWeight: 700,
    fontFamily: "'Syne', sans-serif", letterSpacing: '-0.01em', margin: '0 0 10px'
  },
  sectionSub: { color: '#8ea4cc', fontSize: 'clamp(0.9rem, 1.3vw, 1rem)', margin: '0 0 44px' },

  // Use Cases
  casesGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16, textAlign: 'center', maxWidth: 740, margin: '0 auto' },
  caseCard: { padding: 28, borderRadius: 14, border: '1px solid rgba(0,208,255,0.05)', background: '#080d22' },
  caseTitle: { fontSize: 17, fontWeight: 700, fontFamily: "'Syne', sans-serif", margin: '0 0 14px' },
  caseList: { listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 },
  caseItem: { fontSize: 13, color: '#c8d4f0', display: 'flex', alignItems: 'flex-start', gap: 10, lineHeight: 1.4 },
  caseDot: { width: 6, height: 6, borderRadius: '50%', background: '#00d0ff', flexShrink: 0, marginTop: 5 },

  // Features
  featureGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12, textAlign: 'left' },
  featureCard: { padding: 24, borderRadius: 14, border: '1px solid rgba(0,208,255,0.05)', background: '#080d22' },
  featureTitle: { fontSize: 15, fontWeight: 700, fontFamily: "'Syne', sans-serif", margin: '0 0 6px' },
  featureDesc: { fontSize: 13, color: '#8ea4cc', lineHeight: 1.55, margin: 0 },

  // Setup Steps
  stepsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14, textAlign: 'left' },
  stepCard: {
    borderRadius: 14, border: '1px solid rgba(0,208,255,0.05)', background: '#080d22',
    padding: '28px 24px'
  },
  stepNum: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: 36, height: 36, borderRadius: 8,
    background: 'linear-gradient(135deg, rgba(0,208,255,0.12), rgba(124,44,255,0.08))',
    color: '#00d0ff',
    fontSize: 13, fontWeight: 700, fontFamily: "'DM Mono', monospace",
    marginBottom: 16
  },
  stepTitle: { fontSize: 16, fontWeight: 700, fontFamily: "'Syne', sans-serif", margin: '0 0 6px', color: '#f4f8ff' },
  stepDesc: { fontSize: 13, color: '#8ea4cc', lineHeight: 1.6, margin: 0 },


  // Pricing comparison
  compareWrap: { maxWidth: 680, margin: '0 auto 24px', overflowX: 'auto' },
  compareGrid: { display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: 0, minWidth: 460 },
  compareCol: { padding: '20px 12px 14px', textAlign: 'center', borderBottom: '1px solid rgba(0,208,255,0.06)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' },
  compareColPro: { background: 'rgba(0,208,255,0.02)', borderLeft: '1px solid rgba(0,208,255,0.06)', borderRight: '1px solid rgba(0,208,255,0.06)', borderTopLeftRadius: 10, borderTopRightRadius: 10, position: 'relative' },
  badge: { padding: '3px 12px', borderRadius: 999, background: 'linear-gradient(135deg, #00d0ff, #1c8cff 48%, #7c2cff)', color: '#020511', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 },
  comparePlanName: { fontSize: 18, fontWeight: 700, fontFamily: "'Syne', sans-serif", marginBottom: 2 },
  comparePlanPrice: { marginBottom: 2 },
  comparePriceVal: { fontSize: 26, fontWeight: 800, fontFamily: "'Syne', sans-serif", lineHeight: 1 },
  comparePricePer: { color: '#8ea4cc', fontSize: 11, fontWeight: 600 },
  compareLabel: { padding: '10px 14px', fontSize: 13, color: '#c8d4f0', borderBottom: '1px solid rgba(255,255,255,0.02)', display: 'flex', alignItems: 'center', textAlign: 'left' },
  compareCell: { padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.02)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  compareCellPro: { background: 'rgba(0,208,255,0.015)', borderLeft: '1px solid rgba(0,208,255,0.03)', borderRight: '1px solid rgba(0,208,255,0.03)' },

  ctaRow: { display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' },
  ctaFree: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '13px 28px', borderRadius: 10, border: '1px solid rgba(0,208,255,0.12)', color: '#00d0ff', fontSize: 14, fontWeight: 700, textDecoration: 'none' },
  ctaPro: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '13px 28px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg, #00d0ff, #1c8cff 48%, #7c2cff)', color: '#020511', fontSize: 14, fontWeight: 700, boxShadow: '0 4px 24px rgba(0,208,255,0.25)', textDecoration: 'none' },
  ctaProBtn: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '13px 28px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg, #00d0ff, #1c8cff 48%, #7c2cff)', color: '#020511', fontSize: 14, fontWeight: 700, boxShadow: '0 4px 24px rgba(0,208,255,0.25)' },

  codeBox: { marginTop: 14, padding: 14, borderRadius: 10, background: '#020511', border: '1px solid rgba(0,208,255,0.12)', textAlign: 'center' },
  codeLabel: { fontSize: 10, color: '#8ea4cc', marginBottom: 6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' },
  codeVal: { fontFamily: "'DM Mono', monospace", fontSize: 12, color: '#00d0ff', wordBreak: 'break-all', lineHeight: 1.6, userSelect: 'all' },
  codeHint: { fontSize: 10, color: '#46577e', marginTop: 6 },
  spinner: { display: 'inline-block', width: 12, height: 12, border: '2px solid rgba(2,5,17,0.3)', borderTopColor: '#020511', borderRadius: '50%', marginRight: 6, animation: 'spin 0.6s linear infinite' },

  error: { color: '#ff4da6', fontSize: 12, marginTop: 10, textAlign: 'center' },

  // FAQ
  faqList: { maxWidth: 640, margin: '0 auto', textAlign: 'left' },
  faqItem: { borderBottom: '1px solid rgba(0,208,255,0.05)' },
  faqQ: {
    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    padding: '16px 0', border: 'none', background: 'none', color: '#E2E8F0',
    fontSize: 14, fontWeight: 600, fontFamily: "'DM Sans', sans-serif", cursor: 'pointer', textAlign: 'left'
  },
  faqA: {
    overflow: 'hidden', transition: 'all 0.25s', color: '#8ea4cc',
    fontSize: 13, lineHeight: 1.6, fontFamily: "'DM Sans', sans-serif"
  },

  // Download
  dlGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16, maxWidth: 520, margin: '0 auto' },
  dlCard: { textAlign: 'center', padding: 28, borderRadius: 14, border: '1px solid rgba(0,208,255,0.05)', background: '#080d22', textDecoration: 'none', color: '#f4f8ff' },
  dlTitle: { fontSize: 15, fontWeight: 700, fontFamily: "'Syne', sans-serif", margin: '0 0 4px' },
  dlDesc: { fontSize: 12, color: '#8ea4cc', margin: 0 },

  // Footer
  footer: { position: 'relative', zIndex: 1, borderTop: '1px solid rgba(0,208,255,0.05)', padding: '36px 24px', background: '#020511' },
  footerInner: { maxWidth: 1120, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 },
  footerBrand: { fontSize: 15, fontWeight: 700, fontFamily: "'Syne', sans-serif", display: 'flex', alignItems: 'center', color: '#f4f8ff' },
  footerLinks: { display: 'flex', gap: 20 },
  footerLink: { color: '#8ea4cc', fontSize: 12, fontWeight: 600, textDecoration: 'none' },
  footerCopy: { color: '#46577e', fontSize: 12, margin: 0 }
};
