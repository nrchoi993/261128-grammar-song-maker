import React, { useCallback, useState, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { friendlyError, isPreviewMode } from './api.js';
import { isDemoMode } from './demo.js';
import './styles.css';
const Student = React.lazy(() => import('./Student.jsx'));
const Teacher = React.lazy(() => import('./Teacher.jsx'));
const STUDENT_ENTRY_KEY = 'gsm-student-entry';

class ErrorBoundary extends React.Component {
  state = {error:null};
  static getDerivedStateFromError(error) { return {error}; }
  render() {
    if(this.state.error) return <main className="narrow stack page-space"><h1>화면을 불러오지 못했어요</h1><p className="notice error">{friendlyError(this.state.error)}</p><button className="btn primary" onClick={()=>window.location.reload()}>다시 불러오기</button></main>;
    return this.props.children;
  }
}

function sessionValue(key, value) {
  try {
    if (value === undefined) return window.sessionStorage.getItem(key);
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch { /* private mode: the header link still keeps students on the student page */ }
  return null;
}

/**
 * Students who entered through a class link stay inside the student studio:
 * the header banner links back to their own class page instead of the home page with teacher links.
 */
function resolveContext() {
  const path = location.pathname.replace(/\/$/, '') || '/';
  const preview = isPreviewMode();
  const demo = isDemoMode();
  if (path === '/student' && !preview && !demo) {
    const entry = `/student${location.search}`;
    if (new URLSearchParams(location.search).has('class')) sessionValue(STUDENT_ENTRY_KEY, entry);
    return { path, home: sessionValue(STUDENT_ENTRY_KEY) || entry, label: 'STUDENT STUDIO', mode: 'student' };
  }
  if (path === '/' ) {
    const entry = sessionValue(STUDENT_ENTRY_KEY);
    if (entry) { location.replace(entry); return { path: '/student', home: entry, label: 'STUDENT STUDIO', mode: 'student', redirecting: true }; }
  }
  if (path === '/student' && preview) return { path, home: '/teacher', label: 'TEACHER PREVIEW', mode: 'preview' };
  if (path === '/student' && demo) return { path, home: '/teacher?demo=1', label: 'DEMO STUDENT', mode: 'demo' };
  if (path === '/teacher') sessionValue(STUDENT_ENTRY_KEY, null);
  if (path === '/teacher') return { path, home: demo ? '/teacher?demo=1' : '/teacher', label: demo ? 'DEMO CLASSROOM' : 'TEACHER STUDIO', mode: 'teacher' };
  return { path, home: '/', label: 'YOUR WORDS, YOUR SONG', mode: 'home' };
}

const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]),textarea,select';
/**
 * Mobile keyboards cover the lower half of the screen. While a field is focused:
 * the sticky header stops overlaying content, toasts step aside, and the field is scrolled to the middle of what is still visible.
 */
function useKeyboardSafeArea() {
  React.useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
    if (!touch) return undefined;
    let timer;
    const field = () => { const el = document.activeElement; return el?.matches?.(FIELD) ? el : null; };
    const reveal = () => {
      const el = field(); if (!el) return;
      const rect = el.getBoundingClientRect();
      const top = vv ? vv.offsetTop : 0, height = vv ? vv.height : window.innerHeight;
      const header = root.classList.contains('kb-open') ? 0 : (document.querySelector('.app-header')?.offsetHeight || 0);
      const visibleTop = top + header + 8, visibleBottom = top + height - 16;
      if (rect.top < visibleTop || rect.bottom > visibleBottom) {
        const target = rect.height > height * 0.6 ? 'start' : 'center';
        el.scrollIntoView({ block: target, behavior: 'smooth' });
      }
    };
    // On touch devices a focused text field means the on-screen keyboard is (about to be) open.
    const update = () => {
      const open = Boolean(field());
      root.classList.toggle('kb-open', open);
      if (vv) root.style.setProperty('--vv-height', `${Math.round(vv.height)}px`);
      clearTimeout(timer); if (open) timer = setTimeout(reveal, 80);
    };
    const focusIn = event => { if (event.target.matches?.(FIELD)) { root.classList.add('kb-open'); clearTimeout(timer); timer = setTimeout(reveal, 320); } };
    const focusOut = () => setTimeout(update, 120);
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    vv?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => { clearTimeout(timer); document.removeEventListener('focusin', focusIn); document.removeEventListener('focusout', focusOut); vv?.removeEventListener('resize', update); window.removeEventListener('resize', update); root.classList.remove('kb-open'); };
  }, []);
}

