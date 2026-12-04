"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getVoice, onGesture, WELCOME_VOICE, welcomeMode } from "../lib/voice";
import { useApp } from "./AppState";
import { Omino3D } from "./Omino3D";

/** Video del benvenuto (generato con Kling). Se non si carica, si usa l'omino 3D disegnato dal browser. */
const WELCOME_VIDEO = "/benvenuto.mp4";

/** Senza voce (dalla seconda volta) le frasi aspettano che lei arrivi nel video, in secondi. */
const VOICE_AT = 4.5;
/** Durata della voce del benvenuto (s). Voce e video (15 s) vanno insieme dall'istante 0. */
const VOICE_LENGTH = 14.9;
const VIDEO_BOOT = `try{if(document.documentElement.getAttribute('data-welcome')!=='off'){var v=document.querySelector('.welcome-video');v.poster='/benvenuto.jpg';v.muted=true;v.defaultMuted=true;v.preload='auto';v.autoplay=true;var p=v.play();p&&p.catch(function(){})}}catch(e){}`;

/** Frasi a tema community e Nafas. {n} = uscite in programma. */
const LINES = [
  "Nafas significa respiro. Respira, il resto viene correndo!",
  "Qui nessuno resta indietro: si aspetta chi arriva dopo.",
  "Non conta il passo. Conta esserci.",
  "Il tuo sogno è più vicino se lo corri con qualcuno.",
  "Ogni uscita nasce da qualcuno che chiede: chi viene?",
  "Un'uscita da sola è allenamento. Insieme è Nafas.",
  "Concediti ancora una volta la possibilità di stupirti.",
];
interface Line {
  text: string;
  /** Parola in arabo dopo il testo. */
  arabic?: string;
  /** Secondi dall'inizio del saluto in cui compare (allineati alla voce). */
  at: number;
}

const COUNT_LINE = "Ci sono {n} uscite in programma. Ne scegliamo una?";

/**
 * Omino bianco che dà il benvenuto quando si apre l'app (una volta per sessione).
 * La prima volta in assoluto si presenta; poi saluta con una frase diversa.
 */
