import React, { useCallback, useState, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { friendlyError } from './api.js';
import './styles.css';
const Student = React.lazy(() => import('./Student.jsx'));
const Teacher = React.lazy(() => import('./Teacher.jsx'));

class ErrorBoundary extends React.Component {
  state = {error:null};
  static getDerivedStateFromError(error) { return {error}; }
  render() {
    if(this.state.error) return <main className="narrow stack page-space"><h1>화면을 불러오지 못했어요</h1><p className="notice error">{friendlyError(this.state.error)}</p><button className="btn primary" onClick={()=>window.location.reload()}>다시 불러오기</button></main>;
    return this.props.children;
  }
}
function Brand() {
  return <a href="/" className="brand" aria-label="Grammar Song Maker 홈"><span className="brand-mark" aria-hidden="true">♫</span><span>Grammar <b>Song Maker</b><small>나의 이야기가 노래로</small></span></a>;
}
function Home() {
  return <main className="home narrow"><span className="eyebrow">WRITE · LEARN · SING</span><h1>내가 쓴 이야기에<br/><em>영어의 리듬</em>을 더해요.</h1><p className="home-description">한국어로 마음을 쓰고, 배운 문법으로 영어 가사를 완성하세요.<br className="desktop-only"/> 나만의 한영 노래를 만드는 작은 스튜디오.</p><div className="home-actions"><a className="btn primary" href="/student">참여코드로 수업 시작 <span aria-hidden="true">↗</span></a><a className="btn ghost" href="/teacher">교사 대시보드</a><a className="btn ghost" href="/teacher?demo=1">가상 반 체험하기</a></div><div className="home-track"><div><span>01</span><h3>이야기 찾기</h3><p>나의 경험과 마음을 발견해요.</p></div><div><span>02</span><h3>문법으로 표현하기</h3><p>복습하고, 퀴즈로 확인해요.</p></div><div><span>03</span><h3>노래로 완성하기</h3><p>한국어 1절, 영어 2절을 이어요.</p></div></div><div className="home-note"><span className="music-note" aria-hidden="true">♪</span><p>멋진 노래의 시작은<br/><strong>완벽한 문장보다, 나의 이야기.</strong></p><div className="sound-bars" aria-hidden="true">{[19,38,28,58,42,72,50,34,56,25,42,18].map((h,i)=><i key={i} style={{height:h}}/>)}</div></div></main>;
}
function App() {
  const [toast,setToast] = useState(null);
  const notify=useCallback((message,type='info')=> {setToast({message,type,id:Date.now()});},[]);
  const path = location.pathname.replace(/\/$/,'') || '/';
  return <ErrorBoundary><header className="app-header"><Brand/><span className="header-label">{path==='/teacher'?'TEACHER STUDIO':path==='/student'?'STUDENT STUDIO':'YOUR WORDS, YOUR SONG'}</span></header><Suspense fallback={<main className="narrow page-space" role="status">스튜디오를 불러오는 중…</main>}>{path==='/teacher'?<Teacher notify={notify}/>:path==='/student'?<Student notify={notify}/>:<Home/>}</Suspense>{toast&&<div role={toast.type==='error'?'alert':'status'} className={`toast ${toast.type==='error'?'error':''}`} key={toast.id}><span>{toast.message}</span><button onClick={()=>setToast(null)} aria-label="알림 닫기">×</button></div>}<footer className="app-footer">Grammar Song Maker <span>작은 문장이, 나만의 노래가 되는 곳</span></footer></ErrorBoundary>;
}
createRoot(document.getElementById('root')).render(<App/>);