function Brand({ href, mode }) {
  const label = mode === 'student' ? '내 작사 작업실로 돌아가기' : mode === 'preview' ? '교사 대시보드로 돌아가기' : 'Grammar Song Maker 홈';
  return <a href={href} className="brand" aria-label={label}><span className="brand-mark" aria-hidden="true">♫</span><span className="brand-text">Grammar <b>Song Maker</b><small>나의 이야기가 노래로</small></span></a>;
}
function Home() {
  return <main className="home narrow">
    <section className="home-hero"><span className="eyebrow">WRITE · LEARN · SING</span><h1>내가 쓴 이야기에<br/><em>영어의 리듬</em>을 더해요.</h1><p className="home-description">한국어로 마음을 쓰고, 배운 문법으로 영어 가사를 완성하세요. 나만의 한영 노래를 만드는 작은 스튜디오.</p>
      <div className="home-actions"><a className="btn primary lg" href="/student">학생으로 시작하기 →</a><a className="btn lg" href="/teacher">교사 대시보드</a><a className="btn ghost lg" href="/teacher?demo=1">가상 반 체험</a></div>
    </section>
    <ol className="home-track">{[['이야기 찾기','나의 경험과 마음을 발견해요.'],['문법 익히기','PPT로 개념을 보고 학습지와 퀴즈로 확인해요.'],['노래로 완성하기','한국어 1절, 영어 2절을 이어요.']].map(([title,text],index)=><li key={title}><span>0{index+1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
    <div className="home-note"><span className="music-note" aria-hidden="true">♪</span><p>멋진 노래의 시작은<br/><strong>완벽한 문장보다, 나의 이야기.</strong></p><div className="sound-bars" aria-hidden="true">{[19,38,28,58,42,72,50,34,56,25,42,18].map((h,i)=><i key={i} style={{height:h}}/>)}</div></div>
  </main>;
}
function App() {
  const [toast,setToast] = useState(null);
  const notify=useCallback((message,type='info')=> {setToast({message,type,id:Date.now()});},[]);
  const context = resolveContext();
  useKeyboardSafeArea();
  React.useEffect(()=>{
    if(!toast)return undefined;
    const timer=setTimeout(()=>setToast(current=>current?.id===toast.id?null:current),toast.type==='error'?9000:4500);
    return ()=>clearTimeout(timer);
  },[toast]);
  if (context.redirecting) return null;
  const page = context.path==='/teacher'?<Teacher notify={notify}/>:context.path==='/student'?<Student notify={notify}/>:<Home/>;
  return <ErrorBoundary>
    <header className={`app-header mode-${context.mode}`}><Brand href={context.home} mode={context.mode}/><span className="header-label">{context.label}</span></header>
    <Suspense fallback={<main className="narrow page-space" role="status">스튜디오를 불러오는 중…</main>}>{page}</Suspense>
    {toast&&<div role={toast.type==='error'?'alert':'status'} className={`toast ${toast.type}`} key={toast.id}><span>{toast.message}</span><button onClick={()=>setToast(null)} aria-label="알림 닫기">×</button></div>}
    <footer className="app-footer">Grammar Song Maker <span>작은 문장이, 나만의 노래가 되는 곳</span></footer>
  </ErrorBoundary>;
}
createRoot(document.getElementById('root')).render(<App/>);
