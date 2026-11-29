// Tracks whether the learner is on the class screen and reports it to the teacher board.
import { useEffect, useRef, useState } from 'react';
import { PRESENCE } from '../shared/presence.js';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input', 'scroll'];
const BLUR_GRACE_MS = 4000;     // file pickers, share sheets and permission prompts briefly blur the window
const RETURN_NOTICE_MS = PRESENCE.AWAY_MIN_MS;  // trips under 30 seconds are not mentioned to the learner

/**
 * @param {{enabled:boolean, send:(state:string, opts?:object)=>Promise<any>, onReturn?:(info:{ms:number, reason:string})=>void}} options
 * @returns {{state:string, idle:boolean, stateRef:{current:string}, touch:()=>void}}
 */
export function usePresence({ enabled, send, onReturn }) {
  const [state, setState] = useState('active');
  const stateRef = useRef('active');
  const sinceRef = useRef(Date.now());
  const lastInputRef = useRef(Date.now());
  const sendRef = useRef(send);
  const returnRef = useRef(onReturn);
  sendRef.current = send; returnRef.current = onReturn;

  useEffect(() => {
    if (!enabled) return undefined;
    const originalTitle = document.title;
    let blurTimer;
    const report = (next, opts) => { sendRef.current?.(next, opts)?.catch?.(() => {}); };
    const change = (next, opts = {}) => {
      const previous = stateRef.current;
      if (previous === next) return;
      const now = Date.now();
      const away = now - sinceRef.current;
      stateRef.current = next; sinceRef.current = now; setState(next);
      document.title = next === 'hidden' ? '⚠️ 수업 화면으로 돌아와 주세요' : originalTitle;
      report(next, opts);
      if (next === 'active' && previous === 'hidden' && away >= RETURN_NOTICE_MS) returnRef.current?.({ ms: away, reason: previous });
    };
    const activity = () => {
      lastInputRef.current = Date.now();
      if (stateRef.current === 'idle' && !document.hidden) change('active');
    };
    const visibility = () => {
      if (document.hidden) { clearTimeout(blurTimer); change('hidden', { keepalive: true }); }
      else { lastInputRef.current = Date.now(); change('active'); }
    };
    const blur = () => { clearTimeout(blurTimer); blurTimer = setTimeout(() => { if (!document.hasFocus()) change('hidden'); }, BLUR_GRACE_MS); };
    const focus = () => { clearTimeout(blurTimer); if (!document.hidden && stateRef.current === 'hidden') { lastInputRef.current = Date.now(); change('active'); } };
    const pagehide = () => report('hidden', { keepalive: true });
    const tick = setInterval(() => {
      if (stateRef.current === 'active' && !document.hidden && Date.now() - lastInputRef.current >= PRESENCE.IDLE_AFTER_MS) change('idle');
    }, 5000);
    const beat = setInterval(() => { if (!document.hidden) report(stateRef.current); }, PRESENCE.HEARTBEAT_MS);
    ACTIVITY.forEach(name => window.addEventListener(name, activity, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', blur); window.addEventListener('focus', focus); window.addEventListener('pagehide', pagehide);
    report(document.hidden ? 'hidden' : 'active');
    return () => {
      clearInterval(tick); clearInterval(beat); clearTimeout(blurTimer);
      ACTIVITY.forEach(name => window.removeEventListener(name, activity, { capture: true }));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', blur); window.removeEventListener('focus', focus); window.removeEventListener('pagehide', pagehide);
      document.title = originalTitle;
    };
  }, [enabled]);

  return { state, idle: state === 'idle', stateRef, touch: () => { lastInputRef.current = Date.now(); } };
}