export function Welcome() {
  const { me, runs, loading } = useApp();
  // Il benvenuto è già nell'HTML del server: lo script nell'<head> lo nasconde con data-welcome="off"
  // prima che la pagina compaia. Qui React lo toglie davvero.
  const [phase, setPhase] = useState<"on" | "out" | "off">("on");
  const [first, setFirst] = useState(true);
  const [pick, setPick] = useState(0);
  const [video, setVideo] = useState(true);
  // L'invito ad ascoltare è visibile da subito. Sparisce se la voce parte da sola o al primo tocco.
  const [invite, setInvite] = useState(true);
  // Dopo il tocco, finché la voce non suona davvero: rotellina brevissima.
  const [buffering, setBuffering] = useState(false);
  // Il telefono ha bloccato anche il video muto: "Tocca lo schermo per iniziare".
  const [videoBlocked, setVideoBlocked] = useState(false);
  // Le frasi: `offset` = secondi da adesso all'inizio del saluto (negativo se è già iniziato).
  const [run, setRun] = useState(0);
  const [offset, setOffset] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const videoEl = useRef<HTMLVideoElement>(null);
  // Orologio del saluto (performance.now() all'istante 0): video, voce e frasi seguono questo.
  const clock = useRef<number | null>(null);
  const voiceOn = useRef(false);
  const attempt = useRef(0);
  // Quando un tocco ha appena acceso la voce: quel tocco non deve anche chiudere il benvenuto.
  const startedByTap = useRef(0);
  const fallback = useRef<ReturnType<typeof setTimeout>>(undefined);

  const elapsed = () => (clock.current === null ? 0 : (performance.now() - clock.current) / 1000);

  /** Fa partire (o riparte) l'orologio: le frasi ricominciano dal punto giusto. */
  function startClock(at = 0) {
    clock.current = performance.now() - at * 1000;
    setOffset(-at);
    setRun((r) => r + 1);
  }

  /** La voce al punto in cui è il saluto. La promessa fallisce se il telefono la blocca. */
  function startVoice(): Promise<void> {
    const a = audio.current;
    if (!a) return Promise.reject(new Error("niente voce"));
    if (clock.current === null) startClock(0);
    // Tocco dopo la fine della voce: si ricomincia tutto da capo, insieme.
    if (elapsed() > VOICE_LENGTH - 0.5) {
      startClock(0);
      const v = videoEl.current;
      if (v) {
        v.currentTime = 0;
        void v.play().catch(() => {});
      }
    }
    try {
      a.currentTime = elapsed();
    } catch {
      /* non ancora caricata: si allinea quando inizia a suonare */
    }
    return a.play();
  }

  useEffect(() => {
    const mode = welcomeMode();
    if (mode === "off") {
      setPhase("off");
      return;
    }
    setPick(Math.floor(Math.random() * (LINES.length + 1)));
    if (mode === "again") {
      setFirst(false);
      setInvite(false);
      const v = videoEl.current;
      if (v) {
        v.muted = true;
        if (!v.poster) v.poster = "/benvenuto.jpg";
        if (v.paused) void v.play().catch(() => setVideoBlocked(true));
        else onVideoPlaying();
      }
      return videoOnTap();
    }
    // Il video di solito è già partito dallo script nell'HTML; altrimenti parte adesso (muto).
    const v = videoEl.current;
    if (v) {
      v.muted = true;
      if (!v.poster) v.poster = "/benvenuto.jpg";
      if (v.paused) {
        v.preload = "auto";
        void v.play().catch(() => setVideoBlocked(true));
      }
    }
    const a = getVoice(WELCOME_VOICE);
    audio.current = a;
    // Ogni volta che la voce inizia a suonare si rimette al punto del saluto (dopo un caricamento).
    const onPlaying = () => {
      setBuffering(false);
      if (Math.abs(a.currentTime - elapsed()) > 0.3 && elapsed() < VOICE_LENGTH) a.currentTime = elapsed();
    };
    const onWaiting = () => voiceOn.current && setBuffering(true);
    a.addEventListener("playing", onPlaying);
    a.addEventListener("waiting", onWaiting);

    // Il saluto parte adesso, col benvenuto. Se il browser lo permette (es. app installata su
    // Android) la voce parte da sola; l'invito sparisce solo se play() è andato davvero.
    startClock(v && !v.paused ? v.currentTime : 0);
    startVoice().then(
      () => {
        voiceOn.current = true;
        setInvite(false);
        off();
      },
      () => {},
    );

    // Primo tocco ovunque (tranne il tasto per entrare): parte la voce e l'invito sparisce.
    const off = onGesture((e) => {
      if (voiceOn.current) return off();
      if ((e.target as Element | null)?.closest?.(".welcome-go")) return;
      startedByTap.current = Date.now();
      setInvite(false);
      if (a.readyState < 3) setBuffering(true);
      const v = videoEl.current;
      if (v?.paused) void v.play().catch(() => {});
      const id = ++attempt.current;
      startVoice().then(
        () => {
          voiceOn.current = true;
          off();
        },
        () => {
          // Su iPhone un evento dello stesso tocco può non sbloccare l'audio e il successivo sì.
          setTimeout(() => {
            if (!voiceOn.current && attempt.current === id) {
              setBuffering(false);
              setInvite(true);
            }
          }, 400);
        },
      );
    });
    const offVideo = videoOnTap();
    return () => {
      off();
      offVideo();
      a.removeEventListener("playing", onPlaying);
      a.removeEventListener("waiting", onWaiting);
      a.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "on") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Dalla seconda volta, senza voce: le frasi seguono il video (o partono dopo 2,5 s se non arriva).
  useEffect(() => {
    if (first || phase !== "on") return;
    fallback.current = setTimeout(() => clock.current === null && startClock(0), video ? 2500 : 0);
    return () => clearTimeout(fallback.current);
  }, [first, phase, video]);

  /**
   * Se il telefono blocca anche il video muto (iPhone in risparmio energetico) lei resterebbe ferma:
   * allora il video parte al primo tocco, e quel tocco non chiude il benvenuto.
   */
  function videoOnTap() {
    const off = onGesture((e) => {
      const v = videoEl.current;
      if (!v || !v.paused || v.ended) return off();
      if ((e.target as Element | null)?.closest?.(".welcome-go")) return;
      startedByTap.current = Date.now();
      v.play().then(off, () => {});
    });
    return off;
  }

  /** Il video parte: se il saluto è già in corso (prima volta) si porta al punto giusto. */
  function onVideoPlaying() {
    const v = videoEl.current;
    if (!v) return;
    setVideoBlocked(false);
    if (clock.current === null) {
      startClock(v.currentTime);
      return;
    }
    const t = elapsed();
    if (Math.abs(v.currentTime - t) > 0.3 && t < (v.duration || 0)) v.currentTime = t;
  }

  const upcoming = useMemo(() => runs.filter((r) => new Date(r.startsAt).getTime() > Date.now()).length, [runs]);

  function close() {
    // Il tocco che ha appena acceso la voce non chiude il benvenuto.
    if (Date.now() - startedByTap.current < 700) return;
    audio.current?.pause();
    setPhase("out");
    setTimeout(() => setPhase("off"), 300);
  }

  if (phase === "off") return null;

  const name = me?.name.split(" ")[0];
  const hello = name ? `Hey ${name}!` : "Hey!";
  // Le frasi compaiono una alla volta, come sottotitoli, negli istanti in cui la voce le dice.
  let lines: Line[];
  if (first)
    lines = [
      { text: `${hello} Benvenuto su Nafas!`, at: 0.2 },
      { text: "Grazie per essere qui!", at: 2.3 },
      { text: "Nafas significa respiro.", arabic: "نَفَس", at: 4.1 },
      { text: "Quindi respira, il resto viene correndo!", at: 6.4 },
      { text: "Concediti ancora una volta la possibilità di stupirti e meravigliarti di te stesso.", at: 9.7 },
    ];
  else
    lines = [
      { text: `${hello} Che bello rivederti.`, at: VOICE_AT + 0.4 },
      { text: pick === LINES.length && !loading && upcoming > 1 ? COUNT_LINE.replace("{n}", String(upcoming)) : LINES[pick % LINES.length], at: VOICE_AT + 3 },
    ];

  return (
    <div
      className={`welcome ${video ? "welcome-video-on" : ""} ${phase === "out" ? "welcome-out" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-hello"
      onClick={close}
    >
      {video && (
        <div className="welcome-video-wrap" aria-hidden>
          <video
            ref={videoEl}
            className="welcome-video"
            muted
            playsInline
            preload="none"
            aria-hidden
            onPlaying={onVideoPlaying}
          >
            <source src="/benvenuto.webm" type="video/webm" />
            <source src={WELCOME_VIDEO} type="video/mp4" onError={() => setVideo(false)} />
          </video>
          {/* Parte appena il browser legge l'HTML, senza aspettare JavaScript; se il benvenuto
              è nascosto non si scarica nemmeno. */}
          <script dangerouslySetInnerHTML={{ __html: VIDEO_BOOT }} />
        </div>
      )}
      <div className="welcome-inner" onClick={(e) => e.stopPropagation()}>
        <h2 id="welcome-hello" className="sr-only">
          {hello}
        </h2>
        <div className="welcome-caps" aria-live="polite">
          {offset !== null &&
            lines.map((l, i) => {
              const next = lines[i + 1];
              const last = !next;
              return (
                <p
                  key={`${run}-${i}`}
                  className={`welcome-cap ${last ? "welcome-cap-last" : ""}`}
                  style={{
                    animationDelay: `${offset + l.at}s`,
                    animationDuration: last ? "0.6s" : `${next.at - l.at}s`,
                  }}
                >
                  {l.text}
                  {l.arabic && (
                    <>
                      {" "}
                      <span className="welcome-ar" lang="ar" dir="rtl">
                        {l.arabic}
                      </span>
                    </>
                  )}
                </p>
              );
            })}
        </div>
        <div className="omino-stage">{!video && <Omino3D fallback={<Omino />} />}</div>
        {/* Nell'HTML del server, visibile dal primo istante. Il tocco lo gestisce onGesture. */}
        <button type="button" className="welcome-invite" hidden={!invite && !buffering} aria-busy={buffering}>
          {buffering && !invite ? <span className="voice-loading" aria-label="Carico la voce" /> : "🔊 Tocca per ascoltare"}
        </button>
        {videoBlocked && !(invite && first) && (
          <button type="button" className="welcome-invite welcome-start">
            Tocca lo schermo per iniziare
          </button>
        )}
        <button className="btn btn-primary btn-lg welcome-go" onClick={close} autoFocus>
          {first ? "Iniziamo" : "Corriamo"}
        </button>
      </div>
    </div>
  );
}

/** Omino bianco stilizzato (tipo manichino 3D) che saluta con la mano. */
export function Omino({ size = 170 }: { size?: number }) {
  return (
    <svg className="omino" width={size} height={size * 1.25} viewBox="0 0 160 200" aria-hidden>
      <defs>
        <radialGradient id="om-skin" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#ececef" />
          <stop offset="1" stopColor="#b9b9bf" />
        </radialGradient>
        <linearGradient id="om-limb" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c4c4ca" />
        </linearGradient>
      </defs>
      {/* ombra a terra */}
      <ellipse cx="80" cy="192" rx="42" ry="6" fill="#000" opacity="0.35" />
      {/* gambe */}
      <path className="omino-leg-l" d="M71 128 L65 186" stroke="url(#om-limb)" strokeWidth="17" strokeLinecap="round" />
      <path className="omino-leg-r" d="M89 128 L95 186" stroke="url(#om-limb)" strokeWidth="17" strokeLinecap="round" />
      {/* braccio sinistro, lungo il fianco */}
      <path d="M60 84 L48 128" stroke="url(#om-limb)" strokeWidth="15" strokeLinecap="round" />
      {/* braccio destro che saluta */}
      <g className="omino-wave">
        <path d="M100 84 L124 46" stroke="url(#om-limb)" strokeWidth="15" strokeLinecap="round" />
        <circle cx="126" cy="40" r="10" fill="url(#om-skin)" />
      </g>
      {/* busto */}
      <rect x="54" y="70" width="52" height="68" rx="24" fill="url(#om-skin)" />
      {/* testa */}
      <circle cx="80" cy="42" r="25" fill="url(#om-skin)" />
    </svg>
  );
}
